import {
  bankAccounts,
  externalCalendarEvents,
  mailOutbox,
  paymentMethods,
  westernUnionAccounts,
  reservationStatusHistory,
  reservations,
  villaBlocks,
  villaImages,
  villas,
} from "@villa/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadReservationView } from "../../src/mail/context.ts";
import { createRegion, createVilla, enableLegalPages, expectStatus, json } from "./fixtures.ts";
import {
  auditActions,
  bootstrapSuperAdmin,
  createTestEnv,
  ensureSession,
  hasInfra,
  inviteUser,
  type LoggedIn,
  type TestEnv,
} from "./harness.ts";

interface Reservation {
  id: string;
  code: string;
  status: string;
  revision: number;
  guestName: string;
  phone: string;
  identityNumber: string | null;
  piiMasked: boolean;
  checkIn: string;
  checkOut: string;
  totalTryMinor: number;
  prepaymentTryMinor: number;
  remainingTryMinor: number;
  paidTryMinor: number;
  accommodationTryMinor: number;
  exchangeRate: string | null;
  depositTryMinor: number | null;
  paymentLinkStatus: string | null;
  payment: { state: string; balanceMinor: number };
  statusHistory: { fromStatus: string | null; toStatus: string; reason: string | null }[];
}

const Y = 2027;
const d = (m: number, day: number) =>
  `${Y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

const guest = {
  guestName: "Ayşe Yılmaz",
  phone: "+90 532 123 45 67",
  email: "ayse@example.com",
  identityNumber: "10000000146",
  guests: 4,
};

describe.skipIf(!hasInfra)("Faz 5 — takvim, rezervasyon, ödeme", () => {
  let env: TestEnv;
  let root: LoggedIn;
  let rm: LoggedIn;
  let finance: LoggedIn;
  let viewer: LoggedIn;
  let editor: LoggedIn;
  let region: string;

  beforeAll(async () => {
    env = await createTestEnv();
    await enableLegalPages(env);
    root = await bootstrapSuperAdmin(env);
    rm = await inviteUser(env, root.client, "rm@example.com", ["reservation_manager"]);
    finance = await inviteUser(env, root.client, "finance@example.com", ["finance"]);
    viewer = await inviteUser(env, root.client, "viewer@example.com", ["viewer"]);
    editor = await inviteUser(env, root.client, "editor@example.com", ["editor"]);
    region = await createRegion(root, "Kaş");
  });
  afterAll(() => env?.close());
  beforeEach(async () => {
    for (const u of [root, rm, finance, viewer, editor]) await ensureSession(env, u);
  });

  /** Fiyatlı villa: tüm yıl gecelik `nightly` (villa para biriminde). */
  async function pricedVilla(
    name: string,
    opts: { currency?: "TRY" | "EUR"; nightly?: string; active?: boolean; minNights?: number } = {},
  ) {
    const v = await createVilla(root, name, region);
    const currency = opts.currency ?? "TRY";
    await env.database.db
      .update(villas)
      .set({
        isActive: opts.active ?? false,
        maxGuests: 8,
        minimumStayNights: opts.minNights ?? null,
        depositMinor: 500_000,
        depositCurrency: "TRY",
      })
      .where(eq(villas.id, v.id));
    await expectStatus(
      await root.client.post(`/villas/${v.id}/prices`, {
        firstNight: d(1, 1),
        lastNight: d(12, 30),
        nightlyAmount: opts.nightly ?? "1234.56",
        currency,
      }),
      201,
    );
    return v.id;
  }

  const create = (user: LoggedIn, villaId: string, checkIn: string, checkOut: string, extra = {}) =>
    user.client.post("/reservations", { villaId, checkIn, checkOut, ...guest, ...extra });

  async function created(villaId: string, checkIn: string, checkOut: string, extra = {}) {
    return json<Reservation>(
      await expectStatus(await create(rm, villaId, checkIn, checkOut, extra), 201),
    );
  }

  const get = async (user: LoggedIn, id: string) =>
    json<Reservation>(await expectStatus(await user.client.get(`/reservations/${id}`), 200));

  const blockCount = async (villaId: string) =>
    (await env.database.db.select().from(villaBlocks).where(eq(villaBlocks.villaId, villaId)))
      .length;

  /** Önce yapılmış ödeme kaydedilir (burada ön ödeme), sonra durum "onaylandı" yapılır. */
  const setPaid = (user: LoggedIn, id: string, amount: string, onArrival = "0") =>
    user.client.put(`/reservations/${id}/paid-amount`, {
      prepaymentPaid: amount,
      onArrivalPaid: onArrival,
    });
  const pay = async (user: LoggedIn, id: string, amount = "1000.00") => {
    const paid = await setPaid(user, id, amount);
    if (paid.status !== 200) return paid;
    return user.client.post(`/reservations/${id}/status`, { to: "confirmed" });
  };

  /** Oluşturup onaylar (bekleyen talep takvimi kapatmaz; yalnız onaylı kapatır — 0020). */
  async function confirmedRes(villaId: string, checkIn: string, checkOut: string, extra = {}) {
    const r = await created(villaId, checkIn, checkOut, extra);
    await expectStatus(await pay(finance, r.id), 200);
    return r;
  }

  /* ─────────────────────────────────────────────── */

  describe("oluşturma ve kuruş hassas snapshot", () => {
    it("TRY villa: sunucu fiyatı hesaplar, kod üretilir, bekleyen takvimi kapatmaz, ön ödeme + kalan = toplam", async () => {
      const villaId = await pricedVilla("TRY Villa");
      const r = await created(villaId, d(6, 1), d(6, 4));
      expect(r.code).toMatch(/^REZ-\d{4}-\d{4}$/);
      expect(r.status).toBe("pending");
      expect(r.accommodationTryMinor).toBe(3 * 123_456);
      expect(r.prepaymentTryMinor + r.remainingTryMinor).toBe(r.totalTryMinor);
      expect(Number.isInteger(r.totalTryMinor)).toBe(true);
      expect(r.depositTryMinor).toBe(500_000);
      expect(r.payment).toEqual({ state: "unpaid", balanceMinor: r.totalTryMinor });
      expect(await blockCount(villaId)).toBe(0);
      expect(await auditActions(env, "reservation.create")).toHaveLength(1);
    });

    it("EUR villa: kayıttaki kur saklanır, sonradan kur değişse de tutar değişmez", async () => {
      await expectStatus(
        await root.client.put("/exchange-rates/eur", { rate: "35.12345678" }),
        200,
      );
      const villaId = await pricedVilla("EUR Villa", { currency: "EUR", nightly: "150.00" });
      const r = await created(villaId, d(7, 1), d(7, 5));
      expect(r.exchangeRate).toBe("35.12345678");
      // 4 × 150 EUR = 60 000 sent; × 35,12345678 = 2 107 407,4068 kuruş → 2 107 407
      expect(r.accommodationTryMinor).toBe(2_107_407);
      await expectStatus(await root.client.put("/exchange-rates/EUR", { rate: "40" }), 200);
      expect((await get(rm, r.id)).accommodationTryMinor).toBe(2_107_407);
    });

    it("kur sabitleme (eski sistemle aynı): ödeme tercihi/elle ön ödeme değişince yeniden fiyatlanmaz; tarih değişince o anki kurla", async () => {
      await expectStatus(await root.client.put("/exchange-rates/eur", { rate: "30" }), 200);
      const villaId = await pricedVilla("Kur Sabit Villa", { currency: "EUR", nightly: "100.00" });
      const r = await created(villaId, d(10, 1), d(10, 3)); // 2 × 100 EUR × 30 = 6.000 TL
      expect([r.exchangeRate, r.accommodationTryMinor]).toEqual(["30.00000000", 600_000]);
      // Rezervasyon anındaki döviz tutarı (admin "Orijinal Toplam") detayda döner
      const shown = (await get(rm, r.id)) as Reservation & {
        quoteCurrency: string;
        accommodationOriginalMinor: number | null;
      };
      expect([shown.quoteCurrency, shown.accommodationOriginalMinor]).toEqual(["EUR", 20_000]);
      await expectStatus(await root.client.put("/exchange-rates/EUR", { rate: "45" }), 200);
      const body = {
        villaId,
        checkIn: d(10, 1),
        checkOut: d(10, 3),
        ...guest,
        identityNumber: null,
      };
      const same = await json<Reservation>(
        await expectStatus(
          await rm.client.put(`/reservations/${r.id}`, {
            ...body,
            paymentPreference: "full_payment",
            prepaymentAmount: "999",
            expectedRevision: r.revision,
          }),
          200,
        ),
      );
      expect([same.exchangeRate, same.accommodationTryMinor, same.totalTryMinor]).toEqual([
        "30.00000000",
        600_000,
        r.totalTryMinor,
      ]);
      expect(
        (same as Reservation & { accommodationOriginalMinor: number | null })
          .accommodationOriginalMinor,
      ).toBe(20_000); // kur sabit: döviz tutarı da değişmez
      const moved = await json<Reservation>(
        await expectStatus(
          await rm.client.put(`/reservations/${r.id}`, {
            ...body,
            checkOut: d(10, 4),
            expectedRevision: same.revision,
          }),
          200,
        ),
      );
      expect([moved.exchangeRate, moved.accommodationTryMinor]).toEqual(["45.00000000", 1_350_000]);
    });

    it("villa genel para birimi TRY ama dönem fiyatı EUR: kayıtta para birimi EUR, kur ve döviz tutarı saklanır", async () => {
      await expectStatus(await root.client.put("/exchange-rates/eur", { rate: "30" }), 200);
      // Genel ayar TRY, dönem fiyatı EUR (yönetimde dönem bazında para birimi seçilebilir)
      const villaId = (await createVilla(root, "Karışık Para Villa", region)).id;
      await env.database.db.update(villas).set({ maxGuests: 8 }).where(eq(villas.id, villaId));
      await expectStatus(
        await root.client.post(`/villas/${villaId}/prices`, {
          firstNight: d(11, 1),
          lastNight: d(11, 20),
          nightlyAmount: "200.00",
          currency: "EUR",
        }),
        201,
      );
      const r = (await get(rm, (await created(villaId, d(11, 2), d(11, 4))).id)) as Reservation & {
        quoteCurrency: string;
        accommodationOriginalMinor: number | null;
      };
      expect([r.quoteCurrency, r.exchangeRate, r.accommodationOriginalMinor]).toEqual([
        "EUR",
        "30.00000000",
        40_000, // 2 × 200 EUR
      ]);
      expect(r.accommodationTryMinor).toBe(1_200_000); // 400 × 30
    });

    it("kur yoksa yabancı para villası fiyatlanmaz (tahmini kur yok) → 409", async () => {
      const villaId = await pricedVilla("GBP Villa");
      await env.database.db.execute(
        // fiyat dönemlerini GBP'ye çevir (kur tanımsız)
        sql`UPDATE villa_prices SET currency = 'GBP' WHERE villa_id = ${villaId}`,
      );
      const res = await create(rm, villaId, d(6, 1), d(6, 3));
      expect(res.status).toBe(409);
    });

    it("fiyatsız gece varsa 409; azami gece aşılırsa 400", async () => {
      const villaId = await pricedVilla("Kısmi Villa");
      expect((await create(rm, villaId, d(12, 29), `${Y + 1}-01-03`)).status).toBe(409);
      expect((await create(rm, villaId, d(1, 1), d(5, 1))).status).toBe(400);
    });

    it("rezervasyon özel fiyatı kaldırıldı: istekteki özel fiyat yok sayılır, tutar villa fiyatından", async () => {
      const villaId = await pricedVilla("Özel Fiyatsız Villa");
      const r = await created(villaId, d(8, 1), d(8, 3), {
        customPrice: { total: "5000.10", note: "Sadık misafir" },
      });
      expect(r.accommodationTryMinor).toBe(246_912); // villa fiyatı: 2 gece × 1.234,56
      expect("customPrice" in r).toBe(false);
      expect("customPriceNote" in r).toBe(false);
      expect("depositReceivedTryMinor" in r).toBe(false);
    });

    it("teklif ve detay ön ödeme oranını (baz puan) ve otomatik ön ödemeyi döndürür", async () => {
      const villaId = await pricedVilla("Oran Villa");
      const q = json<{ prepaymentRateBp: number }>(
        await expectStatus(
          await rm.client.post("/reservations/quote", {
            villaId,
            checkIn: d(9, 10),
            checkOut: d(9, 12),
            poolHeating: false,
          }),
          200,
        ),
      );
      const qr = await q;
      expect(qr.prepaymentRateBp).toBe(2000);
      expect((qr as unknown as { poolHeatingOffered: boolean }).poolHeatingOffered).toBe(false);
      const r = await created(villaId, d(9, 10), d(9, 12), { prepaymentAmount: "100" });
      const det = (await get(rm, r.id)) as Reservation & {
        prepaymentRateBp: number;
        autoPrepaymentTryMinor: number;
      };
      expect(det.prepaymentRateBp).toBe(2000);
      expect(det.prepaymentTryMinor).toBe(10_000);
      expect(det.autoPrepaymentTryMinor).toBe(49_400); // 2.469,12 × %20 = 493,82 → 494 TL
    });

    it("şimdi ödenecek tutar: elle girilebilir (toplamla sınırlı); tam ödemede toplam; kur/tutar sabit kalır", async () => {
      const villaId = await pricedVilla("Elle Ön Ödeme Villa");
      const r = await created(villaId, d(8, 20), d(8, 23), { prepaymentAmount: "1500.50" });
      expect([r.prepaymentTryMinor, r.remainingTryMinor]).toEqual([
        150_050,
        r.totalTryMinor - 150_050,
      ]);
      const body = {
        villaId,
        checkIn: d(8, 20),
        checkOut: d(8, 23),
        ...guest,
        identityNumber: null,
      };
      // tercih "tamamı": şimdi ödenecek = toplam; yeniden fiyatlama YOK (tutar aynı)
      const full = await json<Reservation>(
        await expectStatus(
          await rm.client.put(`/reservations/${r.id}`, {
            ...body,
            paymentPreference: "full_payment",
            expectedRevision: r.revision,
          }),
          200,
        ),
      );
      expect([full.totalTryMinor, full.prepaymentTryMinor, full.remainingTryMinor]).toEqual([
        r.totalTryMinor,
        r.totalTryMinor,
        0,
      ]);
      // otomatik ön ödemeye dönüş (prepaymentAmount boş)
      const auto = await json<Reservation & { autoPrepaymentTryMinor: number }>(
        await expectStatus(
          await rm.client.put(`/reservations/${r.id}`, {
            ...body,
            paymentPreference: "prepayment",
            prepaymentAmount: null,
            expectedRevision: full.revision,
          }),
          200,
        ),
      );
      expect(auto.prepaymentTryMinor).toBe(auto.autoPrepaymentTryMinor);
      expect(auto.totalTryMinor).toBe(r.totalTryMinor);
    });

    it("özel indirim: emlak sahibi kapıda ödemeden, firma ön ödemeden (ve komisyondan) düşer; sınırlar ve korunma", async () => {
      const villaId = await pricedVilla("Özel İndirim Villa");
      type Disc = Reservation & {
        ownerDiscountTryMinor: number;
        companyDiscountTryMinor: number;
        commissionTryMinor: number;
        autoPrepaymentTryMinor: number;
      };
      const quote = await json<{ prepayment: Disc }>(
        await expectStatus(
          await rm.client.post("/reservations/quote", {
            villaId,
            checkIn: d(10, 1),
            checkOut: d(10, 4),
            poolHeating: false,
          }),
          200,
        ),
      );
      const b = quote.prepayment;
      const r = (await created(villaId, d(10, 1), d(10, 4), {
        specialDiscount: { owner: "100", company: "50" },
      })) as Disc;
      expect([r.ownerDiscountTryMinor, r.companyDiscountTryMinor]).toEqual([10_000, 5_000]);
      expect(r.totalTryMinor).toBe(b.totalTryMinor - 15_000);
      expect(r.prepaymentTryMinor).toBe(b.prepaymentTryMinor - 5_000);
      expect(r.remainingTryMinor).toBe(b.remainingTryMinor - 10_000);
      expect(r.commissionTryMinor).toBe(b.commissionTryMinor - 5_000);
      // Otomatik ön ödeme indirimsiz tabandan
      expect(((await get(rm, r.id)) as Disc).autoPrepaymentTryMinor).toBe(b.prepaymentTryMinor);

      const body = {
        villaId,
        checkIn: d(10, 1),
        checkOut: d(10, 4),
        ...guest,
        identityNumber: null,
      };
      // İndirim gönderilmeden düzenleme: kayıtlı indirim ve tutarlar korunur
      const kept = (await json<Reservation>(
        await expectStatus(
          await rm.client.put(`/reservations/${r.id}`, {
            ...body,
            guestName: "Ayşe Kaya",
            expectedRevision: r.revision,
          }),
          200,
        ),
      )) as Disc;
      expect([kept.totalTryMinor, kept.prepaymentTryMinor, kept.remainingTryMinor]).toEqual([
        r.totalTryMinor,
        r.prepaymentTryMinor,
        r.remainingTryMinor,
      ]);
      expect(kept.commissionTryMinor).toBe(r.commissionTryMinor);
      // Sınır: firma indirimi ön ödemeyi aşamaz (alan hatası); kayıt değişmez
      const over = await rm.client.put(`/reservations/${r.id}`, {
        ...body,
        specialDiscount: { owner: "0", company: ((b.prepaymentTryMinor + 1) / 100).toFixed(2) },
        expectedRevision: kept.revision,
      });
      expect(over.status).toBe(400);
      expect(JSON.stringify(await over.json())).toContain("specialDiscount.company");
      // Tamamı ödemede kapıda ödeme yok: emlak sahibi indirimi uygulanamaz
      const fullOwner = await rm.client.put(`/reservations/${r.id}`, {
        ...body,
        paymentPreference: "full_payment",
        specialDiscount: { owner: "10", company: "0" },
        expectedRevision: kept.revision,
      });
      expect(fullOwner.status).toBe(400);
      // İndirim kaldırılınca tutarlar tabana döner
      const cleared = (await json<Reservation>(
        await expectStatus(
          await rm.client.put(`/reservations/${r.id}`, {
            ...body,
            specialDiscount: { owner: "0", company: "0" },
            expectedRevision: kept.revision,
          }),
          200,
        ),
      )) as Disc;
      expect([
        cleared.totalTryMinor,
        cleared.prepaymentTryMinor,
        cleared.remainingTryMinor,
      ]).toEqual([b.totalTryMinor, b.prepaymentTryMinor, b.remainingTryMinor]);
      expect(cleared.commissionTryMinor).toBe(b.commissionTryMinor);
      expect([cleared.ownerDiscountTryMinor, cleared.companyDiscountTryMinor]).toEqual([0, 0]);
      // Tarih değişince (yeniden fiyatlama) indirim yeni tabana uygulanır
      const moved = (await json<Reservation>(
        await expectStatus(
          await rm.client.put(`/reservations/${r.id}`, {
            ...body,
            checkIn: d(10, 5),
            checkOut: d(10, 8),
            specialDiscount: { owner: "100", company: "0" },
            expectedRevision: cleared.revision,
          }),
          200,
        ),
      )) as Disc;
      expect(moved.totalTryMinor).toBe(b.totalTryMinor - 10_000);
      expect(moved.remainingTryMinor).toBe(b.remainingTryMinor - 10_000);
    });

    it("özel indirim: elle ön ödeme ve tamamı ödeme ile birlikte doğru hesaplanır", async () => {
      const villaId = await pricedVilla("Özel İndirim Kenar Villa");
      type Disc = Reservation & { commissionTryMinor: number };
      // Aynı uzunlukta iki konaklama: biri firma 100 + emlak sahibi 200 indirimli
      const custom = (await created(villaId, d(11, 1), d(11, 4), {
        specialDiscount: { owner: "200", company: "100" },
      })) as Disc;
      const plain = (await created(villaId, d(11, 5), d(11, 8))) as Disc;
      expect(custom.totalTryMinor).toBe(plain.totalTryMinor - 30_000);
      expect(custom.prepaymentTryMinor).toBe(plain.prepaymentTryMinor - 10_000);
      expect(custom.remainingTryMinor).toBe(plain.remainingTryMinor - 20_000);
      expect(custom.prepaymentTryMinor + custom.remainingTryMinor).toBe(custom.totalTryMinor);
      expect(custom.commissionTryMinor).toBe(plain.commissionTryMinor - 10_000);
      // Elle ön ödeme (taban 3.000) + firma 500 → kaydedilen ön ödeme 2.500; toplam tutarlı
      const manual = (await created(villaId, d(11, 10), d(11, 13), {
        prepaymentAmount: "3000",
        specialDiscount: { owner: "0", company: "500" },
      })) as Disc;
      expect(manual.prepaymentTryMinor).toBe(250_000);
      expect(manual.prepaymentTryMinor + manual.remainingTryMinor).toBe(manual.totalTryMinor);
      // Tamamı ödeme + firma indirimi: kapıda 0, ön ödeme = indirimli toplam
      const full = (await created(villaId, d(11, 15), d(11, 18), {
        paymentPreference: "full_payment",
        specialDiscount: { owner: "0", company: "300" },
      })) as Disc;
      expect(full.remainingTryMinor).toBe(0);
      expect(full.prepaymentTryMinor).toBe(full.totalTryMinor);
      // Onaylı kayıtta indirim değişince ödeme durumu yeni toplamdan hesaplanır
      await expectStatus(await setPaid(finance, full.id, "100"), 200);
      const det = await get(rm, full.id);
      expect(det.payment.balanceMinor).toBe(full.totalTryMinor - 10_000);
    });

    it("liste: villanın kapak görseli en küçük boyutla döner; kapak yoksa null", async () => {
      const withCover = await pricedVilla("Kapaklı Liste Villa");
      const noCover = await pricedVilla("Kapaksız Liste Villa");
      await env.database.db.insert(villaImages).values({
        villaId: withCover,
        fileBase: "kapak",
        status: "ready",
        originalKey: "villas/x/kapak-orijinal.jpg",
        width: 1600,
        height: 1067,
        isCover: true,
        variants: [
          { width: 1600, key: "villas/x/kapak-1600.webp" },
          { width: 320, key: "villas/x/kapak-320.webp" },
          { width: 800, key: "villas/x/kapak-800.webp" },
        ],
      });
      const a = await created(withCover, d(9, 1), d(9, 3));
      const b = await created(noCover, d(9, 1), d(9, 3));
      const list = await json<{ items: (Reservation & { villaCoverUrl: string | null })[] }>(
        await expectStatus(await rm.client.get("/reservations?limit=100"), 200),
      );
      expect(list.items.find((i) => i.id === a.id)?.villaCoverUrl).toContain("kapak-320.webp");
      expect(list.items.find((i) => i.id === b.id)?.villaCoverUrl).toBeNull();
    });

    it("silme: yalnız iptal/reddedilmiş kayıt ve iptal yetkisiyle; takvim, geçmiş ve bekleyen e-postalar da gider", async () => {
      const villaId = await pricedVilla("Silme Villa");
      const r = await confirmedRes(villaId, d(7, 10), d(7, 12));
      expect(await blockCount(villaId)).toBe(1);
      // Aktif kayıt silinemez (önce iptal)
      const active = await root.client.delete(`/reservations/${r.id}`);
      expect(active.status).toBe(409);
      expect(JSON.stringify(await active.json())).toContain("Önce rezervasyonu iptal edin");
      await expectStatus(
        await root.client.post(`/reservations/${r.id}/status`, {
          to: "cancelled",
          reason: "Misafir vazgeçti",
        }),
        200,
      );
      // İptal yetkisi olmayan silemez
      expect((await viewer.client.delete(`/reservations/${r.id}`)).status).toBe(403);
      expect((await editor.client.delete(`/reservations/${r.id}`)).status).toBe(403);
      await expectStatus(await root.client.delete(`/reservations/${r.id}`), 204);
      expect((await root.client.get(`/reservations/${r.id}`)).status).toBe(404);
      expect(await blockCount(villaId)).toBe(0);
      const [hist] = await env.database.db
        .select({ n: sql<number>`count(*)::int` })
        .from(reservationStatusHistory)
        .where(eq(reservationStatusHistory.reservationId, r.id));
      expect(hist?.n).toBe(0);
      const [mails] = await env.database.db
        .select({ n: sql<number>`count(*)::int` })
        .from(mailOutbox)
        .where(
          and(eq(mailOutbox.entityId, r.id), sql`${mailOutbox.status} IN ('pending', 'failed')`),
        );
      expect(mails?.n).toBe(0);
      expect((await auditActions(env, "reservation.delete")).length).toBeGreaterThan(0);
      // Tekrar silme 404; tarihler yeniden rezerve edilebilir
      expect((await root.client.delete(`/reservations/${r.id}`)).status).toBe(404);
      await created(villaId, d(7, 10), d(7, 12));
    });

    it("minimum konaklama ve boş gün: kural ihlali 400; admin bilerek aşarsa kaydedilir ve denetlenir", async () => {
      const villaId = await pricedVilla("Min Villa", { minNights: 5 });
      expect((await create(rm, villaId, d(9, 1), d(9, 3))).status).toBe(400);
      const r = await created(villaId, d(9, 1), d(9, 3), { overrideStayRules: true });
      expect(r.status).toBe("pending");
      const [entry] = await auditActions(env, "reservation.create");
      expect(entry).toBeDefined();
    });

    it("misafir doğrulaması: geçersiz telefon / kimlik / kapasite 400", async () => {
      const villaId = await pricedVilla("Doğrulama Villa");
      expect((await create(rm, villaId, d(6, 1), d(6, 3), { phone: "abc" })).status).toBe(400);
      expect((await create(rm, villaId, d(6, 1), d(6, 3), { identityNumber: "12" })).status).toBe(
        400,
      );
      expect((await create(rm, villaId, d(6, 1), d(6, 3), { guests: 9 })).status).toBe(400);
      expect(await blockCount(villaId)).toBe(0);
    });
  });

  describe("çakışma ve takvim", () => {
    it("aynı tarihler 409; uç uca konaklama serbest; sahip bloğu rezervasyonla çakışamaz", async () => {
      const villaId = await pricedVilla("Çakışma Villa");
      await confirmedRes(villaId, d(6, 10), d(6, 15));
      expect((await create(rm, villaId, d(6, 14), d(6, 17))).status).toBe(409);
      await confirmedRes(villaId, d(6, 15), d(6, 18));
      expect(
        (
          await rm.client.post(`/villas/${villaId}/blocks`, {
            firstNight: d(6, 12),
            lastNight: d(6, 12),
          })
        ).status,
      ).toBe(409);
      await expectStatus(
        await rm.client.post(`/villas/${villaId}/blocks`, {
          firstNight: d(6, 18),
          lastNight: d(6, 20),
          note: "Sahip kullanımı",
        }),
        201,
      );
      expect((await create(rm, villaId, d(6, 19), d(6, 22))).status).toBe(409);
    });

    it("ret ve iptal takvimi aynı işlemde açar; yeniden açma takvim doluysa 409", async () => {
      const villaId = await pricedVilla("Ret Villa");
      const a = await created(villaId, d(6, 1), d(6, 5));
      expect(
        (await rm.client.post(`/reservations/${a.id}/status`, { to: "rejected" })).status,
      ).toBe(400); // gerekçe zorunlu
      await expectStatus(
        await rm.client.post(`/reservations/${a.id}/status`, {
          to: "rejected",
          reason: "Misafir vazgeçti",
        }),
        200,
      );
      expect(await blockCount(villaId)).toBe(0);
      const b = await confirmedRes(villaId, d(6, 3), d(6, 7));
      const reopen = await rm.client.post(`/reservations/${a.id}/status`, {
        to: "pending",
        reason: "Yanlışlıkla reddedildi",
      });
      expect(reopen.status).toBe(409);
      await expectStatus(
        await rm.client.post(`/reservations/${b.id}/status`, { to: "cancelled", reason: "İptal" }),
        200,
      );
      await expectStatus(
        await rm.client.post(`/reservations/${a.id}/status`, {
          to: "pending",
          reason: "Tekrar açıldı",
        }),
        200,
      );
      const history = (await get(rm, a.id)).statusHistory.map((h) => [h.toStatus, h.reason]);
      expect(history).toEqual([
        ["pending", null],
        ["rejected", "Misafir vazgeçti"],
        ["pending", "Tekrar açıldı"],
      ]);
    });

    it("takvim görünümü: türler, maskeli misafir adı, harici çakışma uyarısı; olay pasifleşince takvim açılır", async () => {
      const villaId = await pricedVilla("Takvim Villa");
      const r = await created(villaId, d(6, 1), d(6, 5));
      const source = await json<{ id: string }>(
        await expectStatus(
          await rm.client.post(`/villas/${villaId}/calendar-sources`, {
            name: "Airbnb",
            icalUrl: "https://example.com/cal.ics",
          }),
          201,
        ),
      );
      // Senkron (Faz 6) yerine olay doğrudan eklenir: mevcut rezervasyonla çakışan geç gelen kanal kaydı.
      const [ev] = await env.database.db
        .insert(externalCalendarEvents)
        .values({
          sourceId: source.id,
          villaId,
          externalUid: "uid-1",
          period: `[${d(6, 3)},${d(6, 8)})`,
        })
        .returning();
      const cal = await json<{
        blocks: { kind: string; guestName?: string }[];
        conflicts: unknown[];
      }>(
        await expectStatus(
          await viewer.client.get(`/villas/${villaId}/calendar?from=${d(5, 1)}&to=${d(7, 1)}`),
          200,
        ),
      );
      expect(cal.blocks.map((b) => b.kind).sort()).toEqual(["external", "reservation"]);
      // Bekleyen talep blok tutmaz ama takvimde (durumuyla) görünür.
      expect(cal.blocks.find((b) => b.kind === "reservation")).toMatchObject({
        guestName: "A*** Y***",
        status: "pending",
        reservationId: r.id,
      });
      expect(cal.conflicts).toHaveLength(1);
      // Bekleyen talep blok tutmadığı için sonradan gelen harici olay onayı engeller (tarih başka kanalda dolu).
      expect((await pay(finance, r.id)).status).toBe(409);
      // Harici olayla çakışan yeni kayıt reddedilir.
      expect((await create(rm, villaId, d(6, 6), d(6, 9))).status).toBe(409);
      expect(
        (
          await rm.client.post(`/villas/${villaId}/blocks`, {
            firstNight: d(6, 7),
            lastNight: d(6, 7),
          })
        ).status,
      ).toBe(409);
      await expectStatus(await rm.client.post(`/calendar/events/${ev!.id}/deactivate`), 200);
      await expectStatus(
        await finance.client.post(`/reservations/${r.id}/status`, { to: "confirmed" }),
        200,
      );
      await created(villaId, d(6, 6), d(6, 9));
      // Kaynak kapat/aç: elle kapatılan olay geri gelmez.
      await expectStatus(
        await rm.client.put(`/calendar/sources/${source.id}`, { isActive: false }),
        200,
      );
      await expectStatus(
        await rm.client.put(`/calendar/sources/${source.id}`, { isActive: true }),
        200,
      );
      const [after] = await env.database.db
        .select()
        .from(externalCalendarEvents)
        .where(eq(externalCalendarEvents.id, ev!.id));
      expect(after?.isActive).toBe(false);
      expect(await auditActions(env, "calendar.event.deactivate")).toHaveLength(1);
    });

    it("sahip bloğu düzenle/sil; rezervasyon bloğu blok ucundan değiştirilemez", async () => {
      const villaId = await pricedVilla("Blok Villa");
      const block = await json<{ id: string }>(
        await expectStatus(
          await rm.client.post(`/villas/${villaId}/blocks`, {
            firstNight: d(10, 1),
            lastNight: d(10, 3),
          }),
          201,
        ),
      );
      await expectStatus(
        await rm.client.put(`/calendar/blocks/${block.id}`, {
          firstNight: d(10, 2),
          lastNight: d(10, 6),
        }),
        200,
      );
      const r = await confirmedRes(villaId, d(10, 7), d(10, 9));
      expect(
        (
          await rm.client.put(`/calendar/blocks/${block.id}`, {
            firstNight: d(10, 2),
            lastNight: d(10, 8),
          })
        ).status,
      ).toBe(409);
      expect((await rm.client.delete(`/calendar/blocks/${r.id}`)).status).toBe(409);
      expect((await rm.client.delete(`/calendar/blocks/${block.id}`)).status).toBe(204);
      expect(await blockCount(villaId)).toBe(1);
    });

    it("takvim kapatma listesi: elle + iCal kapatmalar; tür, yaklaşan/geçmiş/tümü, villa filtresi", async () => {
      const villaId = await pricedVilla("Liste Blok Villa");
      const other = await pricedVilla("Diğer Blok Villa");
      const post = async (v: string, firstNight: string, lastNight: string, note?: string) =>
        json<{ id: string }>(
          await expectStatus(
            await rm.client.post(`/villas/${v}/blocks`, { firstNight, lastNight, note }),
            201,
          ),
        );
      const later = await post(villaId, d(9, 20), d(9, 22), "Sahip kullanımı");
      const sooner = await post(villaId, d(9, 5), d(9, 6));
      const past = await post(villaId, "2025-03-01", "2025-03-02", "Bakım");
      await post(other, d(9, 5), d(9, 6));
      await created(villaId, d(9, 10), d(9, 12)); // rezervasyon bloğu listede olmamalı
      const source = await json<{ id: string }>(
        await expectStatus(
          await rm.client.post(`/villas/${villaId}/calendar-sources`, {
            name: "Airbnb",
            icalUrl: "https://example.com/liste.ics",
          }),
          201,
        ),
      );
      const [ev] = await env.database.db
        .insert(externalCalendarEvents)
        .values({
          sourceId: source.id,
          villaId,
          externalUid: "liste-uid-1",
          period: `[${d(9, 14)},${d(9, 16)})`,
          summary: "Airbnb (Not available)",
        })
        .returning();
      type L = {
        items: {
          id: string;
          kind: string;
          externalEventId: string | null;
          summary: string | null;
          sourceName: string | null;
          villaId: string;
          firstNight: string;
          lastNight: string;
          checkOut: string;
          nights: number;
          note: string | null;
          createdByName: string | null;
          villaCoverUrl: string | null;
        }[];
        total: number;
      };
      const list = async (q: string) =>
        json<L>(await expectStatus(await rm.client.get(`/calendar/blocks?${q}`), 200));
      const up = await list(`villaId=${villaId}&kind=owner`);
      expect(up.items.map((b) => b.id)).toEqual([sooner.id, later.id]);
      expect(up.total).toBe(2);
      expect(up.items[1]).toMatchObject({
        kind: "owner",
        villaId,
        firstNight: d(9, 20),
        lastNight: d(9, 22),
        checkOut: d(9, 23),
        nights: 3,
        note: "Sahip kullanımı",
        villaCoverUrl: null,
      });
      expect(up.items[1]?.createdByName).toBeTruthy();
      expect((await list(`villaId=${villaId}&when=past`)).items.map((b) => b.id)).toEqual([
        past.id,
      ]);
      // Varsayılan: elle + iCal, tarih sırasıyla.
      const mixed = await list(`villaId=${villaId}`);
      expect(mixed.items.map((b) => b.kind)).toEqual(["owner", "external", "owner"]);
      expect(mixed.items[1]).toMatchObject({
        externalEventId: ev!.id,
        sourceName: "Airbnb",
        summary: "Airbnb (Not available)",
        firstNight: d(9, 14),
        checkOut: d(9, 16),
        nights: 2,
      });
      // En son kapatılan üstte.
      expect(
        (await list(`villaId=${villaId}&kind=owner&when=all&sort=created`)).items.map((b) => b.id),
      ).toEqual([past.id, sooner.id, later.id]);
      const ext = await list(`villaId=${villaId}&kind=external`);
      expect(ext.items.map((b) => b.externalEventId)).toEqual([ev!.id]);
      expect((await list(`villaId=${villaId}&when=all`)).total).toBe(4);
      const page = await list(`villaId=${villaId}&when=all&limit=1&offset=1`);
      expect(page.items).toHaveLength(1);
      expect(page.total).toBe(4);
      // iCal olayı elle pasifleşince listeden düşer.
      await expectStatus(await rm.client.post(`/calendar/events/${ev!.id}/deactivate`), 200);
      expect((await list(`villaId=${villaId}&kind=external`)).total).toBe(0);
      expect((await list("when=all")).items.some((b) => b.villaId === other)).toBe(true);
    });

    it("aynı tarihlere birden çok bekleyen talep; eşzamanlı onaylardan yalnız biri geçer", async () => {
      const villaId = await pricedVilla("Yarış Villa");
      const results = await Promise.all(
        Array.from({ length: 4 }, () => create(rm, villaId, d(11, 1), d(11, 4))),
      );
      expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201]);
      const ids = await Promise.all(results.map(async (r) => (await json<Reservation>(r)).id));
      for (const id of ids) await expectStatus(await setPaid(finance, id, "100"), 200);
      const confirms = await Promise.all(
        ids.map((id) => finance.client.post(`/reservations/${id}/status`, { to: "confirmed" })),
      );
      expect(confirms.filter((r) => r.status === 200)).toHaveLength(1);
      expect(confirms.filter((r) => r.status === 409)).toHaveLength(3);
      expect(await blockCount(villaId)).toBe(1);
    });

    it("onay: çakışan bekleyen talepler otomatik reddedilir (gerekçe, e-posta, denetim); çakışmayan kalır", async () => {
      const villaId = await pricedVilla("Otomatik Ret Villa");
      const a = await created(villaId, d(11, 10), d(11, 14));
      const b = await created(villaId, d(11, 12), d(11, 16), { email: "b@example.com" });
      const c = await created(villaId, d(11, 14), d(11, 18)); // a ile uç uca
      await expectStatus(await pay(finance, a.id), 200);
      expect((await get(rm, a.id)).status).toBe("confirmed");
      const rb = await get(rm, b.id);
      expect(rb.status).toBe("rejected");
      expect(rb.statusHistory.at(-1)?.reason).toBe(
        `Tarihler başka bir rezervasyonla (${a.code}) onaylandı`,
      );
      expect((await get(rm, c.id)).status).toBe("pending");
      const mails = await env.database.db
        .select({ template: mailOutbox.template })
        .from(mailOutbox)
        .where(
          and(eq(mailOutbox.entityId, b.id), eq(mailOutbox.template, "reservation.cancelled")),
        );
      expect(mails).toHaveLength(1);
      // Onaylı dönemde yeni talep ve reddedilenin yeniden açılması 409.
      expect((await create(rm, villaId, d(11, 13), d(11, 15))).status).toBe(409);
      expect(
        (
          await rm.client.post(`/reservations/${b.id}/status`, {
            to: "pending",
            reason: "Tekrar",
          })
        ).status,
      ).toBe(409);
    });
  });

  describe("ödeme, onay, defter, depozito", () => {
    it("onay (eski sistemle aynı): alınan tutar yoksa reddedilir; yetki; onayda link ödendi + e-postalar bir kez", async () => {
      const villaId = await pricedVilla("Ödeme Villa");
      const r = await created(villaId, d(6, 1), d(6, 4));
      expect(
        (await root.client.post(`/reservations/${r.id}/status`, { to: "confirmed" })).status,
      ).toBe(409);
      expect(
        (await rm.client.post(`/reservations/${r.id}/status`, { to: "confirmed" })).status,
      ).toBe(403);
      expect((await setPaid(rm, r.id, "100")).status).toBe(403);
      await expectStatus(
        await rm.client.put(`/reservations/${r.id}/payment-link`, {
          url: "https://pay.example.com/x",
        }),
        200,
      );
      const ok = await json<Reservation>(
        await expectStatus(await pay(finance, r.id, "740.74"), 200),
      );
      expect(ok.status).toBe("confirmed");
      expect(ok.paidTryMinor).toBe(74_074);
      expect(ok.paymentLinkStatus).toBe("paid");
      expect(ok.payment.state).toBe("partial");
      const templates = async () =>
        (
          await env.database.db
            .select({ t: mailOutbox.template })
            .from(mailOutbox)
            .where(eq(mailOutbox.entityId, r.id))
            .orderBy(mailOutbox.createdAt)
        ).map((m) => m.t);
      const sent = await templates();
      // önce "ödemeniz alındı", sonra "onaylandı"; her biri bir kez
      expect(sent.filter((t) => t === "reservation.payment_received")).toHaveLength(1);
      expect(sent.filter((t) => t === "reservation.confirmed")).toHaveLength(1);
      expect(sent.indexOf("reservation.payment_received")).toBeLessThan(
        sent.indexOf("reservation.confirmed"),
      );
      expect(
        (await root.client.post(`/reservations/${r.id}/status`, { to: "confirmed" })).status,
      ).toBe(409); // zaten onaylı
      expect((await templates()).filter((t) => t === "reservation.confirmed")).toHaveLength(1);
      // onaylıda alınan tutar 0 yapılamaz
      expect((await setPaid(finance, r.id, "0")).status).toBe(400);
      // tamamı ödendi: alınan ≥ toplam
      const paid = await json<Reservation>(
        await expectStatus(
          await setPaid(finance, r.id, (r.totalTryMinor / 100 + 50).toFixed(2)),
          200,
        ),
      );
      expect(paid.payment).toEqual({ state: "paid", balanceMinor: 0 });
      // yapılmış ön ödeme + yapılmış kapıda ödeme ayrı tutulur; toplam ikisinin toplamı
      const split = (await json<Reservation>(
        await expectStatus(await setPaid(finance, r.id, "100", "50.50"), 200),
      )) as Reservation & { prepaymentPaidTryMinor: number; onArrivalPaidTryMinor: number };
      expect([
        split.prepaymentPaidTryMinor,
        split.onArrivalPaidTryMinor,
        split.paidTryMinor,
      ]).toEqual([10_000, 5_050, 15_050]);
      // onaylıda ikisi birden 0 olamaz
      expect((await setPaid(finance, r.id, "0", "0")).status).toBe(400);
    });

    it("düzenleme ile onay (durumu 'onaylandı' yapıp kaydetmek): alınan tutar şart; onayda e-postalar", async () => {
      const villaId = await pricedVilla("Düzenle Onay Villa");
      const r = await created(villaId, d(6, 10), d(6, 13));
      const body = {
        villaId,
        checkIn: d(6, 10),
        checkOut: d(6, 13),
        ...guest,
        identityNumber: null,
      };
      const noPay = await rm.client.put(`/reservations/${r.id}`, {
        ...body,
        status: "confirmed",
        expectedRevision: r.revision,
      });
      expect(noPay.status).toBe(400);
      expect(JSON.stringify(await noPay.json())).toContain("prepaymentPaid");
      // RM'nin onay yetkisi yok
      expect(
        (
          await rm.client.put(`/reservations/${r.id}`, {
            ...body,
            prepaymentPaid: "500",
            status: "confirmed",
            expectedRevision: r.revision,
          })
        ).status,
      ).toBe(403);
      // Alınan tutar da ödeme yetkisi ister (PUT /paid-amount ile aynı kural)
      expect(
        (
          await rm.client.put(`/reservations/${r.id}`, {
            ...body,
            onArrivalPaid: "500",
            expectedRevision: r.revision,
          })
        ).status,
      ).toBe(403);
      // Alınan tutar değişmeden kayıt serbest (gönderilmese de, aynı değer gönderilse de)
      await expectStatus(
        await rm.client.put(`/reservations/${r.id}`, {
          ...body,
          prepaymentPaid: "0",
          onArrivalPaid: "0",
          expectedRevision: r.revision,
        }),
        200,
      );
      // yalnız alınan tutar: kısmi ödendi, durum bekliyor
      const partial = await json<Reservation>(
        await expectStatus(
          await root.client.put(`/reservations/${r.id}`, {
            ...body,
            prepaymentPaid: "300",
            onArrivalPaid: "200",
            expectedRevision: r.revision + 1,
          }),
          200,
        ),
      );
      // toplam alınan = yapılmış ön ödeme + yapılmış kapıda ödeme
      expect([
        partial.status,
        partial.paidTryMinor,
        (partial as Reservation & { prepaymentPaidTryMinor: number }).prepaymentPaidTryMinor,
        (partial as Reservation & { onArrivalPaidTryMinor: number }).onArrivalPaidTryMinor,
        partial.payment.state,
      ]).toEqual(["pending", 50_000, 30_000, 20_000, "partial"]);
      const ok = await json<Reservation>(
        await expectStatus(
          await root.client.put(`/reservations/${r.id}`, {
            ...body,
            status: "confirmed",
            expectedRevision: partial.revision,
          }),
          200,
        ),
      );
      expect(ok.status).toBe("confirmed");
      const sent = (
        await env.database.db
          .select({ t: mailOutbox.template })
          .from(mailOutbox)
          .where(eq(mailOutbox.entityId, r.id))
      ).map((m) => m.t);
      expect(sent.filter((t) => t === "reservation.payment_received")).toHaveLength(1);
      expect(sent.filter((t) => t === "reservation.confirmed")).toHaveLength(1);
      expect(sent).toContain("reservation.received"); // admin oluşturmada "talebiniz alındı"
    });

    it("ödeme talebi (eski sistemle aynı): yönteme göre link / havale / Western Union e-postası; ret → iptal e-postası", async () => {
      const villaId = await pricedVilla("Talep Villa");
      const method = async (type: "credit_card" | "bank_transfer" | "western_union" | "paypal") =>
        (
          await env.database.db
            .insert(paymentMethods)
            .values({ type, isActive: true })
            .returning({ id: paymentMethods.id })
        )[0]!.id;
      const card = await method("credit_card");
      const bank = await method("bank_transfer");
      const wu = await method("western_union");
      const req = (id: string) => rm.client.post(`/reservations/${id}/payment-request`, {});
      const sent = async (id: string) =>
        (
          await env.database.db
            .select({ t: mailOutbox.template })
            .from(mailOutbox)
            .where(eq(mailOutbox.entityId, id))
        ).map((m) => m.t);
      const a = await created(villaId, d(11, 1), d(11, 3), { paymentMethodId: card });
      expect((await req(a.id)).status).toBe(409); // link kaydedilmemiş
      // PayPal: adres yoksa gönderilmez; adres varsa adres gider; rezervasyona özel link varsa link gider
      const paypal = await method("paypal");
      const p = await created(villaId, d(11, 17), d(11, 19), { paymentMethodId: paypal });
      expect((await req(p.id)).status).toBe(409);
      await expectStatus(
        await root.client.patch(`/payments/methods/${paypal}`, { paypalEmail: "gecersiz" }),
        400,
      );
      await expectStatus(
        await root.client.patch(`/payments/methods/${paypal}`, {
          paypalEmail: "Odeme@example.com",
        }),
        200,
      );
      await expectStatus(await req(p.id), 200);
      expect(await sent(p.id)).toContain("reservation.paypal_details");
      const ppView = await loadReservationView(env.database.db, p.id, {
        locale: "de",
        withShareLink: false,
        publicSiteOrigin: null,
        now: new Date(),
      });
      expect(ppView?.paypal?.email).toBe("Odeme@example.com");
      const pl = await created(villaId, d(11, 21), d(11, 23), { paymentMethodId: paypal });
      await expectStatus(
        await rm.client.put(`/reservations/${pl.id}/payment-link`, {
          url: "https://paypal.me/ornek/250EUR",
        }),
        200,
      );
      expect(await sent(pl.id)).toContain("reservation.payment_link");
      const b = await created(villaId, d(11, 5), d(11, 7), { paymentMethodId: bank });
      expect((await req(b.id)).status).toBe(409); // aktif banka hesabı yok
      await env.database.db
        .insert(bankAccounts)
        .values({ bankName: "Banka", accountHolder: "Şirket", iban: "TR00", isActive: true });
      const bOk = await json<Reservation>(await expectStatus(await req(b.id), 200));
      expect(bOk.paymentLinkStatus).toBe("sent");
      expect(await sent(b.id)).toContain("reservation.bank_details");
      const w = await created(villaId, d(11, 9), d(11, 11), { paymentMethodId: wu });
      expect((await req(w.id)).status).toBe(409);
      await env.database.db
        .insert(westernUnionAccounts)
        .values({ recipientName: "Ali Alıcı", isActive: true });
      await expectStatus(await req(w.id), 200);
      expect(await sent(w.id)).toContain("reservation.western_union_details");
      const noMethod = await created(villaId, d(11, 13), d(11, 15));
      expect((await req(noMethod.id)).status).toBe(409);
      // ret → misafire iptal e-postası
      await expectStatus(
        await root.client.post(`/reservations/${noMethod.id}/status`, {
          to: "rejected",
          reason: "Uygun değil",
        }),
        200,
      );
      expect(await sent(noMethod.id)).toContain("reservation.cancelled");
    });

    it("onaylı rezervasyon iptali: takvim açılır, iptal maili kuyruğa girer; alınan tutar korunur (iade kaydı yok)", async () => {
      const villaId = await pricedVilla("İptal Villa");
      const r = await created(villaId, d(6, 1), d(6, 4));
      await expectStatus(await pay(finance, r.id), 200);
      expect(
        (
          await finance.client.post(`/reservations/${r.id}/status`, {
            to: "cancelled",
            reason: "x yz",
          })
        ).status,
      ).toBe(403);
      await expectStatus(
        await rm.client.post(`/reservations/${r.id}/status`, {
          to: "cancelled",
          reason: "Misafir iptal etti",
        }),
        200,
      );
      expect(await blockCount(villaId)).toBe(0);
      const mails = await env.database.db
        .select()
        .from(mailOutbox)
        .where(
          and(eq(mailOutbox.entityId, r.id), eq(mailOutbox.template, "reservation.cancelled")),
        );
      expect(mails).toHaveLength(1);
      // İptal edilen doğrudan onaylanamaz
      expect(
        (await finance.client.post(`/reservations/${r.id}/status`, { to: "confirmed" })).status,
      ).toBe(409);
    });
  });

  describe("düzenleme, yetki, kişisel veri", () => {
    it("revizyon: eski revizyonla kayıt 409; tarih değişince fiyat yeniden hesaplanır ve blok taşınır", async () => {
      const villaId = await pricedVilla("Düzenleme Villa");
      const r = await get(rm, (await confirmedRes(villaId, d(6, 1), d(6, 4))).id);
      const body = { villaId, checkIn: d(6, 1), checkOut: d(6, 6), ...guest, identityNumber: null };
      const updated = await json<Reservation>(
        await expectStatus(
          await rm.client.put(`/reservations/${r.id}`, { ...body, expectedRevision: r.revision }),
          200,
        ),
      );
      expect(updated.accommodationTryMinor).toBe(5 * 123_456);
      expect(updated.revision).toBe(r.revision + 1);
      expect(
        (await rm.client.put(`/reservations/${r.id}`, { ...body, expectedRevision: r.revision }))
          .status,
      ).toBe(409);
      const [block] = await env.database.db
        .select()
        .from(villaBlocks)
        .where(eq(villaBlocks.reservationId, r.id));
      expect(block?.period).toBe(`[${d(6, 1)},${d(6, 6)})`);
      // Kimlik boş gönderildi: mevcut şifreli değer korunur.
      const id = await json<{ identityNumber: string }>(
        await rm.client.get(`/reservations/${r.id}/identity`),
      );
      expect(id.identityNumber).toBe("10000000146");
    });

    it("kişisel veri: Finans/görüntüleyici maskeli görür ve adla arayamaz; kimlik görüntüleme denetlenir", async () => {
      const villaId = await pricedVilla("PII Villa");
      const r = await created(villaId, d(6, 1), d(6, 4));
      const masked = await get(finance, r.id);
      expect(masked.piiMasked).toBe(true);
      expect(masked.guestName).toBe("A*** Y***");
      expect(masked.phone).toBe("***67");
      expect(masked.identityNumber).toBe("***");
      const full = await get(rm, r.id);
      expect([full.guestName, full.phone, full.identityNumber]).toEqual([
        "Ayşe Yılmaz",
        "+905321234567",
        "(kayıtlı)",
      ]);
      expect((await finance.client.get(`/reservations/${r.id}/identity`)).status).toBe(403);
      await expectStatus(await rm.client.get(`/reservations/${r.id}/identity`), 200);
      expect((await auditActions(env, "reservation.identity_view")).length).toBeGreaterThan(0);
      const search = await json<{ items: unknown[] }>(
        await viewer.client.get("/reservations?search=Ayşe"),
      );
      expect(search.items).toHaveLength(0);
      const byCode = await json<{ items: unknown[] }>(
        await viewer.client.get(`/reservations?search=${r.code}`),
      );
      expect(byCode.items).toHaveLength(1);
    });

    it("yetki: görüntüleyici/editör rezervasyon yazamaz; editör takvim göremez; kur girişi yalnız ayar yetkisiyle", async () => {
      const villaId = await pricedVilla("Yetki Villa");
      expect((await create(viewer, villaId, d(6, 1), d(6, 3))).status).toBe(403);
      expect((await create(editor, villaId, d(6, 1), d(6, 3))).status).toBe(403);
      expect((await editor.client.get(`/reservations`)).status).toBe(403);
      expect(
        (
          await viewer.client.post(`/villas/${villaId}/blocks`, {
            firstNight: d(6, 1),
            lastNight: d(6, 2),
          })
        ).status,
      ).toBe(403);
      expect((await rm.client.put("/exchange-rates/EUR", { rate: "36" })).status).toBe(403);
      expect((await finance.client.put("/exchange-rates/EUR", { rate: "36" })).status).toBe(403);
    });

    it("durum geçmişi işlemi yapanı kaydeder", async () => {
      const villaId = await pricedVilla("Geçmiş Villa");
      const r = await created(villaId, d(6, 1), d(6, 4));
      await expectStatus(await pay(finance, r.id), 200);
      const rows = await env.database.db
        .select()
        .from(reservationStatusHistory)
        .where(eq(reservationStatusHistory.reservationId, r.id));
      const confirmed = rows.find((h) => h.toStatus === "confirmed");
      expect(confirmed?.changedByUserId).toBeTruthy();
      expect(confirmed?.reason).toBe("Ödeme alındı, rezervasyon onaylandı");
      const [row] = await env.database.db
        .select()
        .from(reservations)
        .where(eq(reservations.id, r.id));
      expect(row?.confirmedAt).not.toBeNull();
    });
  });

  /* ─────────────── Public ─────────────── */

  describe("çocuk sayısı ve bizim not (yalnız admin)", () => {
    it("oluşturma ve düzenleme kaydeder; detayda döner; denetime yazılır; en az bir yetişkin kalır", async () => {
      const villaId = await pricedVilla("Çocuk Villa");
      const r = await json<Reservation & { children: number; internalNote: string | null }>(
        await expectStatus(
          await create(rm, villaId, d(9, 1), d(9, 4), {
            guests: 4,
            children: 2,
            internalNote: "Sahibi indirim istedi — GİZLİ-NOT-123",
          }),
          201,
        ),
      );
      expect(r.children).toBe(2);
      expect(r.internalNote).toBe("Sahibi indirim istedi — GİZLİ-NOT-123");
      const got = await get(rm, r.id);
      expect(got).toMatchObject({ children: 2, guests: 4 });
      // en az bir yetişkin: çocuk sayısı toplamdan az olmalı
      const bad = await create(rm, villaId, d(9, 10), d(9, 12), { guests: 2, children: 2 });
      expect(bad.status).toBe(400);
      expect(JSON.stringify(await bad.json())).toContain("children");
      expect((await create(rm, villaId, d(9, 10), d(9, 12), { children: -1 })).status).toBe(400);
      // düzenleme: çocuk ve not değişir; boş not temizlenir
      const body = { villaId, checkIn: d(9, 1), checkOut: d(9, 4), ...guest, identityNumber: null };
      const up = await json<{ children: number; internalNote: string | null; revision: number }>(
        await expectStatus(
          await rm.client.put(`/reservations/${r.id}`, {
            ...body,
            guests: 5,
            children: 1,
            internalNote: null,
            expectedRevision: r.revision,
          }),
          200,
        ),
      );
      expect(up).toMatchObject({ children: 1, internalNote: null });
      const [audit] = (await env.database.db.execute(
        sql`SELECT after FROM audit_events WHERE action = 'reservation.update' AND entity_id = ${r.id} ORDER BY created_at DESC LIMIT 1`,
      )) as unknown as { after: Record<string, unknown> }[];
      expect(audit?.after).toMatchObject({ children: 1, internalNoteChanged: true });
      // veritabanı kısıtı da korur
      await expect(
        env.database.db.update(reservations).set({ children: 9 }).where(eq(reservations.id, r.id)),
      ).rejects.toThrow();
    });

    it("bizim not misafire gitmez: e-posta/voucher görünümü ve public talep bu alanı taşımaz", async () => {
      const villaId = await pricedVilla("Not Villa", { active: true });
      const r = await created(villaId, d(10, 1), d(10, 4), { internalNote: "GİZLİ-NOT-456" });
      const view = await loadReservationView(env.database.db, r.id, {
        locale: "tr",
        withShareLink: true,
        publicSiteOrigin: "https://site.example",
        now: new Date(),
      });
      expect(view).not.toBeNull();
      expect(JSON.stringify(view)).not.toContain("GİZLİ-NOT-456");
      // public talep gövdesinde gönderilse bile yok sayılır; çocuk varsayılan 0
      const res = await env.app.request("/public/v1/reservations", {
        method: "POST",
        headers: { "x-real-ip": "198.51.100.201", "content-type": "application/json" },
        body: JSON.stringify({
          villaId,
          checkIn: d(10, 10),
          checkOut: d(10, 13),
          ...guest,
          phone: "+90 532 000 11 22", // ayrı numara: telefon başına günlük talep sınırı diğer testleri etkilemesin
          termsAccepted: true,
          privacyAcknowledged: true,
          internalNote: "SIZMAMALI",
          children: 3,
        }),
      });
      const pubRes = await json<{ code: string }>(await expectStatus(res, 201));
      expect(JSON.stringify(pubRes)).not.toContain("SIZMAMALI");
      const [row] = await env.database.db
        .select()
        .from(reservations)
        .where(eq(reservations.code, pubRes.code));
      expect(row?.internalNote).toBeNull();
      expect(row?.children).toBe(0);
    });
  });

  describe("public uçlar", () => {
    const pub = (method: string, path: string, body?: unknown, ip = "203.0.113.10") =>
      env.app.request(`/public/v1${path}`, {
        method,
        headers: { "x-real-ip": ip, ...(body ? { "content-type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    const request = (
      villaId: string,
      checkIn: string,
      checkOut: string,
      extra: object = {},
      ip?: string,
    ) =>
      pub(
        "POST",
        "/reservations",
        {
          villaId,
          checkIn,
          checkOut,
          ...guest,
          termsAccepted: true,
          privacyAcknowledged: true,
          ...extra,
        },
        ip ?? `198.51.100.${Math.floor(Math.random() * 250)}`,
      );

    it("pasif villa 404; teklif sunucuda hesaplanır; doluluk kim olduğunu göstermez", async () => {
      const passive = await pricedVilla("Pasif Villa");
      expect(
        (await pub("POST", "/quote", { villaId: passive, checkIn: d(6, 1), checkOut: d(6, 3) }))
          .status,
      ).toBe(404);
      const villaId = await pricedVilla("Public Villa", { active: true });
      const q = await json<{ available: boolean; prepayment: { totalMinor: number } }>(
        await expectStatus(
          await pub("POST", "/quote", { villaId, checkIn: d(6, 1), checkOut: d(6, 3) }),
          200,
        ),
      );
      expect(q.available).toBe(true);
      expect(q.prepayment.totalMinor).toBe(2 * 123_456);
      await confirmedRes(villaId, d(6, 1), d(6, 3));
      await created(villaId, d(6, 10), d(6, 12));
      await created(villaId, d(6, 11), d(6, 14));
      const avail = await json<{ busy: unknown[]; pending: unknown[] }>(
        await expectStatus(
          await pub("GET", `/villas/${villaId}/availability?from=${d(5, 1)}&to=${d(7, 1)}`),
          200,
        ),
      );
      expect(avail.busy).toEqual([{ checkIn: d(6, 1), checkOut: d(6, 3) }]);
      // Onay bekleyen talepler ayrı ve birleştirilmiş (takvimi kapatmaz).
      expect(avail.pending).toEqual([{ checkIn: d(6, 10), checkOut: d(6, 14) }]);
      expect(JSON.stringify(avail)).not.toContain("Ayşe");
    });

    it("talep: bekleyen kayıt + alındı maili; koşul onayı, bot tuzağı, geçmiş tarih reddedilir", async () => {
      const villaId = await pricedVilla("Talep Villa", { active: true });
      const res = await json<{ code: string; status: string; totalMinor: number }>(
        await expectStatus(await request(villaId, d(6, 10), d(6, 13)), 201),
      );
      expect(res.status).toBe("pending");
      expect(res.totalMinor).toBeGreaterThan(0);
      const [row] = await env.database.db
        .select()
        .from(reservations)
        .where(eq(reservations.code, res.code));
      expect(row?.source).toBe("public");
      expect(row?.termsAcceptedAt).not.toBeNull();
      expect(
        (await env.database.db.select().from(mailOutbox).where(eq(mailOutbox.entityId, row!.id)))
          .map((m) => m.template)
          .sort(),
      ).toEqual(["admin.reservation_request", "reservation.received"]);
      expect((await request(villaId, d(7, 1), d(7, 3), { termsAccepted: false })).status).toBe(400);
      expect((await request(villaId, d(7, 1), d(7, 3), { website: "spam" })).status).toBe(400);
      expect((await request(villaId, "2020-01-01", "2020-01-03")).status).toBe(400);
      // istemci tutar gönderse bile yok sayılır (sözleşmede alan yok)
      const r2 = await json<{ totalMinor: number }>(
        await expectStatus(
          await request(villaId, d(8, 1), d(8, 3), { totalTryMinor: 1 }, "198.51.100.77"),
          201,
        ),
      );
      expect(r2.totalMinor).toBe(2 * 123_456);
    });

    it("public kurallar kesin: minimum konaklama ihlali admin istisnası olmadan 400", async () => {
      const villaId = await pricedVilla("Public Min Villa", { active: true, minNights: 4 });
      expect((await request(villaId, d(6, 10), d(6, 12))).status).toBe(400);
    });

    it("eşzamanlı 5 public talep aynı tarihlere: hepsi bekleyen talep olarak kaydedilir (takvim kapanmaz)", async () => {
      const villaId = await pricedVilla("Public Yarış", { active: true });
      const results = await Promise.all(
        Array.from({ length: 5 }, (_, i) =>
          request(villaId, d(9, 10), d(9, 14), { phone: `+90532000000${i}` }, `192.0.2.${i + 1}`),
        ),
      );
      expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
      expect(await blockCount(villaId)).toBe(0);
    });

    it("hız sınırı: aynı telefondan günde en fazla 3 talep", async () => {
      const villaId = await pricedVilla("Limit Villa", { active: true });
      for (let i = 0; i < 3; i++)
        await expectStatus(
          await request(
            villaId,
            d(10, 1 + i * 3),
            d(10, 3 + i * 3),
            { phone: "+905559998877" },
            `192.0.2.${50 + i}`,
          ),
          201,
        );
      const fourth = await request(
        villaId,
        d(10, 20),
        d(10, 22),
        { phone: "+905559998877" },
        "192.0.2.60",
      );
      expect(fourth.status).toBe(429);
    });
  });

  /* Aynı gün devir: konaklama [giriş, çıkış) — çıkış günü geceye dahil değil; o gün yeni giriş yapılabilir. */
  describe("aynı gün çıkış–giriş [checkIn, checkOut)", () => {
    const quote = (villaId: string, checkIn: string, checkOut: string, reservationId?: string) =>
      rm.client.post("/reservations/quote", {
        villaId,
        checkIn,
        checkOut,
        ...(reservationId ? { reservationId } : {}),
      });
    const quoteBody = async (r: Response) =>
      json<{
        available: boolean;
        violations: { code: string }[];
        prepayment: { accommodationTryMinor: number };
      }>(await expectStatus(r, 200));

    it("A 10–15 ve B 15–20 (ve C 5–10) geçerli; gerçek çakışma 409; sıfır gece 400", async () => {
      const villaId = await pricedVilla("Devir Villa", { nightly: "1000" });
      await confirmedRes(villaId, d(8, 10), d(8, 15));
      await confirmedRes(villaId, d(8, 15), d(8, 20)); // çıkış günü = yeni giriş
      await confirmedRes(villaId, d(8, 5), d(8, 10)); // çıkışı A'nın girişi
      for (const [a, b] of [
        [d(8, 14), d(8, 16)], // tek gece kesişme
        [d(8, 12), d(8, 13)], // içinde
        [d(8, 1), d(8, 25)], // kapsayan
        [d(8, 19), d(8, 21)], // B'nin son gecesi
      ] as const)
        expect((await create(rm, villaId, a, b)).status).toBe(409);
      expect((await create(rm, villaId, d(8, 25), d(8, 25))).status).toBe(400);
      expect((await create(rm, villaId, d(8, 26), d(8, 25))).status).toBe(400);
      expect(await blockCount(villaId)).toBe(3);
      // Bloklar uç uca: [5,10) [10,15) [15,20)
      const periods = (
        await env.database.db.select().from(villaBlocks).where(eq(villaBlocks.villaId, villaId))
      )
        .map((b) => b.period)
        .sort();
      expect(periods).toEqual([
        `[${d(8, 5)},${d(8, 10)})`,
        `[${d(8, 10)},${d(8, 15)})`,
        `[${d(8, 15)},${d(8, 20)})`,
      ]);
    });

    it("teklif: devir tarihi müsait; gece sayısı ve konaklama tutarı çıkış gecesini içermez", async () => {
      const villaId = await pricedVilla("Devir Teklif Villa", { nightly: "1000" });
      await confirmedRes(villaId, d(8, 10), d(8, 15));
      const q = await quoteBody(await quote(villaId, d(8, 15), d(8, 20)));
      expect(q.available).toBe(true);
      expect(q.violations).toEqual([]);
      expect(q.prepayment.accommodationTryMinor).toBe(5 * 100_000); // 15,16,17,18,19 geceleri
      expect((await quoteBody(await quote(villaId, d(8, 14), d(8, 20)))).available).toBe(false);
    });

    it("düzenleme: kendi kaydı hariç tutulur, diğer kayıtlar denetlenir (teklif ve kaydetme aynı kural)", async () => {
      const villaId = await pricedVilla("Devir Düzenleme Villa", { nightly: "1000" });
      const a = await confirmedRes(villaId, d(8, 10), d(8, 15));
      const b = await get(rm, (await confirmedRes(villaId, d(8, 22), d(8, 25))).id);
      // Kendi tarihleri ve kendisiyle kesişen yeni tarih: reservationId ile müsait, onsuz dolu
      expect((await quoteBody(await quote(villaId, d(8, 22), d(8, 26)))).available).toBe(false);
      expect((await quoteBody(await quote(villaId, d(8, 22), d(8, 26), b.id))).available).toBe(
        true,
      );
      // Devir konumuna taşıma: A'nın çıkış günü giriş
      expect((await quoteBody(await quote(villaId, d(8, 15), d(8, 20), b.id))).available).toBe(
        true,
      );
      const body = { villaId, ...guest, checkIn: d(8, 15), checkOut: d(8, 20) };
      const moved = await json<Reservation>(
        await expectStatus(
          await rm.client.put(`/reservations/${b.id}`, { ...body, expectedRevision: b.revision }),
          200,
        ),
      );
      expect([moved.checkIn, moved.checkOut]).toEqual([d(8, 15), d(8, 20)]);
      // Başka kaydı ezmek yok: kendi id'si verilse de A ile kesişen tarih dolu ve kaydedilemez
      expect((await quoteBody(await quote(villaId, d(8, 14), d(8, 20), b.id))).available).toBe(
        false,
      );
      expect(
        (
          await rm.client.put(`/reservations/${b.id}`, {
            ...body,
            checkIn: d(8, 14),
            expectedRevision: moved.revision,
          })
        ).status,
      ).toBe(409);
      // Başka rezervasyonun kimliği yalnız onun bloğunu yok sayar (A'yı yok saymak B'yi serbest bırakmaz)
      expect((await quoteBody(await quote(villaId, d(8, 16), d(8, 18), a.id))).available).toBe(
        false,
      );
      // Sıfır geceye düşürme reddedilir
      expect(
        (
          await rm.client.put(`/reservations/${b.id}`, {
            ...body,
            checkOut: d(8, 15),
            expectedRevision: moved.revision,
          })
        ).status,
      ).toBe(400);
    });

    it("sahip bloğu ve harici (iCal) olay aynı kurala uyar: uç uca serbest, kesişen 409", async () => {
      const villaId = await pricedVilla("Devir Blok Villa", { nightly: "1000" });
      await confirmedRes(villaId, d(8, 10), d(8, 15));
      // Sahip bloğu: dahil geceler 15–19 → [15,20); önce 5–9 → [5,10)
      await expectStatus(
        await rm.client.post(`/villas/${villaId}/blocks`, {
          firstNight: d(8, 15),
          lastNight: d(8, 19),
        }),
        201,
      );
      await expectStatus(
        await rm.client.post(`/villas/${villaId}/blocks`, {
          firstNight: d(8, 5),
          lastNight: d(8, 9),
        }),
        201,
      );
      expect(
        (
          await rm.client.post(`/villas/${villaId}/blocks`, {
            firstNight: d(8, 14),
            lastNight: d(8, 14),
          })
        ).status,
      ).toBe(409);
      // Harici olay (iCal DTEND hariç) [20,25): rezervasyon 25 girişli serbest, 24 girişli 409
      const source = await json<{ id: string }>(
        await expectStatus(
          await rm.client.post(`/villas/${villaId}/calendar-sources`, {
            name: "Airbnb",
            icalUrl: "https://example.com/devir.ics",
          }),
          201,
        ),
      );
      await env.database.db.insert(externalCalendarEvents).values({
        sourceId: source.id,
        villaId,
        externalUid: "devir-1",
        period: `[${d(8, 20)},${d(8, 25)})`,
      });
      await confirmedRes(villaId, d(8, 25), d(8, 28));
      expect((await create(rm, villaId, d(8, 24), d(8, 26))).status).toBe(409);
      // Harici olayın girişi = sahip bloğunun çıkışı (20): uç uca
      const blocks = await env.database.db
        .select()
        .from(villaBlocks)
        .where(eq(villaBlocks.villaId, villaId));
      expect(blocks.map((b) => [b.kind, b.period]).sort()).toEqual(
        [
          ["external", `[${d(8, 20)},${d(8, 25)})`],
          ["owner", `[${d(8, 15)},${d(8, 20)})`],
          ["owner", `[${d(8, 5)},${d(8, 10)})`],
          ["reservation", `[${d(8, 10)},${d(8, 15)})`],
          ["reservation", `[${d(8, 25)},${d(8, 28)})`],
        ].sort(),
      );
    });

    it("takvim görünümü devir gününü iki ayrı kayıt olarak verir (çıkış = giriş)", async () => {
      const villaId = await pricedVilla("Devir Takvim Villa");
      await confirmedRes(villaId, d(8, 10), d(8, 15));
      await confirmedRes(villaId, d(8, 15), d(8, 20));
      const cal = await json<{ blocks: { checkIn: string; checkOut: string }[] }>(
        await expectStatus(
          await viewer.client.get(`/villas/${villaId}/calendar?from=${d(8, 1)}&to=${d(9, 1)}`),
          200,
        ),
      );
      expect(cal.blocks.map((b) => [b.checkIn, b.checkOut])).toEqual([
        [d(8, 10), d(8, 15)],
        [d(8, 15), d(8, 20)],
      ]);
    });
  });
});
