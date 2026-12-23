import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  activity,
  daySummary,
  greeting,
  nightlyVillas,
  occupancy,
  timeAgo,
  towers,
  upcomingMovements,
} from "../src/features/dashboard/data.ts";
import type { Dashboard, StayRow } from "../src/features/dashboard/types.ts";
import { ALL, apiError, me, mockApi, renderAt } from "./harness.tsx";

/* T4 — Panel: yalnız mevcut API verisi, izne göre bölümler, boş durumlar. */

afterEach(() => cleanup());

const TODAY = "2026-11-21";
const VILLA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const dash = (over: Partial<Dashboard> = {}): Dashboard => ({
  today: TODAY,
  reservations: {
    pending: 3,
    arrivalsToday: 2,
    departuresToday: 1,
    arrivalsNext7Days: 5,
    recent: [
      {
        id: "11111111-1111-4111-8111-111111111111",
        code: "REZ-1001",
        status: "confirmed",
        guestName: "Ayşe Yılmaz",
        checkIn: "2026-11-21",
        checkOut: "2026-11-25",
        totalMinor: 4_500_000,
        source: "public",
      },
    ],
  },
  finance: {
    range: "30d",
    totalSalesMinor: 12_000_000,
    totalCommissionMinor: 1_800_000,
    confirmedCount: 4,
    pendingCount: 3,
  },
  system: {
    mailFailedPermanently: 0,
    mailQueued: 2,
    jobsFailing: 1,
    lastJobRunAt: "2026-11-21T08:00:00Z",
  },
  compliance: { licensesNeedingReview: 0 },
  inquiries: { pendingOffers: 2, unreadMessages: 5 },
  villas: { published: 4, draft: 1 },
  ...over,
});

const stay = (o: Partial<StayRow>): StayRow => ({
  id: "22222222-2222-4222-8222-222222222222",
  code: "REZ-2001",
  villaId: VILLA,
  status: "confirmed",
  checkIn: TODAY,
  checkOut: "2026-11-26",
  nights: 5,
  guestName: "M*** K***",
  guests: 4,
  ...o,
});
const stays = [
  stay({}),
  stay({
    id: "33333333-3333-4333-8333-333333333333",
    code: "REZ-2002",
    checkIn: "2026-11-15",
    checkOut: "2026-11-23",
    nights: 8,
  }),
];
const audit = [
  {
    id: "44444444-4444-4444-8444-444444444444",
    createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    actorEmail: "yonetici@example.test",
    action: "reservation.status.confirmed",
    entityType: "reservation",
    entityId: "x",
    entityTitle: "REZ-2001",
  },
];

const full = () => ({
  "GET /me": { body: me([...ALL, "reservations.create"]) },
  "GET /reports/dashboard": { body: dash() },
  "GET /reservations": { body: { items: stays, total: 7 } },
  "GET /audit-events": { body: audit },
  "GET /villas/options": {
    body: { items: [{ id: VILLA, realTitle: "Villa Mavi", title: "Mavi" }] },
  },
});

