import {
  externalCalendarEvents,
  mailOutbox,
  reservationStatusHistory,
  reservations,
  villaBlocks,
  villas,
} from "@villa/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createRegion, createVilla, expectStatus, json } from "./fixtures.ts";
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
  depositReceivedTryMinor: number;
  depositReturnedTryMinor: number;
  paymentLinkStatus: string | null;
  payment: { state: string; balanceMinor: number };
  ledger: { id: string; kind: string; amountTryMinor: number; voidedAt: string | null }[];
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
        pricingCurrency: currency,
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

  const pay = (user: LoggedIn, id: string, amount = "1000.00") =>
    user.client.post(`/reservations/${id}/confirm-payment`, {
      amount,
      method: "bank_transfer",
      receivedOn: d(1, 5),
    });

  /* ─────────────────────────────────────────────── */

  describe("oluşturma ve kuruş hassas snapshot", () => {
    it("TRY villa: sunucu fiyatı hesaplar, kod üretilir, takvim kapanır, ön ödeme + kalan = toplam", async () => {
      const villaId = await pricedVilla("TRY Villa");
      const r = await created(villaId, d(6, 1), d(6, 4));
      expect(r.code).toMatch(/^REZ-\d{4}-\d{4}$/);
      expect(r.status).toBe("pending");
      expect(r.accommodationTryMinor).toBe(3 * 123_456);
      expect(r.prepaymentTryMinor + r.remainingTryMinor).toBe(r.totalTryMinor);
      expect(Number.isInteger(r.totalTryMinor)).toBe(true);
      expect(r.depositTryMinor).toBe(500_000);
      expect(r.payment).toEqual({ state: "unpaid", balanceMinor: r.totalTryMinor });
      expect(await blockCount(villaId)).toBe(1);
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

    it("kur yoksa yabancı para villası fiyatlanmaz (tahmini kur yok) → 409", async () => {
      const villaId = await pricedVilla("GBP Villa");
      await env.database.db
        .update(villas)
        .set({ pricingCurrency: "GBP" })
        .where(eq(villas.id, villaId));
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

    it("özel fiyat: gerekçe zorunlu, tutar adminden; denetimde not", async () => {
      const villaId = await pricedVilla("Özel Villa");
      const r = await created(villaId, d(8, 1), d(8, 3), {
        customPrice: { accommodation: "5000.10", note: "Sadık misafir" },
      });
      expect(r.accommodationTryMinor).toBe(500_010);
      expect(r.totalTryMinor).toBe(500_010);
      const bad = await create(rm, villaId, d(8, 10), d(8, 12), {
        customPrice: { accommodation: "100" },
      });
      expect(bad.status).toBe(400);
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
      await created(villaId, d(6, 10), d(6, 15));
      expect((await create(rm, villaId, d(6, 14), d(6, 17))).status).toBe(409);
      await created(villaId, d(6, 15), d(6, 18));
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
      const b = await created(villaId, d(6, 3), d(6, 7));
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
      expect(cal.blocks.find((b) => b.kind === "reservation")?.guestName).toBe("A*** Y***");
      expect(cal.conflicts).toHaveLength(1);
      // Sonradan gelen harici olay mevcut rezervasyonun onayını engellemez.
      await expectStatus(await pay(finance, r.id), 200);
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
      const r = await created(villaId, d(10, 7), d(10, 9));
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

    it("eşzamanlı 6 admin talebi aynı tarihlere: yalnız biri kaydedilir", async () => {
      const villaId = await pricedVilla("Yarış Villa");
      const results = await Promise.all(
        Array.from({ length: 6 }, () => create(rm, villaId, d(11, 1), d(11, 4))),
      );
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(5);
      expect(await blockCount(villaId)).toBe(1);
    });
  });

  describe("ödeme, onay, defter, depozito", () => {
    it("ödemesiz onay 409; RM ödeme onaylayamaz (403); Finans tek işlemde tahsilat + onay + link ödendi", async () => {
      const villaId = await pricedVilla("Ödeme Villa");
      const r = await created(villaId, d(6, 1), d(6, 4));
      expect(
        (await root.client.post(`/reservations/${r.id}/status`, { to: "confirmed" })).status,
      ).toBe(409);
      expect(
        (await rm.client.post(`/reservations/${r.id}/status`, { to: "confirmed" })).status,
      ).toBe(403);
      expect((await pay(rm, r.id)).status).toBe(403);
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
      const mails = await env.database.db
        .select()
        .from(mailOutbox)
        .where(
          and(eq(mailOutbox.entityId, r.id), eq(mailOutbox.template, "reservation.confirmed")),
        );
      expect(mails).toHaveLength(1);
      expect((await pay(finance, r.id)).status).toBe(409); // zaten onaylı
    });

    it("hata olursa hiçbir adım uygulanmaz (tek transaction)", async () => {
      const villaId = await pricedVilla("Atomik Villa");
      const r = await created(villaId, d(6, 1), d(6, 4));
      const res = await pay(finance, r.id, "0");
      expect(res.status).toBe(409);
      const after = await get(root, r.id);
      expect([after.status, after.paidTryMinor, after.ledger.length]).toEqual(["pending", 0, 0]);
    });

    it("defter: iade alınanı aşamaz; onaylıda alınan sıfıra düşemez; iptal (void) kaydı silmez", async () => {
      const villaId = await pricedVilla("Defter Villa");
      const r = await created(villaId, d(6, 1), d(6, 4));
      await expectStatus(await pay(finance, r.id, "1000.00"), 200);
      const entry = (base: object) => ({ receivedOn: d(1, 6), ...base });
      expect(
        (
          await finance.client.post(
            `/reservations/${r.id}/ledger`,
            entry({ kind: "refund", amount: "1000.01" }),
          )
        ).status,
      ).toBe(409);
      const ledger = (await get(finance, r.id)).ledger;
      const voidRes = await finance.client.post(
        `/reservations/${r.id}/ledger/${ledger[0]!.id}/void`,
        {
          reason: "Hatalı kayıt",
        },
      );
      expect(voidRes.status).toBe(409); // onaylı rezervasyonun tek tahsilatı
      await expectStatus(
        await finance.client.post(
          `/reservations/${r.id}/ledger`,
          entry({ kind: "payment", amount: "500.50" }),
        ),
        201,
      );
      const after = await json<Reservation>(
        await expectStatus(
          await finance.client.post(`/reservations/${r.id}/ledger/${ledger[0]!.id}/void`, {
            reason: "Mükerrer kayıt",
          }),
          200,
        ),
      );
      expect(after.paidTryMinor).toBe(50_050);
      expect(after.ledger).toHaveLength(2);
      expect(after.ledger[0]!.voidedAt).not.toBeNull();
      expect(
        (
          await finance.client.post(`/reservations/${r.id}/ledger/${ledger[0]!.id}/void`, {
            reason: "Tekrar",
          })
        ).status,
      ).toBe(409);
      expect(
        (
          await rm.client.post(
            `/reservations/${r.id}/ledger`,
            entry({ kind: "payment", amount: "1" }),
          )
        ).status,
      ).toBe(403);
      expect(await auditActions(env, "reservation.ledger.void")).toHaveLength(1);
    });

    it("depozito: alınan, iade, kesinti; iade + kesinti alınanı aşamaz", async () => {
      const villaId = await pricedVilla("Depozito Villa");
      const r = await created(villaId, d(6, 1), d(6, 4));
      const post = (kind: string, amount: string) =>
        finance.client.post(`/reservations/${r.id}/ledger`, { kind, amount, receivedOn: d(6, 1) });
      expect((await post("deposit_returned", "1")).status).toBe(409);
      await expectStatus(await post("deposit_received", "5000"), 201);
      await expectStatus(await post("deposit_withheld", "750.25"), 201);
      expect((await post("deposit_returned", "4249.76")).status).toBe(409);
      const res = await json<Reservation>(
        await expectStatus(await post("deposit_returned", "4249.75"), 201),
      );
      expect([res.depositReceivedTryMinor, res.depositReturnedTryMinor, res.paidTryMinor]).toEqual([
        500_000, 424_975, 0,
      ]);
    });

    it("onaylı rezervasyon iptali: takvim açılır, iptal maili kuyruğa girer, iade ayrıca deftere işlenir", async () => {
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
      await expectStatus(
        await finance.client.post(`/reservations/${r.id}/ledger`, {
          kind: "refund",
          amount: "1000",
          receivedOn: d(1, 10),
        }),
        201,
      );
      expect((await get(root, r.id)).paidTryMinor).toBe(0);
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
      const r = await created(villaId, d(6, 1), d(6, 4));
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
      expect(confirmed?.reason).toBe("Ödeme onaylandı");
      const [row] = await env.database.db
        .select()
        .from(reservations)
        .where(eq(reservations.id, r.id));
      expect(row?.confirmedAt).not.toBeNull();
    });
  });

  /* ─────────────── Public ─────────────── */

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
        { villaId, checkIn, checkOut, ...guest, termsAccepted: true, ...extra },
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
      await created(villaId, d(6, 1), d(6, 3));
      const avail = await json<{ busy: unknown[] }>(
        await expectStatus(
          await pub("GET", `/villas/${villaId}/availability?from=${d(5, 1)}&to=${d(7, 1)}`),
          200,
        ),
      );
      expect(avail.busy).toEqual([{ checkIn: d(6, 1), checkOut: d(6, 3) }]);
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

    it("eşzamanlı 5 public talep aynı tarihlere: tam olarak biri 201, diğerleri 409", async () => {
      const villaId = await pricedVilla("Public Yarış", { active: true });
      const results = await Promise.all(
        Array.from({ length: 5 }, (_, i) =>
          request(villaId, d(9, 10), d(9, 14), { phone: `+90532000000${i}` }, `192.0.2.${i + 1}`),
        ),
      );
      expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
      expect(await blockCount(villaId)).toBe(1);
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
});
