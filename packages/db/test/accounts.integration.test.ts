import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  asActor,
  asSystem,
  createTestDatabase,
  insertUser,
  pgErrorCode,
  TEST_DATABASE_URL,
  type TestDatabase,
} from "./harness.ts";

/**
 * KULLANICI HESABI KORUMASI (KRR-20). API izinleri kontrol eder; bu testler aynı kuralların
 * veritabanında da geçerli olduğunu, oturumların ve bağlantıların doğru anda kapandığını kanıtlar.
 */
describe.skipIf(!TEST_DATABASE_URL)("kullanıcı hesabı koruması", () => {
  let db: TestDatabase;
  const roleIds: Record<string, string> = {};
  const u: Record<string, string> = {};

  const create = async (name: string, roles: string[]) => {
    const id = await insertUser(db.sql, `${name}@example.com`, name);
    await asSystem(db.sql, async (tx) => {
      for (const r of roles)
        await tx`INSERT INTO user_roles (user_id, role_id) VALUES (${id}, ${roleIds[r]!})`;
    });
    u[name] = id;
    return id;
  };
  const as = (actor: string, fn: Parameters<typeof asActor>[2]) => asActor(db.sql, u[actor]!, fn);
  const openSession = async (user: string) => {
    const [row] = await db.sql<{ id: string }[]>`
      INSERT INTO sessions (user_id, family_id, refresh_token_hash, expires_at)
      VALUES (${u[user]!}, gen_random_uuid(), md5(random()::text), now() + interval '1 hour') RETURNING id`;
    return row!.id;
  };
  const isRevoked = async (sessionId: string) =>
    (
      await db.sql<{ revoked: boolean }[]>`
      SELECT revoked_at IS NOT NULL AS revoked FROM sessions WHERE id = ${sessionId}`
    )[0]!.revoked;
  const version = async (user: string) =>
    (await db.sql<{ v: number }[]>`SELECT authz_version AS v FROM users WHERE id = ${u[user]!}`)[0]!
      .v;

  beforeAll(async () => {
    db = await createTestDatabase();
    for (const r of await db.sql<{ id: string; key: string }[]>`SELECT id, key FROM roles`)
      roleIds[r.key] = r.id;
    await create("root", ["super_admin"]);
    await create("root2", ["super_admin"]);
    await create("admin", ["admin"]);
    await create("editor", ["editor"]);
    await create("staff", ["reservation_manager"]);
    await create("staff2", ["viewer"]);
  });
  afterAll(() => db?.drop());

  it("kullanıcı oluşturmak users.create ister (işlemi yapan zorunlu)", async () => {
    expect(
      await pgErrorCode(db.sql`INSERT INTO users (email, full_name) VALUES ('x@example.com', 'X')`),
    ).toBe("42501");
    expect(
      await pgErrorCode(
        as(
          "editor",
          (tx) => tx`INSERT INTO users (email, full_name) VALUES ('x@example.com', 'X')`,
        ),
      ),
    ).toBe("42501");
    await as(
      "admin",
      (tx) => tx`INSERT INTO users (email, full_name) VALUES ('x@example.com', 'X')`,
    );
  });

  it("Admin normal kullanıcıyı pasife alır: oturumlar kapanır, yetki sürümü artar, zaman tutulur", async () => {
    const session = await openSession("staff");
    const before = await version("staff");
    await as("admin", (tx) => tx`UPDATE users SET is_active = false WHERE id = ${u["staff"]!}`);
    expect(await isRevoked(session)).toBe(true);
    expect(await version("staff")).toBe(before + 1);
    const [row] = await db.sql<{ deactivatedAt: Date | null }[]>`
      SELECT deactivated_at FROM users WHERE id = ${u["staff"]!}`;
    expect(row!.deactivatedAt).not.toBeNull();
    await as("admin", (tx) => tx`UPDATE users SET is_active = true WHERE id = ${u["staff"]!}`);
  });

  it("izinsiz kullanıcı başkasının hesabını değiştiremez; giriş sayaçları serbesttir", async () => {
    expect(
      await pgErrorCode(
        as("editor", (tx) => tx`UPDATE users SET is_active = false WHERE id = ${u["staff2"]!}`),
      ),
    ).toBe("42501");
    expect(
      await pgErrorCode(
        db.sql`UPDATE users SET email = 'hacked@example.com' WHERE id = ${u["staff2"]!}`,
      ),
    ).toBe("42501");
    await db.sql`UPDATE users SET failed_login_attempts = 3, last_login_at = now() WHERE id = ${u["staff2"]!}`;
  });

  it("Super Admin hesabını Admin yönetemez; başka bir Super Admin yönetebilir", async () => {
    const target = u["root2"]!;
    for (const change of [
      (tx: Parameters<Parameters<typeof asActor>[2]>[0]) =>
        tx`UPDATE users SET is_active = false WHERE id = ${target}`,
      (tx: Parameters<Parameters<typeof asActor>[2]>[0]) =>
        tx`UPDATE users SET email = 'x2@example.com' WHERE id = ${target}`,
      (tx: Parameters<Parameters<typeof asActor>[2]>[0]) =>
        tx`UPDATE users SET password_hash = 'x' WHERE id = ${target}`,
      (tx: Parameters<Parameters<typeof asActor>[2]>[0]) =>
        tx`UPDATE users SET totp_secret = '\\x00'::bytea WHERE id = ${target}`,
      (tx: Parameters<Parameters<typeof asActor>[2]>[0]) =>
        tx`DELETE FROM users WHERE id = ${target}`,
      (tx: Parameters<Parameters<typeof asActor>[2]>[0]) =>
        tx`INSERT INTO user_tokens (user_id, purpose, token_hash, expires_at) VALUES (${target}, 'password_reset', md5(random()::text), now() + interval '1 hour')`,
    ]) {
      expect(await pgErrorCode(as("admin", change))).toBe("42501");
    }
    await as(
      "root",
      (tx) => tx`UPDATE users SET email = 'root2-new@example.com' WHERE id = ${target}`,
    );
    await as("root", (tx) => tx`UPDATE users SET is_active = false WHERE id = ${target}`);
    // Pasif Super Admin'i de yalnız Super Admin yeniden açar.
    expect(
      await pgErrorCode(
        as("admin", (tx) => tx`UPDATE users SET is_active = true WHERE id = ${target}`),
      ),
    ).toBe("42501");
    await as("root", (tx) => tx`UPDATE users SET is_active = true WHERE id = ${target}`);
  });

  it("kimse kendi hesabını yönetimden pasife alamaz, silemez, e-postasını değiştiremez", async () => {
    for (const change of [
      (tx: Parameters<Parameters<typeof asActor>[2]>[0]) =>
        tx`UPDATE users SET is_active = false WHERE id = ${u["admin"]!}`,
      (tx: Parameters<Parameters<typeof asActor>[2]>[0]) =>
        tx`UPDATE users SET email = 'me@example.com' WHERE id = ${u["admin"]!}`,
      (tx: Parameters<Parameters<typeof asActor>[2]>[0]) =>
        tx`DELETE FROM users WHERE id = ${u["admin"]!}`,
    ]) {
      expect(await pgErrorCode(as("admin", change))).toBe("42501");
    }
  });

  it("kendi şifresini değiştirmek serbest: tüm oturumlar ve bekleyen sıfırlama bağlantıları kapanır", async () => {
    const s1 = await openSession("editor");
    await as(
      "editor",
      (tx) =>
        tx`INSERT INTO user_tokens (user_id, purpose, token_hash, expires_at) VALUES (${u["editor"]!}, 'password_reset', 'h-editor', now() + interval '1 hour')`,
    );
    await as(
      "editor",
      (tx) =>
        tx`UPDATE users SET password_hash = 'new', password_changed_at = now() WHERE id = ${u["editor"]!}`,
    );
    expect(await isRevoked(s1)).toBe(true);
    const [token] = await db.sql<{ used: boolean }[]>`
      SELECT used_at IS NOT NULL AS used FROM user_tokens WHERE token_hash = 'h-editor'`;
    expect(token!.used).toBe(true);
  });

  it("aynı şifrenin hash yükseltmesi oturumları kapatmaz ve denetime yazılmaz", async () => {
    const s = await openSession("staff2");
    const [before] = await db.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM audit_events`;
    await as(
      "staff2",
      (tx) => tx`UPDATE users SET password_hash = 'rehashed' WHERE id = ${u["staff2"]!}`,
    );
    expect(await isRevoked(s)).toBe(false);
    const [after] = await db.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM audit_events`;
    expect(after!.n).toBe(before!.n);
  });

  it("davet bağlantısını kendine oluşturamaz; Super Admin kendi şifre sıfırlamasını başlatamaz; işlemi yapan zorunlu", async () => {
    expect(
      await pgErrorCode(
        as(
          "admin",
          (tx) =>
            tx`INSERT INTO user_tokens (user_id, purpose, token_hash, expires_at) VALUES (${u["admin"]!}, 'invite', 'h1', now() + interval '1 day')`,
        ),
      ),
    ).toBe("42501");
    expect(
      await pgErrorCode(
        as(
          "root",
          (tx) =>
            tx`INSERT INTO user_tokens (user_id, purpose, token_hash, expires_at) VALUES (${u["root"]!}, 'password_reset', 'h0', now() + interval '1 day')`,
        ),
      ),
    ).toBe("42501");
    expect(
      await pgErrorCode(
        db.sql`INSERT INTO user_tokens (user_id, purpose, token_hash, expires_at) VALUES (${u["staff2"]!}, 'password_reset', 'h2', now() + interval '1 day')`,
      ),
    ).toBe("42501");
    await as(
      "admin",
      (tx) =>
        tx`INSERT INTO user_tokens (user_id, purpose, token_hash, expires_at) VALUES (${u["staff2"]!}, 'password_reset', 'h3', now() + interval '1 day')`,
    );
    const [row] = await db.sql<{ createdByUserId: string }[]>`
      SELECT created_by_user_id FROM user_tokens WHERE token_hash = 'h3'`;
    expect(row!.createdByUserId).toBe(u["admin"]);
  });

  it("hesap değişiklikleri denetlenir; şifre hash'i ve 2FA secret'ı kayda girmez", async () => {
    await as(
      "admin",
      (tx) =>
        tx`UPDATE users SET full_name = 'Personel İki', password_hash = 'secret-hash', password_changed_at = now() WHERE id = ${u["staff2"]!}`,
    );
    const [event] = await db.sql<
      { actorId: string; changedFields: string[]; before: object; after: object }[]
    >`SELECT actor_id, changed_fields, before, after FROM audit_events
       WHERE action = 'user.update' AND entity_id = ${u["staff2"]!} ORDER BY created_at DESC LIMIT 1`;
    expect(event!.actorId).toBe(u["admin"]);
    expect(event!.changedFields).toEqual(["full_name", "password_changed_at"]);
    expect(JSON.stringify(event)).not.toContain("secret-hash");
    expect(JSON.stringify(event)).not.toMatch(/password_hash|totp_secret/i);
  });
});