describe("panel — tüm izinler", () => {
  it("karşılama, günün özeti, KPI'lar ve bölümler gerçek yanıtlarla dolar", async () => {
    const calls = mockApi(full());
    renderAt("/");
    expect(await screen.findByRole("heading", { name: "Panel" })).toBeTruthy();
    expect(screen.getByText("Cumartesi, 21 Kasım 2026")).toBeTruthy();
    expect(
      screen.getByText(/Bugün 2 giriş ve 1 çıkış var; 3 rezervasyon talebi onay bekliyor/),
    ).toBeTruthy();
    // Önceki paneldeki göstergeler korunur
    for (const t of [
      "Bugün giriş",
      "Bugün çıkış",
      "7 gün içinde giriş",
      "Onay bekleyen",
      "Onaylı satış",
      "Onaylı komisyon",
      "Onaylı rezervasyon",
      "Bekleyen rezervasyon",
      "Yeni teklif talebi",
      "Okunmamış mesaj",
      "Yayındaki villa",
      "1 taslak villa",
      "Kalıcı hatalı e-posta",
      "Hata veren görev",
      "KTB incelemesi gereken",
    ])
      expect((await screen.findAllByText(t)).length, t).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /Yeni rezervasyon/ }).getAttribute("href")).toBe(
      "/rezervasyonlar/yeni",
    );

    // Finans: panel özetindeki son 30 gün göstergeleri (ayrı rapor isteği yok; eski gelir grafiği kaldırıldı)
    expect(screen.getAllByText("Finans").length).toBeGreaterThan(0);
    expect(screen.getAllByText("₺120.000").length).toBeGreaterThan(0);
    expect(screen.getByText("₺18.000")).toBeTruthy();
    expect(screen.queryByRole("img", { name: /Aylık gelir grafiği/ })).toBeNull();
    expect(calls.some((c) => c.path.startsWith("/reports/finance"))).toBe(false);

    // Yaklaşan girişler: onaylı, bugün–30 gün; villa adı seçeneklerden
    const stayCall = calls.find((c) => c.path.startsWith("/reservations?status=confirmed&from"));
    expect(stayCall?.path).toBe(
      "/reservations?status=confirmed&from=2026-11-21&to=2026-12-21&limit=200",
    );
    const tabs = await screen.findByRole("tablist", { name: "Hareket türü" });
    expect(within(tabs).getByRole("tab", { name: /Girişler 1/ })).toBeTruthy();
    expect(within(tabs).getByRole("tab", { name: /Çıkışlar 2/ })).toBeTruthy();
    expect((await screen.findAllByText(/^Villa Mavi, 5 gece/)).length).toBeGreaterThan(0);

    // 30 gece: aynı villanın çakışan iki kaydı bir villa sayılır; gece, o gecenin rezervasyonlarına gider
    const night = screen.getByRole("link", { name: "Bu gece: 1 villa dolu" });
    expect(night.getAttribute("href")).toMatch(/from=2026-11-21&to=2026-11-22/);
    expect(screen.getByRole("link", { name: /^Perşembe, 26 Kasım: dolu villa yok/ })).toBeTruthy();
    expect(screen.getByText("Bu gece 1 villa dolu")).toBeTruthy();

    // Durum dağılımı: her durum için yalnız toplam istenir
    for (const s of ["confirmed", "pending", "cancelled", "rejected"])
      expect(
        calls.some((c) => c.path === `/reservations?status=${s}&limit=1`),
        s,
      ).toBe(true);

    // Etkinlik akışı ve sistem durumu
    expect(await screen.findByText("Rezervasyon onaylandı")).toBeTruthy();
    expect(calls.some((c) => c.path === "/audit-events?limit=8")).toBe(true);
    expect(screen.getByText("Dikkat gerektiren kayıt var")).toBeTruthy();

    // Son rezervasyonlar (villa sıralaması kaldırıldı)
    expect(screen.getByRole("link", { name: /Ayşe Yılmaz.*REZ-1001/ })).toBeTruthy();
    expect(screen.queryByText("En çok gelir getiren villalar")).toBeNull();
  });
});

describe("panel — izinler", () => {
  it("yalnız rezervasyon izni: finans/denetim istenmez, ilgili kartlar görünmez", async () => {
    const calls = mockApi({
      "GET /me": { body: me(["dashboard.view", "reservations.view"]) },
      "GET /reports/dashboard": {
        body: dash({
          finance: null,
          system: null,
          compliance: null,
          inquiries: null,
          villas: null,
        }),
      },
      "GET /reservations": { body: { items: [], total: 0 } },
      "GET /villas/options": { body: { items: [] } },
    });
    renderAt("/");
    expect(await screen.findByText("Onay bekleyen")).toBeTruthy();
    await screen.findByText("Yaklaşan giriş ve çıkışlar");
    expect(screen.queryByText("Onaylı komisyon")).toBeNull();
    expect(screen.queryByText("Son etkinlikler")).toBeNull();
    expect(screen.queryByText("Sistem durumu")).toBeNull();
    expect(screen.queryByText("Yeni teklif talebi")).toBeNull();
    expect(screen.queryByRole("link", { name: /Yeni rezervasyon/ })).toBeNull();
    await waitFor(() =>
      expect(calls.filter((c) => c.path.startsWith("/reservations")).length).toBe(5),
    );
    expect(calls.some((c) => c.path.startsWith("/reports/finance"))).toBe(false);
    expect(calls.some((c) => c.path.startsWith("/audit-events"))).toBe(false);
  });

  it("dashboard.view yoksa 'yetkiniz yok' ve hiçbir panel verisi istenmez", async () => {
    const calls = mockApi({ "GET /me": { body: me(["reservations.view"]) } });
    renderAt("/");
    expect(await screen.findByText("Bu bölüm için yetkiniz yok")).toBeTruthy();
    expect(calls.some((c) => c.path.startsWith("/reports"))).toBe(false);
  });
});

