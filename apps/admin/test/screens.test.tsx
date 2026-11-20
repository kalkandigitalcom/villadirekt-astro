import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ALL, apiError, me, mockApi, never, renderAt } from "./harness.tsx";

/**
 * Ekran durumları: yüklenme, boş veri, hata, yetkisiz (arayüz + API 403), eşzamanlı kayıt (409).
 * Gerçek router ve sayfalar; yalnız ağ katmanı sahte.
 */

const totals = {
  reservations: 0,
  nights: 0,
  grossMinor: 0,
  commissionMinor: 0,
  ownerShareMinor: 0,
  collectedMinor: 0,
  outstandingMinor: 0,
  overpaidMinor: 0,
  cancelledRetainedMinor: 0,
  depositHeldMinor: 0,
};
const villas = { "GET /villas/options": { body: { items: [] } } };

describe("oturum", () => {
  it("oturum yoksa giriş sayfasına dönüş adresiyle yönlendirir", async () => {
    mockApi({ "GET /me": apiError(401, "Oturum yok", "UNAUTHENTICATED") });
    const router = renderAt("/finans");
    expect(await screen.findByLabelText(/^Şifre/)).toBeTruthy();
    expect(router.state.location.pathname).toBe("/giris");
    expect(router.state.location.search).toMatchObject({ redirect: "/finans" });
  });

  it("oturum sorgusu 500 verirse hata ve tekrar dene gösterir", async () => {
    mockApi({ "GET /me": apiError(500, "Sunucu hatası") });
    renderAt("/");
    expect(await screen.findByText("Veriler yüklenemedi")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tekrar dene" })).toBeTruthy();
  });
});

describe("menü ve sayfa yetkileri", () => {
  it("izni olmayan modüller menüde görünmez", async () => {
    mockApi({
      "GET /me": { body: me(["reservations.view"]) },
      "GET /reservations": { body: { items: [], total: 0 } },
      ...villas,
    });
    renderAt("/rezervasyonlar");
    const nav = await screen.findByRole("navigation", { name: /ana menü/i });
    expect(within(nav).getByText("Rezervasyonlar")).toBeTruthy();
    expect(within(nav).queryByText("Finans ve komisyon")).toBeNull();
    expect(within(nav).queryByText("Kullanıcılar")).toBeNull();
    expect(within(nav).queryByText("Ayarlar")).toBeNull();
  });

  it("izinsiz sayfa adresine gidilirse 'yetkiniz yok' gösterir ve veri istemez", async () => {
    const calls = mockApi({ "GET /me": { body: me(["reservations.view"]) } });
    renderAt("/finans");
    expect(await screen.findByText("Bu bölüm için yetkiniz yok")).toBeTruthy();
    expect(calls.some((c) => c.path.startsWith("/reports"))).toBe(false);
  });

  it("arayüz izin verse bile API 403 dönerse yetkisiz durumu gösterir", async () => {
    mockApi({
      "GET /me": { body: me() },
      "GET /reports/finance": apiError(403, "Yetki yok", "FORBIDDEN"),
      ...villas,
    });
    renderAt("/finans");
    expect(await screen.findByText("Bu bölüm için yetkiniz yok")).toBeTruthy();
  });
});

describe("finans", () => {
  it("yüklenirken yükleniyor durumu gösterir", async () => {
    mockApi({ "GET /me": { body: me() }, "GET /reports/finance": never, ...villas });
    renderAt("/finans");
    expect(await screen.findByRole("heading", { name: "Finans ve komisyon" })).toBeTruthy();
    expect(screen.getAllByText("Yükleniyor…").length).toBeGreaterThan(0);
  });

  it("kayıt yoksa boş durum gösterir", async () => {
    mockApi({
      "GET /me": { body: me() },
      "GET /reports/finance": {
        body: {
          from: "2026-01-01",
          to: "2026-12-31",
          totals,
          byMonth: [],
          byVilla: [],
          reservations: [],
        },
      },
      ...villas,
    });
    renderAt("/finans?from=2026-01-01&to=2026-12-31");
    expect(await screen.findByText("Bu aralıkta finansal kayıt yok")).toBeTruthy();
  });

  it("yalnız iptalde kalan tutar olan aralık boş sayılmaz (onaylı sayısı 0 olsa da)", async () => {
    const row = {
      id: "r1",
      code: "REZ-1",
      villaTitle: "V",
      status: "cancelled",
      checkIn: "2026-07-01",
      checkOut: "2026-07-03",
      nights: 2,
      totalMinor: 500_000,
      paidMinor: 100_000,
      commissionMinor: null,
      commissionRateBp: null,
    };
    mockApi({
      "GET /me": { body: me() },
      "GET /reports/finance": {
        body: {
          from: "a",
          to: "b",
          totals: { ...totals, cancelledRetainedMinor: 100_000 },
          byMonth: [],
          byVilla: [],
          reservations: [row],
        },
      },
      ...villas,
    });
    renderAt("/finans");
    expect(await screen.findByText("İptalde kalan")).toBeTruthy();
    expect(screen.queryByText("Bu aralıkta finansal kayıt yok")).toBeNull();
  });

  it("sunucu hatasında mesaj ve tekrar dene gösterir; tekrar denemede veriyi yükler", async () => {
    let fail = true;
    mockApi({
      "GET /me": { body: me() },
      "GET /reports/finance": async () =>
        fail
          ? apiError(500, "Rapor alınamadı")
          : {
              body: {
                from: "2026-01-01",
                to: "2026-12-31",
                totals: {
                  ...totals,
                  reservations: 1,
                  grossMinor: 1_000_000,
                  commissionMinor: 150_000,
                },
                byMonth: [],
                byVilla: [],
                reservations: [
                  {
                    id: "r",
                    code: "REZ-9",
                    villaTitle: "V",
                    status: "confirmed",
                    checkIn: "2026-07-01",
                    checkOut: "2026-07-03",
                    nights: 2,
                    totalMinor: 1_000_000,
                    paidMinor: 0,
                    commissionMinor: 150_000,
                    commissionRateBp: 1500,
                  },
                ],
              },
            },
      ...villas,
    });
    renderAt("/finans");
    expect(await screen.findByText("Rapor alınamadı")).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Tekrar dene" }));
    expect((await screen.findAllByText(/10\.000,00/)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/1\.500,00/).length).toBeGreaterThan(0);
  });

  it("filtre uygulanınca tarih aralığını API'ye gönderir", async () => {
    const calls = mockApi({
      "GET /me": { body: me() },
      "GET /reports/finance": {
        body: { from: "x", to: "y", totals, byMonth: [], byVilla: [], reservations: [] },
      },
      ...villas,
    });
    renderAt("/finans?from=2026-01-01&to=2026-12-31");
    await screen.findByText("Bu aralıkta finansal kayıt yok");
    fireEvent.change(screen.getByLabelText("Başlangıç"), { target: { value: "2026-06-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Uygula" }));
    await waitFor(() => expect(calls.some((c) => c.path.includes("from=2026-06-01"))).toBe(true));
  });
});

const settings = {
  updatedAt: "2026-11-20T10:00:00.000Z",
  siteName: "Villa",
  contactEmail: null,
  contactPhone: null,
  contactAddress: null,
  mailFromAddress: null,
  mailFromName: null,
  defaultLocale: "tr",
  multilingualEnabled: true,
  prepaymentPercent: 30,
  maxStayNights: 60,
  orphanGapRuleEnabled: false,
  heroEnabled: true,
  heroPrimaryCtaHref: null,
  heroSecondaryCtaHref: null,
  watermarkEnabled: false,
  watermarkOpacity: null,
  watermarkPosition: null,
  watermarkSizePercent: null,
  translations: [],
};
const locales = {
  "GET /settings/locales": {
    body: {
      defaultLocale: "tr",
      items: [
        { code: "tr", isEnabled: true, sortOrder: 0 },
        { code: "en", isEnabled: false, sortOrder: 1 },
      ],
    },
  },
};

describe("ayarlar", () => {
  it("eşzamanlı kayıtta (409) uyarı ve 'güncel ayarları yükle' gösterir; okunan sürümü gönderir", async () => {
    const calls = mockApi({
      "GET /me": { body: me() },
      "GET /settings": { body: settings },
      ...locales,
      "PUT /settings": apiError(409, "Ayarlar başka biri tarafından değiştirildi.", "CONFLICT"),
    });
    renderAt("/ayarlar");
    fireEvent.change(await screen.findByLabelText("Site adı"), { target: { value: "Yeni ad" } });
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    expect(await screen.findByRole("button", { name: "Güncel ayarları yükle" })).toBeTruthy();
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.body).toMatchObject({
      expectedUpdatedAt: settings.updatedAt,
      siteName: "Yeni ad",
      prepaymentPercent: 30,
    });
  });

  it("settings.update yoksa alanlar salt okunur ve kaydet butonu yok", async () => {
    mockApi({
      "GET /me": { body: me(["settings.view"]) },
      "GET /settings": { body: settings },
      ...locales,
    });
    renderAt("/ayarlar");
    expect(((await screen.findByLabelText("Site adı")) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Kaydet" })).toBeNull();
  });

  it("alan doğrulama hatasını ilgili alanın altında gösterir", async () => {
    mockApi({
      "GET /me": { body: me() },
      "GET /settings": { body: settings },
      ...locales,
      "PUT /settings": apiError(400, "Geçersiz", "VALIDATION_FAILED", [
        { path: "maxStayNights", message: "En fazla 365" },
      ]),
    });
    renderAt("/ayarlar");
    fireEvent.click(await screen.findByRole("button", { name: "Kaydet" }));
    expect(await screen.findByText("En fazla 365")).toBeTruthy();
  });

  it("manuel kur rozetini gösterir; 'TCMB'ye dön' manuel kaydı siler", async () => {
    const calls = mockApi({
      "GET /me": { body: me() },
      "GET /exchange-rates": {
        body: {
          current: [
            {
              currency: "EUR",
              rate: "40.0000",
              source: "manual",
              fetchedAt: "2026-11-20T09:00:00Z",
              tcmbRate: "38.5000",
              tcmbFetchedAt: "2026-11-20T08:00:00Z",
              manual: true,
            },
          ],
          history: [],
        },
      },
      "DELETE /exchange-rates/EUR/manual": { status: 200, body: {} },
    });
    renderAt("/ayarlar?tab=kurlar");
    expect(await screen.findByText("Manuel")).toBeTruthy();
    expect(screen.getAllByText(/Tanımsız/).length).toBe(2); // USD, GBP
    fireEvent.click(screen.getByRole("button", { name: "TCMB'ye dön" }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.method === "DELETE" && c.path === "/exchange-rates/EUR/manual"),
      ).toBe(true),
    );
  });
});

describe("sistem görevleri ve e-posta kuyruğu", () => {
  const jobs = {
    items: [
      {
        name: "tcmb",
        description: "TCMB kurları",
        schedule: "0 13 * * 1-5",
        lastRun: {
          status: "failed",
          started_at: "2026-11-20T13:00:00Z",
          finished_at: null,
          error: "TIMEOUT",
          summary: null,
        },
      },
      { name: "ktb", description: "KTB", schedule: "0 3 * * *", lastRun: null },
    ],
  };
  const mail = {
    counts: { pending: 2, failed: 1 },
    failed: [
      {
        id: "m1",
        template: "reservation.received",
        toEmail: "a***@x.com",
        attempts: 8,
        lastError: "550",
        nextAttemptAt: "2026-11-20T13:00:00Z",
        createdAt: "2026-11-20T12:00:00Z",
        permanent: true,
      },
    ],
  };

  it("son çalışma durumunu, hatayı ve hiç çalışmamış görevi gösterir; elle başlatır", async () => {
    const calls = mockApi({
      "GET /me": { body: me() },
      "GET /system/jobs": { body: jobs },
      "GET /system/mail": { body: mail },
      "POST /system/jobs/*/run": { status: 202, body: { started: true } },
    });
    renderAt("/sistem");
    expect(await screen.findByText("Başarısız")).toBeTruthy();
    expect(screen.getByText("TIMEOUT")).toBeTruthy();
    expect(screen.getByText("Hiç çalışmadı")).toBeTruthy();
    expect(screen.getByText("Hatalı: 1")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Şimdi çalıştır" })[0]!);
    await waitFor(() =>
      expect(calls.some((c) => c.method === "POST" && c.path === "/system/jobs/tcmb/run")).toBe(
        true,
      ),
    );
  });

  it("integrations.update yoksa çalıştır/yeniden dene butonları görünmez", async () => {
    mockApi({
      "GET /me": { body: me(["system.view"]) },
      "GET /system/jobs": { body: jobs },
      "GET /system/mail": { body: mail },
    });
    renderAt("/sistem");
    await screen.findByText("Hiç çalışmadı");
    expect(screen.queryByRole("button", { name: "Şimdi çalıştır" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Yeniden dene" })).toBeNull();
  });

  it("yeniden deneme API tarafından reddedilirse (409) mesajı gösterir", async () => {
    mockApi({
      "GET /me": { body: me() },
      "GET /system/jobs": { body: jobs },
      "GET /system/mail": { body: mail },
      "POST /system/mail/*/retry": apiError(409, "Bu mailin bağlantısı güvenlik için silindi"),
    });
    renderAt("/sistem");
    fireEvent.click(await screen.findByRole("button", { name: "Yeniden dene" }));
    expect(await screen.findByText(/bağlantısı güvenlik için silindi/)).toBeTruthy();
  });
});

describe("talepler ve mesajlar", () => {
  const msg = {
    id: "11111111-1111-4111-8111-111111111111",
    fullName: "A*** B***",
    email: null,
    phone: null,
    message: "Merhaba",
    sourcePage: "/iletisim",
    isRead: false,
    archivedAt: null,
    createdAt: "2026-11-20T10:00:00Z",
  };

  it("okunmamış mesaj açılınca bir kez okundu işaretlenir", async () => {
    const calls = mockApi({
      "GET /me": { body: me() },
      "GET /inquiries/messages/*": { body: msg },
      "PATCH /inquiries/messages/*": { body: { ...msg, isRead: true } },
      "GET /inquiries/messages": { body: { items: [], total: 0 } },
      "GET /reports/dashboard": never,
    });
    renderAt(`/mesajlar/${msg.id}`);
    expect(await screen.findByText("Merhaba")).toBeTruthy();
    await waitFor(() => expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(1));
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ isRead: true });
  });

  it("silinmiş talebin bağlantısı açılınca 'bulunamadı' gösterir", async () => {
    mockApi({
      "GET /me": { body: me() },
      "GET /inquiries/offers/*": apiError(404, "Teklif talebi bulunamadı.", "NOT_FOUND"),
    });
    renderAt("/teklif-talepleri/22222222-2222-4222-8222-222222222222");
    expect(await screen.findByText("Kayıt bulunamadı")).toBeTruthy();
  });

  it("boş liste boş durum gösterir", async () => {
    mockApi({
      "GET /me": { body: me() },
      "GET /inquiries/offers": { body: { items: [], total: 0 } },
    });
    renderAt("/teklif-talepleri");
    expect(await screen.findByText("Teklif talebi yok")).toBeTruthy();
  });
});

describe("rezervasyonlar", () => {
  it("liste boşsa boş durum gösterir, oluşturma izni yoksa 'yeni' butonu yok", async () => {
    mockApi({
      "GET /me": { body: me(ALL.filter((p) => p !== "reservations.create")) },
      "GET /reservations": { body: { items: [], total: 0 } },
      ...villas,
    });
    renderAt("/rezervasyonlar");
    expect(await screen.findByText(/rezervasyon (bulunamadı|yok)/i)).toBeTruthy();
    expect(screen.queryByRole("link", { name: /yeni rezervasyon/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /yeni rezervasyon/i })).toBeNull();
  });
});
