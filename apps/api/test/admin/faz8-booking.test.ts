import {
  mailOutbox,
  pages,
  paymentMethods,
  reservations,
  siteSettings,
  villaBlocks,
  villas,
} from "@villa/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  confirmInDb,
  createRegion,
  createVilla,
  enableLegalPages,
  expectStatus,
  json,
  saveBody,
  type VillaDoc,
} from "./fixtures.ts";
import {
  auditActions,
  bootstrapSuperAdmin,
  createTestEnv,
  ensureSession,
  hasInfra,
  type LoggedIn,
  type TestEnv,
} from "./harness.ts";

/**
 * FAZ 8.4 — public rezervasyon talep formu (API tarafı). Faz 5 kuralları aynen; eklenenler: e-posta ve aydınlatma
 * onayı zorunlu, yasal sayfa ön koşulu, mükerrer gönderim koruması, fiyat değişimi onayı, sonuç (voucher) bağlantısı.
 * Talep ödeme almaz: kayıt "bekliyor", ödenen 0.
 */
const Y = 2027;
const d = (m: number, day: number) =>
  `${Y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

interface Created {
  code: string;
  status: string;
  totalMinor: number;
  prepaymentMinor: number;
  remainingMinor: number;
  paymentPreference: string;
  checkPath: string;
  replayed: boolean;
}

describe.skipIf(!hasInfra)("Faz 8.4 — public rezervasyon talebi", () => {
  let env: TestEnv;
  let root: LoggedIn;
  let villaId = "";
  let legal: { privacyPageId: string; termsPageId: string };
  let ipSeq = 1;
  let phoneSeq = 1_000_000;

  const pub = (method: string, path: string, body?: unknown, ip?: string) =>
    env.app.request(`/public/v1${path}`, {
      method,
      headers: {
        "x-real-ip": ip ?? `198.51.100.${ipSeq++ % 250}`,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const form = (over: Record<string, unknown> = {}) => ({
    villaId,
    checkIn: d(6, 1),
    checkOut: d(6, 5),
    guestName: "Ayşe Yılmaz",
    phone: `+90532${phoneSeq++}`,
    email: "ayse@example.com",
    guests: 4,
    termsAccepted: true,
    privacyAcknowledged: true,
    locale: "tr",
    ...over,
  });
  const quoteTotal = async (checkIn: string, checkOut: string) =>
    (
      await json<{ fullPayment: { totalMinor: number } }>(
        await expectStatus(await pub("POST", "/quote", { villaId, checkIn, checkOut }), 200),
      )
    ).fullPayment.totalMinor;
  const countFor = async (checkIn: string) =>
    (
      await env.database.db.select().from(reservations).where(eq(reservations.villaId, villaId))
    ).filter((r) => String(r.stay).startsWith(`[${checkIn}`)).length;

  beforeAll(async () => {
    env = await createTestEnv();
    legal = await enableLegalPages(env);
    root = await bootstrapSuperAdmin(env);
    const region = await createRegion(root, "Kalkan");
    const v = await createVilla(root, "Talep Villa", region);
    const doc = await json<VillaDoc>(await root.client.get(`/villas/${v.id}`));
    await expectStatus(
      await root.client.put(
        `/villas/${v.id}`,
        saveBody(doc, { cleaningFeeMinor: 100_000, cleaningCurrency: "TRY" }),
      ),
      200,
    );
    await env.database.db
      .update(villas)
      .set({ isActive: true, maxGuests: 6, minimumStayNights: 3 })
      .where(eq(villas.id, v.id));
    villaId = v.id;
    await expectStatus(
      await root.client.post(`/villas/${villaId}/prices`, {
        firstNight: d(1, 1),
        lastNight: d(12, 30),
        nightlyAmount: "5000",
        currency: "TRY",
      }),
      201,
    );
  });
  afterAll(() => env?.close());
  beforeEach(async () => ensureSession(env, root));

  it("ödeme yöntemleri: yalnız açık olanlar; bu dilde ad yoksa null", async () => {
    const list = await json<{ id: string; type: string; name: string | null }[]>(
      await expectStatus(await pub("GET", "/payment-methods/tr"), 200),
    );
    const all = await env.database.db.select().from(paymentMethods);
    expect(list.map((m) => m.id).sort()).toEqual(
      all
        .filter((m) => m.isActive)
        .map((m) => m.id)
        .sort(),
    );
    await expectStatus(await pub("GET", "/payment-methods/xxx"), 404);
  });

  it("başarılı talep: bekleyen kayıt, ödeme alınmaz, tutar sunucu teklifiyle aynı, voucher bağlantısı çalışır, mail ve denetim", async () => {
    const expected = await quoteTotal(d(6, 1), d(6, 5));
    const res = await json<Created>(
      await expectStatus(
        await pub("POST", "/reservations", form({ expectedTotalMinor: expected })),
        201,
      ),
    );
    expect(res).toMatchObject({
      status: "pending",
      totalMinor: expected,
      paymentPreference: "prepayment",
      replayed: false,
    });
    expect(res.totalMinor).toBe(4 * 500_000 + 100_000);
    expect(res.prepaymentMinor + res.remainingMinor).toBe(res.totalMinor);
    expect(res.checkPath).toMatch(/^\/tr\/rezervasyon-kontrol#[A-Za-z0-9_-]{20,}$/);
    const [row] = await env.database.db
      .select()
      .from(reservations)
      .where(eq(reservations.code, res.code));
    expect(row).toMatchObject({
      status: "pending",
      source: "public",
      paidTryMinor: 0,
      email: "ayse@example.com",
    });
    expect(row?.termsAcceptedAt).not.toBeNull();
    // Voucher (rezervasyon kontrol) bağlantısı
    const token = res.checkPath.split("#")[1];
    const voucher = await json<{ code: string }>(
      await expectStatus(await pub("POST", "/reservation-check", { token }), 200),
    );
    expect(voucher.code).toBe(res.code);
    // Bağlantısını kaybeden misafir: kod + e-posta ya da telefon; yanlış bilgi ayrıntısız 404
    const lookup = (code: string, contact: string) =>
      pub("POST", "/reservation-lookup", { code, contact });
    const found = await json<{ token: string }>(
      await expectStatus(await lookup(res.code.toLowerCase(), " AYSE@example.com "), 200),
    );
    await expectStatus(await pub("POST", "/reservation-check", { token: found.token }), 200);
    await expectStatus(await lookup(res.code, row!.phone), 200);
    for (const [code, contact] of [
      [res.code, "baska@example.com"],
      ["REZ-2020-0001", "ayse@example.com"],
      ["abc", "ayse@example.com"],
      [res.code, row!.phone.slice(-6)],
    ] as const)
      expect((await lookup(code, contact)).status, `${code} ${contact}`).toBe(404);
    // Deneme sınırı: aynı e-posta için saatte 10
    const tries: number[] = [];
    for (let i = 0; i < 12; i++)
      tries.push((await lookup("REZ-2020-0001", "x@example.com")).status);
    expect(tries.at(-1)).toBe(429);
    const mails = await env.database.db
      .select()
      .from(mailOutbox)
      .where(eq(mailOutbox.entityId, row!.id));
    expect(mails.map((m) => m.template)).toContain("reservation.received");
    const [entry] = await auditActions(env, "reservation.request");
    expect(entry?.entity_id).toBe(row!.id);
    const [detail] = (await env.database.db.execute(
      sql`SELECT after FROM audit_events WHERE action = 'reservation.request' AND entity_id = ${row!.id}`,
    )) as unknown as { after: Record<string, unknown> }[];
    expect(detail?.after).toMatchObject({ termsAccepted: true, privacyAcknowledged: true });
  });

  it("tam ödeme tercihi talebe kaydedilir (ödeme alınmaz)", async () => {
    const res = await json<Created>(
      await expectStatus(
        await pub(
          "POST",
          "/reservations",
          form({ checkIn: d(6, 10), checkOut: d(6, 14), paymentPreference: "full_payment" }),
        ),
        201,
      ),
    );
    // Domain kuralı (değişmedi): tam ödemede şimdi ödenecek = toplam, girişte kalan 0
    expect(res).toMatchObject({
      paymentPreference: "full_payment",
      status: "pending",
      remainingMinor: 0,
    });
  });

  it("hatalı talepler: alan bazlı 400; dolu tarih 409; hiçbiri kayıt veya blok oluşturmaz", async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ email: null }, "email"],
      [{ email: "gecersiz" }, "email"],
      [{ privacyAcknowledged: false }, "privacyAcknowledged"],
      [{ termsAccepted: false }, "termsAccepted"],
      [{ guestName: "A" }, "guestName"],
      [{ phone: "abc" }, "phone"],
      [{ guests: 7 }, "guests"],
      [{ checkIn: d(7, 1), checkOut: d(7, 2) }, "checkIn"], // minimum 3 gece
    ];
    for (const [over, path] of cases) {
      const res = await pub(
        "POST",
        "/reservations",
        form({ checkIn: d(7, 1), checkOut: d(7, 5), ...over }),
      );
      expect(res.status, path).toBe(400);
      const body = await json<{ error: { issues?: { path: string }[] } }>(res);
      expect(
        body.error.issues?.map((i) => i.path),
        path,
      ).toContain(path);
    }
    expect(
      (
        await pub(
          "POST",
          "/reservations",
          form({ checkIn: d(7, 1), checkOut: d(7, 5), website: "http://spam" }),
        )
      ).status,
    ).toBe(400);
    expect(await countFor(d(7, 1))).toBe(0);
    // Dolu tarih: onaylı rezervasyonla çakışan talep 409 (bekleyen talep takvimi kapatmaz).
    const [first] = await env.database.db
      .select({ id: reservations.id })
      .from(reservations)
      .where(
        and(eq(reservations.villaId, villaId), sql`lower(${reservations.stay}) = ${d(6, 1)}::date`),
      );
    await confirmInDb(env, first!.id);
    expect(
      (await pub("POST", "/reservations", form({ checkIn: d(6, 3), checkOut: d(6, 7) }))).status,
    ).toBe(409);
    const blocks = await env.database.db
      .select()
      .from(villaBlocks)
      .where(eq(villaBlocks.villaId, villaId));
    expect(blocks).toHaveLength(1); // yalnız onaylı kayıt; bekleyen talepler blok tutmaz
  });

  it("aynı gün çıkış–giriş: teklif, müsaitlik ve talep [giriş, çıkış) kuralıyla; kesişen talep 409", async () => {
    const existing = await json<{ id: string }>(
      await expectStatus(
        await root.client.post("/reservations", {
          villaId,
          checkIn: d(8, 10),
          checkOut: d(8, 15),
          guestName: "Mevcut Misafir",
          phone: "+90 532 999 00 01",
          email: "mevcut@example.com",
          guests: 2,
        }),
        201,
      ),
    );
    await confirmInDb(env, existing.id);
    const av = await json<{ busy: { checkIn: string; checkOut: string }[] }>(
      await expectStatus(
        await pub("GET", `/villas/${villaId}/availability?from=${d(8, 1)}&to=${d(9, 1)}`),
        200,
      ),
    );
    expect(av.busy).toContainEqual({ checkIn: d(8, 10), checkOut: d(8, 15) });
    const q = await json<{ available: boolean; bookable: boolean; nights: number }>(
      await expectStatus(
        await pub("POST", "/quote", { villaId, checkIn: d(8, 15), checkOut: d(8, 20) }),
        200,
      ),
    );
    expect(q).toMatchObject({ available: true, bookable: true, nights: 5 });
    const overlap = await json<{ available: boolean; bookable: boolean }>(
      await expectStatus(
        await pub("POST", "/quote", { villaId, checkIn: d(8, 14), checkOut: d(8, 18) }),
        200,
      ),
    );
    expect(overlap).toMatchObject({ available: false, bookable: false });
    const expected = await quoteTotal(d(8, 15), d(8, 20));
    expect(expected).toBe(5 * 500_000 + 100_000); // 5 gece + temizlik; çıkış gecesi yok
    const turnover = await json<{ code: string }>(
      await expectStatus(
        await pub(
          "POST",
          "/reservations",
          form({ checkIn: d(8, 15), checkOut: d(8, 20), expectedTotalMinor: expected }),
        ),
        201,
      ),
    );
    const [turnoverRow] = await env.database.db
      .select({ id: reservations.id })
      .from(reservations)
      .where(eq(reservations.code, turnover.code));
    await confirmInDb(env, turnoverRow!.id);
    expect(
      (await pub("POST", "/reservations", form({ checkIn: d(8, 19), checkOut: d(8, 23) }))).status,
    ).toBe(409);
    expect(
      (await pub("POST", "/reservations", form({ checkIn: d(8, 25), checkOut: d(8, 25) }))).status,
    ).toBe(400);
  });

  it("mükerrer gönderim: aynı anahtar tek talep oluşturur, ikinci yanıt aynı kodu ve çalışan yeni bağlantıyı döner", async () => {
    const requestKey = randomUUID();
    const body = form({ checkIn: d(8, 1), checkOut: d(8, 5), requestKey });
    const first = await json<Created>(
      await expectStatus(await pub("POST", "/reservations", body), 201),
    );
    const again = await json<Created>(
      await expectStatus(await pub("POST", "/reservations", body), 200),
    );
    expect(again).toMatchObject({ code: first.code, totalMinor: first.totalMinor, replayed: true });
    expect(again.checkPath).not.toBe(first.checkPath);
    await expectStatus(
      await pub("POST", "/reservation-check", { token: again.checkPath.split("#")[1] }),
      200,
    );
    expect(await countFor(d(8, 1))).toBe(1);
    // Aynı anahtar başka içerikle kullanılamaz
    expect(
      (await pub("POST", "/reservations", { ...body, checkIn: d(8, 10), checkOut: d(8, 14) }))
        .status,
    ).toBe(400);
  });

  it("eşzamanlı çift tıklama: tek kayıt; diğer istek 'işleniyor' (409) veya aynı sonuç", async () => {
    const requestKey = randomUUID();
    const body = form({ checkIn: d(9, 1), checkOut: d(9, 5), requestKey });
    const results = await Promise.all([
      pub("POST", "/reservations", body),
      pub("POST", "/reservations", body),
    ]);
    const statuses = results.map((r) => r.status).sort((a, b) => a - b);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect([200, 409]).toContain(statuses.find((s) => s !== 201));
    expect(await countFor(d(9, 1))).toBe(1);
  });

  it("başarısız deneme anahtarı kilitlemez: düzeltilip aynı anahtarla gönderilebilir", async () => {
    const requestKey = randomUUID();
    const bad = await pub(
      "POST",
      "/reservations",
      form({ checkIn: d(10, 1), checkOut: d(10, 5), requestKey, guests: 9 }),
    );
    expect(bad.status).toBe(400);
    await expectStatus(
      await pub(
        "POST",
        "/reservations",
        form({ checkIn: d(10, 1), checkOut: d(10, 5), requestKey, guests: 4 }),
      ),
      201,
    );
  });

  it("fiyat değişti: talep oluşturulmaz, takvim açık kalır; yeni tutarla onaylanınca oluşur", async () => {
    const seen = await quoteTotal(d(11, 1), d(11, 5));
    await env.database.db.execute(
      // Yönetici bu arada fiyatı günceller
      (await import("drizzle-orm"))
        .sql`UPDATE villa_prices SET nightly_minor = 550000 WHERE villa_id = ${villaId}`,
    );
    const stale = await pub(
      "POST",
      "/reservations",
      form({ checkIn: d(11, 1), checkOut: d(11, 5), expectedTotalMinor: seen }),
    );
    expect(stale.status).toBe(409);
    const err = await json<{ error: { issues?: { path: string }[] } }>(stale);
    expect(err.error.issues?.map((i) => i.path)).toEqual(["expectedTotalMinor"]);
    expect(await countFor(d(11, 1))).toBe(0);
    const fresh = await quoteTotal(d(11, 1), d(11, 5));
    expect(fresh).toBe(4 * 550_000 + 100_000);
    const ok = await json<Created>(
      await expectStatus(
        await pub(
          "POST",
          "/reservations",
          form({ checkIn: d(11, 1), checkOut: d(11, 5), expectedTotalMinor: fresh }),
        ),
        201,
      ),
    );
    expect(ok.totalMinor).toBe(fresh);
  });

  it("yasal sayfalar seçili/yayında değilse talep alınmaz; ayarlarda seçim doğrulanır ve sitede görünür", async () => {
    await env.database.db
      .update(pages)
      .set({ isActive: false })
      .where(eq(pages.id, legal.termsPageId));
    expect(
      (await pub("POST", "/reservations", form({ checkIn: d(12, 1), checkOut: d(12, 5) }))).status,
    ).toBe(409);
    const site = await json<{ legal: { privacy: { path: string } | null; terms: unknown } }>(
      await expectStatus(await pub("GET", "/site/tr"), 200),
    );
    expect(site.legal).toEqual({
      privacy: { title: "KVKK Aydınlatma Metni", path: "/tr/kvkk-aydinlatma-tr" },
      terms: null,
      // Çerez politikası sayfası seçilmediyse KVKK metni kullanılır.
      cookies: { title: "KVKK Aydınlatma Metni", path: "/tr/kvkk-aydinlatma-tr" },
    });
    await env.database.db
      .update(pages)
      .set({ isActive: true })
      .where(eq(pages.id, legal.termsPageId));

    // Ayar ekranı: olmayan sayfa reddedilir; gönderilmeyen alan değişmez
    const s = await json<{ updatedAt: string }>(await root.client.get("/settings"));
    const base = {
      expectedUpdatedAt: s.updatedAt,
      defaultLocale: "tr",
      multilingualEnabled: true,
      prepaymentPercent: 20,
      maxStayNights: 90,
      orphanGapRuleEnabled: true,
      heroEnabled: true,
      watermarkEnabled: false,
    };
    const bad = await root.client.put("/settings", { ...base, termsPageId: randomUUID() });
    expect(bad.status).toBe(400);
    const saved = await json<{ privacyPageId: string; termsPageId: string }>(
      await expectStatus(await root.client.put("/settings", base), 200),
    );
    expect(saved).toMatchObject({
      privacyPageId: legal.privacyPageId,
      termsPageId: legal.termsPageId,
    });
    const [row] = await env.database.db.select().from(siteSettings);
    expect(row?.termsPageId).toBe(legal.termsPageId);
    await expectStatus(
      await pub("POST", "/reservations", form({ checkIn: d(12, 1), checkOut: d(12, 5) })),
      201,
    );
  });
});
