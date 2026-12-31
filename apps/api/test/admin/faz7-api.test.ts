import { exchangeRates, reservations, villas } from "@villa/db/schema";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { refreshTcmb } from "../../src/jobs/tcmb.ts";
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

const d = (m: number, day: number) =>
  `2027-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

describe.skipIf(!hasInfra)("Faz 7 API — kur kaynağı, ayarlar, ödeme, panel, finans", () => {
  let env: TestEnv;
  let root: LoggedIn;
  let rm: LoggedIn;
  let finance: LoggedIn;
  let viewer: LoggedIn;

  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
    rm = await inviteUser(env, root.client, "rm@example.com", ["reservation_manager"]);
    finance = await inviteUser(env, root.client, "finance@example.com", ["finance"]);
    viewer = await inviteUser(env, root.client, "viewer@example.com", ["viewer"]);
  });
  afterAll(() => env?.close());
  beforeEach(async () => {
    for (const u of [root, rm, finance, viewer]) await ensureSession(env, u);
  });

  describe("kur kaynağı: manuel / TCMB", () => {
    const xml = (eur: string) =>
      `<Tarih_Date Date="11/20/2026"><Currency CurrencyCode="USD"><Unit>1</Unit><ForexSelling>34.5</ForexSelling></Currency><Currency CurrencyCode="EUR"><Unit>1</Unit><ForexSelling>${eur}</ForexSelling></Currency><Currency CurrencyCode="GBP"><Unit>1</Unit><ForexSelling>43.2</ForexSelling></Currency></Tarih_Date>`;
    const rate = async (c: "EUR" | "USD") =>
      (await env.database.db.select().from(exchangeRates).where(eq(exchangeRates.currency, c)))[0];

    it("TCMB kuru yazar; manuel kur girilince TCMB işi etkin kuru değiştirmez, yalnız son TCMB kurunu saklar", async () => {
      let body = xml("37.00");
      env.routes["https://www.tcmb.gov.tr/kurlar/today.xml"] = () => ({ body });
      await refreshTcmb(env.services);
      expect(await rate("EUR")).toMatchObject({
        rate: "37.00000000",
        source: "tcmb",
        tcmbRate: "37.00000000",
      });
      await expectStatus(
        await root.client.put("/exchange-rates/eur", { rate: "40", note: "Sözleşme kuru" }),
        200,
      );
      expect(await rate("EUR")).toMatchObject({ rate: "40.00000000", source: "manual" });
      body = xml("38.50");
      const r = await refreshTcmb(env.services);
      expect(r.manualKept).toContain("EUR");
      expect(await rate("EUR")).toMatchObject({
        rate: "40.00000000",
        source: "manual",
        tcmbRate: "38.50000000",
      });
      expect(await rate("USD")).toMatchObject({ source: "tcmb" });
      // Manuel kur kaldırılınca etkin kur son TCMB kuruna döner
      const back = await json<{ rate: string; source: string; manual: boolean }>(
        await expectStatus(await root.client.delete("/exchange-rates/EUR/manual"), 200),
      );
      expect(back).toMatchObject({ rate: "38.50000000", source: "tcmb", manual: false });
      expect((await root.client.delete("/exchange-rates/EUR/manual")).status).toBe(409);
      body = xml("39.00");
      await refreshTcmb(env.services);
      expect((await rate("EUR"))?.rate).toBe("39.00000000");
      const actions = (await auditActions(env, "exchange_rate.")).map((a) => a.action).sort();
      expect(actions).toEqual(["exchange_rate.manual_removed", "exchange_rate.manual_set"]);
    });

    it("TCMB kuru hiç alınmamışsa manuel kur kaldırılamaz (fiyatlama kur kaybetmez); yetki", async () => {
      await expectStatus(await root.client.put("/exchange-rates/GBP", { rate: "45" }), 200);
      await env.database.db
        .update(exchangeRates)
        .set({ tcmbRate: null, tcmbFetchedAt: null })
        .where(eq(exchangeRates.currency, "GBP"));
      expect((await root.client.delete("/exchange-rates/GBP/manual")).status).toBe(409);
      expect((await finance.client.put("/exchange-rates/EUR", { rate: "41" })).status).toBe(403);
      expect((await finance.client.delete("/exchange-rates/EUR/manual")).status).toBe(403);
      expect((await root.client.put("/exchange-rates/JPY", { rate: "1" })).status).toBe(400);
    });
  });

  describe("site ayarları", () => {
    it("okuma/kaydetme; eşzamanlı kayıtta ikincisi 409; kapalı dil varsayılan olamaz; denetim", async () => {
      const s = await json<{ updatedAt: string; prepaymentPercent: number; maxStayNights: number }>(
        await expectStatus(await root.client.get("/settings"), 200),
      );
      expect(s.prepaymentPercent).toBe(20);
      const body = {
        expectedUpdatedAt: s.updatedAt,
        siteName: "Villa Kalkan",
        contactEmail: "info@example.com",
        defaultLocale: "tr",
        multilingualEnabled: true,
        prepaymentPercent: 25,
        maxStayNights: 60,
        orphanGapRuleEnabled: true,
        heroEnabled: true,
        watermarkEnabled: false,
        translations: [
          {
            locale: "tr",
            heroTitle: "Kalkan'da tatil",
            allVillasTitle: "Kalkan kiralık villalar",
            allVillasIntro: "Tüm villalarımız.",
            allVillasMetaTitle: "Kiralık villalar | Kalkan",
            allVillasMetaDescription: "Kalkan ve Kaş'taki tüm kiralık villalar.",
          },
        ],
      };
      const saved = await json<{
        prepaymentRateBp: number;
        updatedAt: string;
        translations: unknown[];
      }>(await expectStatus(await root.client.put("/settings", body), 200));
      expect(saved.prepaymentRateBp).toBe(2500);
      expect(saved.translations).toHaveLength(1);
      // "Kiralık villalar" sayfası metinleri kaydedilir ve public site ayarında döner.
      const site = await json<{ allVillas: Record<string, string | null> }>(
        await expectStatus(await env.app.request("/public/v1/site/tr"), 200),
      );
      expect(site.allVillas).toEqual({
        title: "Kalkan kiralık villalar",
        intro: "Tüm villalarımız.",
        metaTitle: "Kiralık villalar | Kalkan",
        metaDescription: "Kalkan ve Kaş'taki tüm kiralık villalar.",
      });
      // Aynı eski sürümle ikinci kayıt
      expect((await root.client.put("/settings", { ...body, siteName: "Başka" })).status).toBe(409);
      expect(
        (
          await root.client.put("/settings", {
            ...body,
            expectedUpdatedAt: saved.updatedAt,
            maxStayNights: 500,
          })
        ).status,
      ).toBe(400);
      expect(
        (await viewer.client.put("/settings", { ...body, expectedUpdatedAt: saved.updatedAt }))
          .status,
      ).toBe(403);
      await expectStatus(
        await root.client.patch("/settings/locales/de", { isEnabled: false }),
        200,
      );
      expect(
        (
          await root.client.put("/settings", {
            ...body,
            expectedUpdatedAt: saved.updatedAt,
            defaultLocale: "de",
          })
        ).status,
      ).toBe(400);
      // Varsayılan dil kapatılamaz (veritabanı)
      expect((await root.client.patch("/settings/locales/tr", { isEnabled: false })).status).toBe(
        409,
      );
      expect((await auditActions(env, "settings.")).length).toBeGreaterThanOrEqual(2);
    });
  });

  describe("ödeme yöntemleri ve hesaplar", () => {
    it("yöntem + çeviri; IBAN doğrulama; yetkiye göre maskeli IBAN; kullanılan yöntem silinemez", async () => {
      const m = await json<{ id: string }>(
        await expectStatus(
          await root.client.post("/payments/methods", {
            type: "bank_transfer",
            translations: [{ locale: "tr", name: "Havale / EFT" }],
          }),
          201,
        ),
      );
      expect(
        (
          await root.client.post("/payments/methods", {
            type: "cash",
            translations: [{ locale: "en", name: "Cash" }],
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await root.client.post("/payments/bank-accounts", {
            bankName: "Banka",
            accountHolder: "Şirket",
            iban: "TR000000000000000000000000",
          })
        ).status,
      ).toBe(400);
      await expectStatus(
        await root.client.post("/payments/bank-accounts", {
          paymentMethodId: m.id,
          bankName: "Banka",
          accountHolder: "Şirket",
          iban: "TR33 0006 1005 1978 6457 8413 26",
        }),
        201,
      );
      const full = await json<{ items: { iban: string }[] }>(
        await expectStatus(await root.client.get("/payments/bank-accounts"), 200),
      );
      expect(full.items[0]?.iban).toBe("TR330006100519786457841326");
      const masked = await json<{ items: { iban: string }[] }>(
        await expectStatus(await rm.client.get("/payments/bank-accounts"), 200),
      );
      expect(masked.items[0]?.iban).not.toContain("0006100519786457");
      expect(
        (
          await rm.client.post("/payments/methods", {
            type: "cash",
            translations: [{ locale: "tr", name: "Nakit" }],
          })
        ).status,
      ).toBe(403);
      // Rezervasyonda kullanılmış yöntem silinemez
      const region = await createRegion(root, "Kaş");
      const v = await createVilla(root, "Ödeme Villa", region);
      await env.database.db.update(villas).set({ maxGuests: 6 }).where(eq(villas.id, v.id));
      await expectStatus(
        await root.client.post(`/villas/${v.id}/prices`, {
          firstNight: d(1, 1),
          lastNight: d(12, 30),
          nightlyAmount: "1000",
          currency: "TRY",
        }),
        201,
      );
      await expectStatus(
        await rm.client.post("/reservations", {
          villaId: v.id,
          checkIn: d(6, 1),
          checkOut: d(6, 3),
          guestName: "Ali Veli",
          phone: "+905321112233",
          guests: 2,
          paymentMethodId: m.id,
        }),
        201,
      );
      expect((await root.client.delete(`/payments/methods/${m.id}`)).status).toBe(409);
      await expectStatus(
        await root.client.patch(`/payments/methods/${m.id}`, { isActive: false }),
        200,
      );
      expect(
        (
          await rm.client.post("/reservations", {
            villaId: v.id,
            checkIn: d(7, 1),
            checkOut: d(7, 3),
            guestName: "Ali Veli",
            phone: "+905321112233",
            guests: 2,
            paymentMethodId: m.id,
          })
        ).status,
      ).toBe(400);
    });
  });

  describe("panel özeti ve finans", () => {
    let villaId: string;
    beforeAll(async () => {
      const region = await createRegion(root, "Kalkan");
      const v = await createVilla(root, "Finans Villa", region);
      villaId = v.id;
      await env.database.db
        .update(villas)
        .set({ maxGuests: 6, commissionRateBp: 2000 })
        .where(eq(villas.id, v.id));
      await expectStatus(
        await root.client.post(`/villas/${v.id}/prices`, {
          firstNight: d(1, 1),
          lastNight: d(12, 30),
          nightlyAmount: "1000.50",
          currency: "TRY",
        }),
        201,
      );
    });

    it("finans (eski sistemle aynı): onaylı satış + komisyon, onaylı/bekleyen sayısı; aralık; iptal sayılmaz; kişisel veri yok", async () => {
      const mk = async (checkIn: string, checkOut: string, name = "Ali Veli") =>
        json<{ id: string; totalTryMinor: number; commissionTryMinor: number }>(
          await expectStatus(
            await rm.client.post("/reservations", {
              villaId,
              checkIn,
              checkOut,
              guestName: name,
              phone: "+905321112233",
              guests: 2,
            }),
            201,
          ),
        );
      const confirm = async (id: string, amount: string) => {
        await expectStatus(
          await finance.client.put(`/reservations/${id}/paid-amount`, {
            prepaymentPaid: amount,
            onArrivalPaid: "0",
          }),
          200,
        );
        await expectStatus(
          await finance.client.post(`/reservations/${id}/status`, { to: "confirmed" }),
          200,
        );
      };
      type Kpi = {
        range: string;
        totalSalesMinor: number;
        totalCommissionMinor: number;
        confirmedCount: number;
        pendingCount: number;
        pendingSalesMinor: number;
        previous: { confirmedCount: number } | null;
        timeline: { key: string; salesMinor: number }[];
        villas: { title: string | null; salesMinor: number }[];
      };
      // aynı ortamda önceki testlerin kayıtları da sayılır: farka bakılır
      const base = await json<Kpi>(
        await expectStatus(await finance.client.get("/reports/finance?range=all"), 200),
      );
      const a = await mk(d(6, 1), d(6, 4));
      const b = await mk(d(7, 1), d(7, 3));
      await mk(d(8, 1), d(8, 3)); // bekleyen: yalnız sayılır
      const cancelled = await mk(d(9, 1), d(9, 3));
      await confirm(a.id, "1000.01");
      await confirm(b.id, "200");
      await confirm(cancelled.id, "50");
      await expectStatus(
        await root.client.post(`/reservations/${cancelled.id}/status`, {
          to: "cancelled",
          reason: "Misafir vazgeçti",
        }),
        200,
      );
      const all = await json<Kpi>(
        await expectStatus(await finance.client.get("/reports/finance?range=all"), 200),
      );
      expect(all).toMatchObject({
        range: "all",
        totalSalesMinor: base.totalSalesMinor + a.totalTryMinor + b.totalTryMinor,
        totalCommissionMinor:
          base.totalCommissionMinor + a.commissionTryMinor + b.commissionTryMinor,
        confirmedCount: base.confirmedCount + 2,
        pendingCount: base.pendingCount + 1,
        previous: null, // tüm zamanların öncesi yok
      });
      // kırılımların toplamı göstergeyle aynı
      for (const list of [all.timeline, all.villas])
        expect(list.reduce((n, x) => n + x.salesMinor, 0)).toBe(all.totalSalesMinor);
      expect(all.villas[0]?.title).toBeTruthy();
      expect(all.pendingSalesMinor).toBeGreaterThan(base.pendingSalesMinor);
      // varsayılan aralık 30 gün; aralık oluşturulma tarihine göre: 10 gün önce oluşturulan kayıtlar 7 günlüğe girmez
      expect(
        (await json<Kpi>(await expectStatus(await finance.client.get("/reports/finance"), 200)))
          .range,
      ).toBe("30d");
      const week0 = await json<Kpi>(
        await expectStatus(await finance.client.get("/reports/finance?range=7d"), 200),
      );
      await env.database.db
        .update(reservations)
        .set({ createdAt: new Date(env.clock.ms - 10 * 86_400_000) })
        .where(inArray(reservations.id, [a.id, b.id]));
      const week = await json<Kpi>(
        await expectStatus(await finance.client.get("/reports/finance?range=7d"), 200),
      );
      expect(week.totalSalesMinor).toBe(week0.totalSalesMinor - a.totalTryMinor - b.totalTryMinor);
      expect(week.confirmedCount).toBe(week0.confirmedCount - 2);
      // 10 gün önceki iki kayıt bir önceki 7 güne düşer
      expect(week.previous?.confirmedCount).toBe((week0.previous?.confirmedCount ?? 0) + 2);
      expect(JSON.stringify(all)).not.toContain("Ali Veli");
      expect((await rm.client.get("/reports/finance")).status).toBe(403);
      expect((await finance.client.get("/reports/finance?range=2y")).status).toBe(400);
      expect((await finance.client.get("/reports/finance.csv")).status).toBe(404);
    });

    it("panel özeti: bölümler izne göre (yetkisiz bölüm null); kişisel veri maskeleme", async () => {
      const all = await json<Record<string, unknown>>(
        await expectStatus(await root.client.get("/reports/dashboard"), 200),
      );
      for (const k of ["reservations", "finance", "system", "compliance", "inquiries", "villas"])
        expect(all[k], k).not.toBeNull();
      const v = await json<{
        reservations: { recent: { guestName: string }[] } | null;
        finance: unknown;
        system: unknown;
      }>(await expectStatus(await viewer.client.get("/reports/dashboard"), 200));
      expect(v.finance).toBeNull();
      expect(v.system).toBeNull();
      expect(v.reservations?.recent[0]?.guestName).toMatch(/\*\*\*/);
      const f = await json<{ reservations: unknown; finance: unknown }>(
        await expectStatus(await finance.client.get("/reports/dashboard"), 200),
      );
      expect(f.finance).not.toBeNull();
    });
  });
});
