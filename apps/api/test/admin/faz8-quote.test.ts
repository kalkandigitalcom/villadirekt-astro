import { reservations, villaPrices, villas } from "@villa/db/schema";
import { and, eq, sql } from "drizzle-orm";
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
  bootstrapSuperAdmin,
  createTestEnv,
  ensureSession,
  hasInfra,
  type LoggedIn,
  type TestEnv,
} from "./harness.ts";

/**
 * FAZ 8.3 — villa sayfası takvimi ve canlı teklif (public). Gerçek veritabanı + Redis (tek kullanımlık test DB).
 * Teklif tutarı sunucuda; uygun olmayan konaklamada tutar dönmez; talep oluşturulurken fiyat yeniden hesaplanır.
 */
const Y = 2027;
const d = (m: number, day: number) =>
  `${Y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

interface View {
  accommodationMinor: number;
  discountMinor: number;
  cleaningMinor: number;
  poolHeatingMinor: number;
  totalMinor: number;
  prepaymentMinor: number;
  remainingMinor: number;
  depositMinor: number | null;
}
interface Quote {
  bookable: boolean;
  available: boolean;
  nights: number;
  reasons: { code: string; message: string; minNights?: number }[];
  poolHeatingOffered: boolean;
  breakdown: {
    segments: {
      checkIn: string;
      checkOut: string;
      nights: number;
      currency: string;
      nightlyMinor: number;
      baseNightlyMinor: number | null;
    }[];
    exchangeRates: { currency: string; rate: string | null }[];
  } | null;
  prepayment: View | null;
  fullPayment: View | null;
}

describe.skipIf(!hasInfra)("Faz 8.3 — müsaitlik takvimi ve canlı teklif", () => {
  let env: TestEnv;
  let root: LoggedIn;
  let villaId = "";
  let eurVillaId = "";
  let ipSeq = 1;

  const pub = (method: string, path: string, body?: unknown) =>
    env.app.request(`/public/v1${path}`, {
      method,
      headers: {
        "x-real-ip": `198.51.100.${ipSeq++ % 250}`,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const quote = async (checkIn: string, checkOut: string, extra: object = {}) =>
    json<Quote>(
      await expectStatus(
        await pub("POST", "/quote", { villaId, checkIn, checkOut, ...extra }),
        200,
      ),
    );

  beforeAll(async () => {
    env = await createTestEnv();
    await enableLegalPages(env);
    root = await bootstrapSuperAdmin(env);
    await expectStatus(await root.client.put("/exchange-rates/EUR", { rate: "40.5" }), 200);
    const region = await createRegion(root, "Kalkan");
    const v = await createVilla(root, "Takvim Villa", region);
    const doc = await json<VillaDoc>(await root.client.get(`/villas/${v.id}`));
    await expectStatus(
      await root.client.put(
        `/villas/${v.id}`,
        saveBody(doc, {
          cleaningFeeMinor: 150_000,
          cleaningCurrency: "TRY",
          cleaningWaivedFromNights: 7,
          poolHeatingFeeMinor: 50_000,
          poolHeatingCurrency: "TRY",
          poolHeatingMonths: [6],
          depositMinor: 500_000,
          depositCurrency: "TRY",
        }),
      ),
      200,
    );
    await env.database.db
      .update(villas)
      .set({ isActive: true, maxGuests: 6, minimumStayNights: 3 })
      .where(eq(villas.id, v.id));
    villaId = v.id;
    // Sezonlar: Haziran 4.000 TL, Temmuz 6.000 TL; Ağustos fiyatsız. 20–24 Temmuz %10 indirim.
    for (const [first, last, amount] of [
      [d(6, 1), d(6, 30), "4000"],
      [d(7, 1), d(7, 31), "6000"],
    ] as const)
      await expectStatus(
        await root.client.post(`/villas/${villaId}/prices`, {
          firstNight: first,
          lastNight: last,
          nightlyAmount: amount,
          currency: "TRY",
        }),
        201,
      );
    await expectStatus(
      await root.client.post(`/villas/${villaId}/discounts`, {
        firstNight: d(7, 20),
        lastNight: d(7, 24),
        kind: "percent",
        percent: 10,
      }),
      201,
    );
    // 10–15 Haziran sahip bloğu
    await expectStatus(
      await root.client.post(`/villas/${villaId}/blocks`, {
        firstNight: d(6, 10),
        lastNight: d(6, 14),
      }),
      201,
    );

    const e = await createVilla(root, "Euro Villa", region);
    await env.database.db
      .update(villas)
      .set({ isActive: true, maxGuests: 4 })
      .where(eq(villas.id, e.id));
    await expectStatus(
      await root.client.post(`/villas/${e.id}/prices`, {
        firstNight: d(6, 1),
        lastNight: d(6, 30),
        nightlyAmount: "100",
        currency: "EUR",
      }),
      201,
    );
    eurVillaId = e.id;
  });
  afterAll(() => env?.close());
  beforeEach(async () => ensureSession(env, root));

  it("takvim verisi: dolu aralık, fiyatsız geceler, kurallar ve bugün; pasif villa 404", async () => {
    const a = await json<{
      today: string;
      busy: { checkIn: string; checkOut: string }[];
      unpriced: { checkIn: string; checkOut: string }[];
      rules: { minNights: number | null; orphanRuleEnabled: boolean; maxNights: number };
      nightly: { checkIn: string; checkOut: string; nightlyMinor: number }[];
    }>(
      await expectStatus(
        await pub("GET", `/villas/${villaId}/availability?from=${d(5, 25)}&to=${d(8, 5)}`),
        200,
      ),
    );
    expect(a.busy).toEqual([{ checkIn: d(6, 10), checkOut: d(6, 15) }]);
    expect(a.unpriced).toEqual([
      { checkIn: d(5, 25), checkOut: d(6, 1) },
      { checkIn: d(8, 1), checkOut: d(8, 5) },
    ]);
    expect(a.rules).toEqual({ minNights: 3, orphanRuleEnabled: true, maxNights: 90 });
    // Gecelik fiyatlar (TRY kuruş, indirim dahil); dolu gecelerin fiyatı da görünür, fiyatsız geceler yok.
    expect(a.nightly).toEqual([
      { checkIn: d(6, 1), checkOut: d(7, 1), nightlyMinor: 400_000 },
      { checkIn: d(7, 1), checkOut: d(7, 20), nightlyMinor: 600_000 },
      { checkIn: d(7, 20), checkOut: d(7, 25), nightlyMinor: 540_000, baseNightlyMinor: 600_000 },
      { checkIn: d(7, 25), checkOut: d(8, 1), nightlyMinor: 600_000 },
    ]);
    expect(a.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(JSON.stringify(a)).not.toMatch(/note|owner|reservationId/);
    await env.database.db.update(villas).set({ isActive: false }).where(eq(villas.id, eurVillaId));
    expect((await pub("GET", `/villas/${eurVillaId}/availability`)).status).toBe(404);
    await env.database.db.update(villas).set({ isActive: true }).where(eq(villas.id, eurVillaId));
  });

  it("sezon geçişi, temizlik ayrı, depozito ayrı; toplam = konaklama + temizlik", async () => {
    const q = await quote(d(6, 28), d(7, 2), { guests: 4 });
    expect(q).toMatchObject({ bookable: true, nights: 4, reasons: [] });
    expect(q.breakdown?.segments).toEqual([
      {
        checkIn: d(6, 28),
        checkOut: d(7, 1),
        nights: 3,
        currency: "TRY",
        nightlyMinor: 400_000,
        baseNightlyMinor: null,
      },
      {
        checkIn: d(7, 1),
        checkOut: d(7, 2),
        nights: 1,
        currency: "TRY",
        nightlyMinor: 600_000,
        baseNightlyMinor: null,
      },
    ]);
    expect(q.fullPayment).toMatchObject({
      accommodationMinor: 1_800_000,
      cleaningMinor: 150_000,
      poolHeatingMinor: 0,
      totalMinor: 1_950_000,
      depositMinor: 500_000,
    });
    expect(q.prepayment!.prepaymentMinor + q.prepayment!.remainingMinor).toBe(
      q.prepayment!.totalMinor,
    );
  });

  it("istemcinin gönderdiği tutar alanları hesaba girmez (fiyat yalnız sunucuda)", async () => {
    const honest = await quote(d(6, 28), d(7, 2));
    const tampered = await quote(d(6, 28), d(7, 2), {
      totalMinor: 1,
      accommodationMinor: 1,
      nightlyMinor: 1,
      price: "1",
    });
    expect(tampered.fullPayment).toEqual(honest.fullPayment);
    expect(tampered.breakdown).toEqual(honest.breakdown);
  });

  it("indirimli geceler indirimsiz fiyatla gösterilir; 7+ gecede temizlik düşer; tarih değişince tutar değişir", async () => {
    const q = await quote(d(7, 19), d(7, 26));
    expect(
      q.breakdown?.segments.map((s) => [s.checkIn, s.nights, s.nightlyMinor, s.baseNightlyMinor]),
    ).toEqual([
      [d(7, 19), 1, 600_000, null],
      [d(7, 20), 5, 540_000, 600_000],
      [d(7, 25), 1, 600_000, null],
    ]);
    expect(q.fullPayment).toMatchObject({
      accommodationMinor: 3_900_000,
      discountMinor: 300_000,
      cleaningMinor: 0,
      totalMinor: 3_900_000,
    });
    const shorter = await quote(d(7, 19), d(7, 22));
    expect(shorter.fullPayment?.totalMinor).toBe(600_000 + 2 * 540_000 + 150_000);
  });

  it("havuz ısıtma: yalnız sunulduğu ayda ek ücret; sunulmayan tarihte istenirse teklif yok", async () => {
    const june = await quote(d(6, 20), d(6, 24), { poolHeating: true });
    expect(june).toMatchObject({ bookable: true, poolHeatingOffered: true });
    expect(june.fullPayment).toMatchObject({
      poolHeatingMinor: 4 * 50_000,
      totalMinor: 4 * 400_000 + 150_000 + 4 * 50_000,
    });
    expect((await quote(d(7, 5), d(7, 9))).poolHeatingOffered).toBe(false);
    const july = await quote(d(7, 5), d(7, 9), { poolHeating: true });
    expect(july).toMatchObject({ bookable: false, prepayment: null, fullPayment: null });
    expect(july.reasons.map((r) => r.code)).toEqual(["POOL_HEATING"]);
  });

  it("uygun olmayan konaklamada tutar dönmez: dolu, minimum, boş gün, kapasite, fiyatsız gece", async () => {
    const cases: [string, string, object, string[]][] = [
      [d(6, 8), d(6, 12), {}, ["UNAVAILABLE"]],
      [d(6, 20), d(6, 22), {}, ["MIN_STAY"]],
      [d(6, 16), d(6, 20), {}, ["ORPHAN_GAP_BEFORE"]],
      [d(6, 20), d(6, 24), { guests: 7 }, ["CAPACITY"]],
      [d(7, 29), d(8, 3), {}, ["UNPRICED"]],
    ];
    for (const [a, b, extra, codes] of cases) {
      const q = await quote(a, b, extra);
      expect(q.bookable, `${a}–${b}`).toBe(false);
      expect(
        q.reasons.map((r) => r.code),
        `${a}–${b}`,
      ).toEqual(codes);
      expect(q.reasons.every((r) => r.message.length > 0)).toBe(true);
      expect([q.prepayment, q.fullPayment, q.breakdown]).toEqual([null, null, null]);
    }
    // Biçim hatası ve geçmiş tarih 400 (değişmedi)
    expect(
      (await pub("POST", "/quote", { villaId, checkIn: "2020-01-01", checkOut: "2020-01-03" }))
        .status,
    ).toBe(400);
  });

  it("yabancı para: geceler kendi para biriminde, kullanılan kur döner; TRY toplamı sunucuda", async () => {
    const q = json<Quote>(
      await expectStatus(
        await pub("POST", "/quote", { villaId: eurVillaId, checkIn: d(6, 1), checkOut: d(6, 4) }),
        200,
      ),
    );
    const r = await q;
    expect(r.breakdown).toEqual({
      segments: [
        {
          checkIn: d(6, 1),
          checkOut: d(6, 4),
          nights: 3,
          currency: "EUR",
          nightlyMinor: 10_000,
          baseNightlyMinor: null,
        },
      ],
      exchangeRates: [{ currency: "EUR", rate: "40.5" }],
    });
    expect(r.fullPayment?.accommodationMinor).toBe(3 * 10_000 * 40.5);
  });

  it("talep oluşturulurken fiyat ve kurallar yeniden uygulanır: teklif sonrası fiyat değişirse talep yeni fiyatla", async () => {
    const before = await quote(d(6, 2), d(6, 6));
    expect(before.fullPayment?.totalMinor).toBe(4 * 400_000 + 150_000);
    // Teklif alındıktan sonra Haziran fiyatı güncellenir (yönetici)
    const [june] = await env.database.db
      .select({ id: villaPrices.id })
      .from(villaPrices)
      .where(
        and(eq(villaPrices.villaId, villaId), sql`lower(${villaPrices.period}) = ${d(6, 1)}::date`),
      );
    await expectStatus(
      await root.client.put(`/villas/${villaId}/prices/${june!.id}`, {
        firstNight: d(6, 1),
        lastNight: d(6, 30),
        nightlyAmount: "4500",
        currency: "TRY",
      }),
      200,
    );
    const created = await json<{ totalMinor: number; code: string }>(
      await expectStatus(
        await pub("POST", "/reservations", {
          villaId,
          checkIn: d(6, 2),
          checkOut: d(6, 6),
          guestName: "Deniz Kaya",
          phone: "+90 532 000 00 01",
          email: "deniz@example.com",
          guests: 2,
          termsAccepted: true,
          privacyAcknowledged: true,
        }),
        201,
      ),
    );
    expect(created.totalMinor).toBe(4 * 450_000 + 150_000);
    // Bekleyen talep takvimi kapatmaz: aynı tarihlere yine teklif alınır; onaylanınca dolu.
    expect((await quote(d(6, 2), d(6, 6))).reasons).toEqual([]);
    const [row] = await env.database.db
      .select({ id: reservations.id })
      .from(reservations)
      .where(eq(reservations.code, created.code));
    await confirmInDb(env, row!.id);
    expect((await quote(d(6, 2), d(6, 6))).reasons.map((x) => x.code)).toEqual(["UNAVAILABLE"]);
  });
});
