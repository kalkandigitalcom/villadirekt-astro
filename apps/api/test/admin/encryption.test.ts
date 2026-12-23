import { encryptionKeys, propertyOwners, users, villaIcalExports } from "@villa/db/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ENCRYPTED_COLUMNS,
  purgeUnreadableEncryptedData,
  rotateEncryptedData,
  verifyEncryptedData,
} from "../../src/cli.ts";
import { DataCipher } from "../../src/security/crypto.ts";
import { EncryptionKeyMismatch, verifyEncryptionKeys } from "../../src/security/key-check.ts";
import {
  bootstrapSuperAdmin,
  createTestEnv,
  hasInfra,
  totpFor,
  type LoggedIn,
  type TestEnv,
} from "./harness.ts";
import { Client, PASSWORD } from "./harness.ts";
import { createRegion, createVilla } from "./fixtures.ts";

/** ŞİFRELEME ANAHTARI: açılış kontrolü, doğrulama ve anahtar değişimi (docs/sifreleme-anahtari.md). */
describe.skipIf(!hasInfra)("şifreleme anahtarı yönetimi", () => {
  let env: TestEnv;
  let root: LoggedIn;
  const key1 = Buffer.alloc(32, 9); // harness'in anahtarı (kimlik 1)
  const key2 = Buffer.alloc(32, 42);

  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
    await env.database.db.insert(propertyOwners).values({
      firstName: "A",
      lastName: "B",
      ibanEncrypted: new DataCipher(key1).encrypt(Buffer.from("TR330006100519786457841326")),
    });
    const villa = await createVilla(root, "Şifre Villa", await createRegion(root, "Kaş"));
    await env.database.db.insert(villaIcalExports).values({
      villaId: villa.id,
      tokenHash: "h".repeat(64),
      tokenEncrypted: new DataCipher(key1).encrypt(Buffer.from("t".repeat(43))),
    });
  });
  afterAll(() => env?.close());

  it("şifreli kolon listesi şemadaki bytea kolonlarının tamamı", async () => {
    const rows = (await env.database.db.execute(
      "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND data_type = 'bytea' ORDER BY 1, 2" as never,
    )) as unknown as { table_name: string; column_name: string }[];
    expect(rows.map((r) => `${r.table_name}.${r.column_name}`)).toEqual(
      ENCRYPTED_COLUMNS.map((c) => `${c.table}.${c.column}`).sort(),
    );
  });

  it("açılış kontrolü: ilk açılışta parmak izi kaydedilir; yanlış anahtarla açılış durdurulur", async () => {
    await verifyEncryptionKeys(env.database.db, new DataCipher(key1));
    const [row] = await env.database.db
      .select()
      .from(encryptionKeys)
      .where(eq(encryptionKeys.keyId, 1));
    expect(row!.fingerprint).toBe(new DataCipher(key1).fingerprint(1));
    expect(row!.fingerprint).not.toContain(key1.toString("hex"));
    await expect(
      verifyEncryptionKeys(env.database.db, new DataCipher(Buffer.alloc(32, 1))),
    ).rejects.toBeInstanceOf(EncryptionKeyMismatch);
  });

  it("doğrulama: anahtar dağılımı ve okunamayan kayıt sayısı", async () => {
    const reports = await verifyEncryptedData(env.database.db, new DataCipher(key1));
    expect(reports.find((r) => r.table === "users")).toMatchObject({
      total: 1,
      byKey: { "1": 1 },
      unreadable: 0,
    });
    expect(reports.find((r) => r.table === "property_owners")).toMatchObject({
      total: 1,
      unreadable: 0,
    });
    const wrong = await verifyEncryptedData(env.database.db, new DataCipher(key2, { keyId: 2 }));
    expect(reports.find((r) => r.table === "villa_ical_exports")).toMatchObject({
      total: 1,
      unreadable: 0,
    });
    expect(wrong.reduce((n, r) => n + r.unreadable, 0)).toBe(3);
  });

  it("anahtar değişimi: önceki anahtar olmadan başlamaz; sonra tüm veriler yeni anahtarla, giriş çalışmaya devam eder", async () => {
    const onlyNew = new DataCipher(key2, { keyId: 2 });
    await expect(rotateEncryptedData(env.database.db, onlyNew, env.clock.now())).rejects.toThrow(
      /Okunamayan/,
    );

    const rotated = new DataCipher(key2, { keyId: 2, previous: [{ id: 1, key: key1 }] });
    await verifyEncryptionKeys(env.database.db, rotated);
    expect(await rotateEncryptedData(env.database.db, rotated, env.clock.now())).toBe(3);
    const reports = await verifyEncryptedData(env.database.db, onlyNew);
    expect(reports.every((r) => r.unreadable === 0)).toBe(true);
    expect(reports.find((r) => r.table === "users")!.byKey).toEqual({ "2": 1 });
    const [old] = await env.database.db
      .select()
      .from(encryptionKeys)
      .where(eq(encryptionKeys.keyId, 1));
    expect(old!.retiredAt).not.toBeNull();
    // İkinci çalıştırma yapacak iş bulmaz (idempotent).
    expect(await rotateEncryptedData(env.database.db, rotated, env.clock.now())).toBe(0);

    // API yeni anahtarla çalışırken 2FA girişi sorunsuz; oturumlar kapanmadı.
    env.services.cipher = onlyNew;
    expect((await root.client.get("/me")).status).toBe(200);
    env.clock.advance(30_000);
    const c = new Client(env);
    await c.post("/auth/login", { email: root.email, password: PASSWORD });
    expect((await c.post("/auth/totp/verify", { code: totpFor(root.secret, env) })).status).toBe(
      200,
    );
    const [u] = await env.database.db
      .select({ s: users.totpSecret })
      .from(users)
      .where(eq(users.id, root.userId));
    expect(DataCipher.keyIdOf(u!.s!)).toBe(2);
  });

  it("son çare: anahtar kaybında okunamayan değerler temizlenir; kullanıcı 2FA'yı yeniden kurar", async () => {
    const lostAndNew = new DataCipher(Buffer.alloc(32, 77), { keyId: 3 });
    const result = await purgeUnreadableEncryptedData(env.database.db, lostAndNew);
    expect(result).toEqual({
      "users.totp_secret": 1,
      "property_owners.iban_encrypted": 1,
      "reservations.identity_number_encrypted": 0,
      "villa_ical_exports.token_encrypted": 1,
    });
    expect(
      (await verifyEncryptedData(env.database.db, lostAndNew)).every((r) => r.total === 0),
    ).toBe(true);
    expect((await root.client.get("/me")).status).toBe(401); // 2FA sıfırlanınca oturumlar kapandı
    env.services.cipher = lostAndNew;
    const c = new Client(env);
    expect(
      await (await c.post("/auth/login", { email: root.email, password: PASSWORD })).json(),
    ).toEqual({ next: "totp_setup" });
  });
});