describe("panel — boş ve hata durumları", () => {
  it("veri yoksa sahte değer yerine boş durumlar gösterilir", async () => {
    mockApi({
      ...full(),
      "GET /reports/dashboard": {
        body: dash({
          reservations: {
            pending: 0,
            arrivalsToday: 0,
            departuresToday: 0,
            arrivalsNext7Days: 0,
            recent: [],
          },
          system: { mailFailedPermanently: 0, mailQueued: 0, jobsFailing: 0, lastJobRunAt: null },
        }),
      },
      "GET /reservations": { body: { items: [], total: 0 } },
      "GET /audit-events": { body: [] },
    });
    renderAt("/");
    expect(await screen.findByText("Önümüzdeki 14 günde giriş yok")).toBeTruthy();
    expect(await screen.findByText("Henüz etkinlik yok")).toBeTruthy();
    expect(screen.getByText("Henüz rezervasyon yok")).toBeTruthy();
    expect(screen.getByText("Bu gece dolu villa yok")).toBeTruthy();
    expect(screen.getByText("Bu 30 gecede onaylı konaklama yok")).toBeTruthy();
    expect(screen.getByText("Sistem sorunsuz çalışıyor")).toBeTruthy();
    expect(screen.queryByText("En çok gelir getiren villalar")).toBeNull();
  });

  it("panel özeti yüklenemezse hata ve tekrar dene", async () => {
    mockApi({
      "GET /me": { body: me() },
      "GET /reports/dashboard": apiError(500, "Sunucu hatası"),
    });
    renderAt("/");
    expect(await screen.findByText("Veriler yüklenemedi")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tekrar dene" })).toBeTruthy();
  });
});

describe("panel hesapları", () => {
  it("yaklaşan hareketler yalnız onaylı ve pencere içinde, tarih sıralı", () => {
    const m = upcomingMovements(
      [
        stay({ id: "a", code: "A", checkIn: "2026-11-30", checkOut: "2026-12-10" }),
        stay({ id: "b", code: "B", checkIn: "2026-11-22", checkOut: "2026-11-24" }),
        stay({
          id: "c",
          code: "C",
          status: "pending",
          checkIn: "2026-11-22",
          checkOut: "2026-11-24",
        }),
        stay({ id: "d", code: "D", checkIn: "2026-12-05", checkOut: "2026-12-09" }),
      ],
      TODAY,
      14,
    );
    expect(m.arrivals.map((x) => x.stay.code)).toEqual(["B", "A"]);
    expect(m.departures.map((x) => x.stay.code)).toEqual(["B"]);
  });

  it("gece başına dolu villa ve kuleler; çok villada bir pencere birden çok villadır", () => {
    const n = nightlyVillas(
      [...stays, stay({ id: "x", villaId: "b", checkIn: "2026-11-22", checkOut: "2026-11-23" })],
      TODAY,
      6,
    );
    expect(n).toEqual([1, 2, 1, 1, 1, 0]);
    expect(nightlyVillas([stay({ status: "pending" })], TODAY, 2)).toEqual([0, 0]);
    expect(towers(n)).toEqual({ perWindow: 1, floors: 4, lit: [1, 2, 1, 1, 1, 0] });
    expect(towers([30, 1, 0])).toEqual({ perWindow: 4, floors: 8, lit: [8, 1, 0] });
  });

  it("doluluk: pencereyle kesişen geceler, yayındaki villa × 30, en fazla %100", () => {
    const o = occupancy(stays, TODAY, 4);
    // 21→26 = 5 gece; 15→23 içinde bugünden sonrası 2 gece
    expect(o.nights).toBe(7);
    expect(o.rate).toBeCloseTo(7 / 120);
    expect(occupancy(stays, TODAY, null).rate).toBeNull();
    expect(
      occupancy([stay({ checkIn: "2026-11-01", checkOut: "2027-02-01" })], TODAY, 1).rate,
    ).toBe(1);
  });

  it("denetim kaydı okunur etikete çevrilir; bilinmeyen kod olduğu gibi kalır", () => {
    const e = (action: string) => ({ ...audit[0]!, action });
    expect(activity(e("reservation.status.confirmed"))).toEqual({
      label: "Rezervasyon onaylandı",
      tone: "ok",
    });
    expect(activity(e("auth.login.failed"))).toEqual({
      label: "Başarısız giriş denemesi",
      tone: "danger",
    });
    expect(activity(e("villa.image.added")).label).toBe("Villa görselleri güncellendi");
    expect(activity(e("yeni.bir.islem")).label).toBe("yeni.bir.islem");
  });

  it("özet cümlesi, selamlama ve göreli zaman", () => {
    expect(daySummary(dash({ reservations: null, inquiries: null, system: null }))).toBe(
      "Panel hazır. Yetkiniz olan bölümler aşağıda listelenir.",
    );
    expect(greeting(new Date("2026-11-21T06:00:00Z"))).toBe("Günaydın"); // 09:00 İstanbul
    expect(greeting(new Date("2026-11-21T12:00:00Z"))).toBe("İyi günler");
    expect(greeting(new Date("2026-11-21T18:00:00Z"))).toBe("İyi akşamlar");
    const now = new Date("2026-11-21T12:00:00Z");
    expect(timeAgo("2026-11-21T11:58:00Z", now)).toBe("2 dk önce");
    expect(timeAgo("2026-11-20T11:00:00Z", now)).toBe("dün");
  });
});
