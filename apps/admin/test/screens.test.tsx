import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ALL, apiError, me, mockApi, never, renderAt } from "./harness.tsx";

/**
 * Ekran durumları: yüklenme, boş veri, hata, yetkisiz (arayüz + API 403), eşzamanlı kayıt (409).
 * Gerçek router ve sayfalar; yalnız ağ katmanı sahte.
 */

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
  const kpis = {
    range: "30d",
    totalSalesMinor: 1_000_000,
    totalCommissionMinor: 150_000,
    confirmedCount: 1,
    pendingCount: 2,
  };
  it("yüklenirken yükleniyor durumu gösterir", async () => {
    mockApi({ "GET /me": { body: me() }, "GET /reports/finance": never });
    renderAt("/finans");
    expect(await screen.findByRole("heading", { name: "Finans ve komisyon" })).toBeTruthy();
    expect(screen.getAllByText("Yükleniyor…").length).toBeGreaterThan(0);
  });

  it("4 gösterge (onaylı satış, komisyon, onaylı ve bekleyen adet); varsayılan aralık 30 gün", async () => {
    const calls = mockApi({ "GET /me": { body: me() }, "GET /reports/finance": { body: kpis } });
    renderAt("/finans");
    for (const t of [
      "Onaylı satış",
      "Onaylı komisyon",
      "Onaylı rezervasyon",
      "Bekleyen rezervasyon",
    ])
      expect(await screen.findByText(t)).toBeTruthy();
    expect(screen.getByText("Son 30 gün")).toBeTruthy();
    expect(screen.getByRole("button", { name: "30 gün" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(calls.find((c) => c.path.startsWith("/reports/finance"))?.path).toBe(
      "/reports/finance?range=30d",
    );
    // Eski karmaşık göstergeler yok
    for (const t of ["Mülk sahibi payı", "Tahsil edilen", "İptalde kalan", "Fazla ödeme"])
      expect(screen.queryByText(new RegExp(t))).toBeNull();
    expect(screen.queryByRole("button", { name: "CSV indir" })).toBeNull();
  });

  it("sunucu hatasında mesaj ve tekrar dene gösterir; tekrar denemede veriyi yükler", async () => {
    let fail = true;
    mockApi({
      "GET /me": { body: me() },
      "GET /reports/finance": async () =>
        fail ? apiError(500, "Rapor alınamadı") : { body: kpis },
    });
    renderAt("/finans");
    expect(await screen.findByText("Rapor alınamadı")).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Tekrar dene" }));
    expect((await screen.findAllByText(/10\.000,00/)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/1\.500,00/).length).toBeGreaterThan(0);
  });

  it("aralık düğmeleri (7 gün / 30 gün / 1 yıl / Tümü) API'ye gönderilir", async () => {
    const calls = mockApi({ "GET /me": { body: me() }, "GET /reports/finance": { body: kpis } });
    renderAt("/finans");
    await screen.findByText("Onaylı satış");
    for (const [label, range] of [
      ["7 gün", "7d"],
      ["1 yıl", "1y"],
      ["Tümü", "all"],
    ] as const) {
      fireEvent.click(screen.getByRole("button", { name: label }));
      await waitFor(() =>
        expect(calls.some((c) => c.path === `/reports/finance?range=${range}`)).toBe(true),
      );
    }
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
  privacyPageId: null,
  termsPageId: null,
};
const pagesList = {
  "GET /pages": {
    body: {
      items: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          title: "KVKK Aydınlatma Metni",
          isActive: true,
        },
        {
          id: "22222222-2222-4222-8222-222222222222",
          title: "Kiralama Koşulları",
          isActive: false,
        },
      ],
      total: 2,
    },
  },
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
      ...pagesList,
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

  it("alan hatasında hangi alanın hangi dilde sorunlu olduğunu yazar ve o alanı işaretler", async () => {
    mockApi({
      "GET /me": { body: me() },
      "GET /settings": {
        body: {
          ...settings,
          translations: [
            { locale: "tr", defaultMetaDescription: "kısa" },
            { locale: "de", defaultMetaDescription: "x".repeat(200) },
          ],
        },
      },
      "GET /settings/locales": {
        body: {
          defaultLocale: "tr",
          items: [
            { code: "tr", isEnabled: true, sortOrder: 0 },
            { code: "de", isEnabled: true, sortOrder: 1 },
          ],
        },
      },
      ...pagesList,
      "PUT /settings": apiError(400, "Geçersiz istek.", "VALIDATION_FAILED", [
        {
          path: "translations.1.defaultMetaDescription",
          message: "En fazla 170 karakter olabilir (şu an 200)",
        },
      ]),
    });
    renderAt("/ayarlar");
    await screen.findByLabelText("Site adı");
    await screen.findByDisplayValue("x".repeat(200));
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    expect(
      await screen.findByText(
        /Kaydedilemedi\. Şu alanları düzeltin:\s+• Varsayılan SEO açıklaması \(DE\): En fazla 170 karakter olabilir \(şu an 200\)/,
      ),
    ).toBeTruthy();
    const field = screen.getByDisplayValue("x".repeat(200));
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByDisplayValue("kısa").getAttribute("aria-invalid")).not.toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(field));
  });

  it("yasal metin sayfaları seçilir ve kaydedilir; taslak sayfa işaretli", async () => {
    const calls = mockApi({
      "GET /me": { body: me() },
      "GET /settings": { body: settings },
      ...locales,
      ...pagesList,
      "PUT /settings": { body: settings },
    });
    renderAt("/ayarlar");
    const privacy = (await screen.findByLabelText(
      "KVKK aydınlatma metni sayfası",
    )) as HTMLSelectElement;
    await waitFor(() => expect(privacy.disabled).toBe(false));
    expect(
      screen.getAllByRole("option", { name: /Kiralama Koşulları \(taslak — yayında değil\)/ })
        .length,
    ).toBe(2); // KVKK ve kiralama koşulları seçicileri
    fireEvent.change(privacy, { target: { value: "11111111-1111-4111-8111-111111111111" } });
    fireEvent.change(screen.getByLabelText("Kiralama koşulları sayfası"), {
      target: { value: "22222222-2222-4222-8222-222222222222" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PUT")?.body).toMatchObject({
        privacyPageId: "11111111-1111-4111-8111-111111111111",
        termsPageId: "22222222-2222-4222-8222-222222222222",
      }),
    );
  });

  it("Analiz ve reklam: yapıştırılan kod parçasından yalnız kod kalır, çift sayım uyarılır, kaydedilir", async () => {
    const calls = mockApi({
      "GET /me": { body: me() },
      "GET /settings": { body: settings },
      ...locales,
      ...pagesList,
      "PUT /settings/tracking": { body: settings },
    });
    renderAt("/ayarlar?tab=analiz");
    const gtm = (await screen.findByLabelText("GTM kapsayıcı kimliği")) as HTMLInputElement;
    expect(screen.getByText(/izleme kodu ve çerez bandı yoktur/)).toBeTruthy();
    const pixel = screen.getByLabelText(/^Meta Pixel/) as HTMLInputElement;
    fireEvent.change(pixel, { target: { value: "fbq('init', '123456789012345');" } });
    expect(pixel.value).toBe("123456789012345");
    expect(screen.queryByText(/iki kez sayılır/)).toBeNull();
    fireEvent.change(gtm, { target: { value: "gtm-ab12cd3" } });
    expect(gtm.value).toBe("GTM-AB12CD3");
    expect(screen.getByText(/iki kez sayılır/)).toBeTruthy();
    const cookie = screen.getByLabelText("Çerez politikası sayfası") as HTMLSelectElement;
    await waitFor(() => expect(cookie.disabled).toBe(false));
    fireEvent.change(cookie, { target: { value: "11111111-1111-4111-8111-111111111111" } });
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PUT")?.body).toMatchObject({
        gtmContainerId: "GTM-AB12CD3",
        cookiePageId: "11111111-1111-4111-8111-111111111111",
        tracking: { metaPixelId: "123456789012345", ga4Id: null },
      }),
    );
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
    expect(screen.getByText(/Sayfa seçimi için içerik görüntüleme izni gerekir/)).toBeTruthy();
  });

  it("alan doğrulama hatasını ilgili alanın altında gösterir", async () => {
    mockApi({
      "GET /me": { body: me() },
      "GET /settings": { body: settings },
      ...locales,
      ...pagesList,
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
    expect(await screen.findByText("Hata verdi")).toBeTruthy();
    expect(screen.getByText(/zamanında yanıt vermedi/)).toBeTruthy();
    expect(screen.getByText("TIMEOUT")).toBeTruthy();
    expect(screen.getByText("Hiç çalışmadı")).toBeTruthy();
    expect(screen.getByText("İlgi bekleyenler: 2 otomatik iş, 1 e-posta.")).toBeTruthy();
    const box = within(screen.getByRole("list", { name: "Gönderilemeyen e-postalar" }));
    expect(box.getByText("Rezervasyon talebi alındı")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "TCMB kurları: şimdi çalıştır" }));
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
    expect(screen.queryByRole("button", { name: /şimdi çalıştır/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Yeniden dene" })).toBeNull();
  });

  it("zamanında çalışmayan iş gecikmiş görünür; gönderim kapalıysa bekleyenler söylenir", async () => {
    const at = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    const job = (name: string, h: number, summary: unknown) => ({
      name,
      description: name,
      schedule: "",
      lastRun: { status: "succeeded", started_at: at(h), finished_at: at(h), error: null, summary },
    });
    mockApi({
      "GET /me": { body: me() },
      "GET /system/jobs": {
        body: {
          items: [
            job("ical-sync", 1, { sources: 3, succeeded: 2, failed: [{}] }),
            job("cleanup", 72, {}),
          ],
        },
      },
      "GET /system/mail": { body: { paused: true, counts: { pending: 4 }, failed: [] } },
    });
    renderAt("/sistem");
    expect(await screen.findByText("Gecikti")).toBeTruthy();
    expect(screen.getByText("2 takvim alındı, 1 takvim alınamadı.")).toBeTruthy();
    expect(screen.getByText(/4 e-posta sırada bekliyor/)).toBeTruthy();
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

  it("Faz 8.5: talep ve mesaj detayında form dili ve KVKK onayı; eski kayıtta 'kayıt yok'", async () => {
    const offer = {
      id: "33333333-3333-4333-8333-333333333333",
      fullName: "Deniz Yıldız",
      phone: "+905321112233",
      email: "deniz@example.com",
      startDate: null,
      endDate: null,
      adults: 2,
      children: 0,
      travelGroup: null,
      budgetMin: 5000,
      budgetMax: null,
      budgetCurrency: "TRY",
      regionTokens: ["Kalkan"],
      villaTypeTokens: [],
      featureTokens: [],
      note: null,
      locale: "en",
      privacyAcknowledgedAt: "2026-11-21T14:00:00Z",
      status: "pending",
      createdAt: "2026-11-21T14:00:00Z",
    };
    mockApi({
      "GET /me": { body: me() },
      "GET /inquiries/offers/*": { body: offer },
    });
    renderAt(`/teklif-talepleri/${offer.id}`);
    expect(await screen.findByText("İngilizce")).toBeTruthy();
    expect(screen.getByText(/^Onaylandı \(/)).toBeTruthy();
    cleanup();
    mockApi({
      "GET /me": { body: me() },
      "GET /inquiries/messages/*": { body: { ...msg, isRead: true } },
    });
    renderAt(`/mesajlar/${msg.id}`);
    expect(await screen.findByText("Kayıt yok (eski form)")).toBeTruthy();
  });

  it("Faz 8.5: talep kartı yabancı dili söyler; mesaj listesinde Dil sütunu (eski kayıtta —)", async () => {
    const offerRow = (id: string, fullName: string, locale: string | null) => ({
      id,
      fullName,
      phone: "+90 532 *** ** 33",
      email: null,
      startDate: null,
      endDate: null,
      adults: 2,
      children: 0,
      travelGroup: null,
      budgetMin: null,
      budgetMax: null,
      budgetCurrency: "TRY",
      regionTokens: [],
      villaTypeTokens: [],
      featureTokens: [],
      note: null,
      locale,
      privacyAcknowledgedAt: locale ? "2026-11-21T14:00:00Z" : null,
      status: "pending",
      createdAt: "2026-11-21T14:00:00Z",
    });
    const langCells = () => {
      const table = screen.getByRole("table");
      const headers = within(table).getAllByRole("columnheader");
      const idx = headers.findIndex((h) => h.textContent === "Dil");
      expect(idx, "Dil sütunu").toBeGreaterThan(-1);
      expect(headers[idx]!.className).toContain("hide-mobile");
      return within(table)
        .getAllByRole("row")
        .slice(1)
        .map((r) => within(r).getAllByRole("cell")[idx]!.textContent);
    };
    mockApi({
      "GET /me": { body: me() },
      "GET /inquiries/offers": {
        body: {
          items: [
            offerRow("44444444-4444-4444-8444-444444444441", "Yeni Türkçe", "tr"),
            offerRow("44444444-4444-4444-8444-444444444442", "New English", "en"),
            offerRow("44444444-4444-4444-8444-444444444443", "Eski Talep", null),
          ],
          total: 3,
        },
      },
    });
    renderAt("/teklif-talepleri");
    expect(await screen.findByText("New English")).toBeTruthy();
    expect(screen.getByText(/İngilizce yazdı/)).toBeTruthy();
    expect(screen.queryByText(/Türkçe yazdı/)).toBeNull();
    // Maskeli telefon bağlantı olmaz.
    expect(screen.queryByRole("link", { name: "Ara" })).toBeNull();
    cleanup();
    mockApi({
      "GET /me": { body: me() },
      "GET /inquiries/messages": {
        body: {
          items: [
            { ...msg, id: "55555555-5555-4555-8555-555555555551", fullName: "Eski Mesaj" },
            {
              ...msg,
              id: "55555555-5555-4555-8555-555555555552",
              fullName: "New Message",
              locale: "en",
              privacyAcknowledgedAt: "2026-11-21T14:00:00Z",
            },
          ],
          total: 2,
        },
      },
    });
    renderAt("/mesajlar");
    expect(await screen.findByText("New Message")).toBeTruthy();
    expect(langCells()).toEqual(["—", "EN"]);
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
