import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ALL, apiError, me, mockApi, never, renderAt } from "./harness.tsx";

/** Faz 8 içerik ekranları: liste durumları, yetkiye göre arayüz, iyimser kilit, alan hatası eşleme, tek seferlik bağlantı. */
const locales = {
  "GET /settings/locales": {
    body: {
      defaultLocale: "tr",
      items: [
        { code: "tr", isEnabled: true, sortOrder: 0 },
        { code: "en", isEnabled: true, sortOrder: 1 },
      ],
    },
  },
};
const page = {
  id: "11111111-1111-4111-8111-111111111111",
  isActive: false,
  noindex: false,
  coverAssetId: null,
  cover: null,
  updatedAt: "2026-11-20T10:00:00.000Z",
  translations: [
    {
      locale: "tr",
      title: "Hakkımızda",
      slug: "hakkimizda",
      excerpt: null,
      body: "<p>Biz</p>",
      seoTitle: null,
      seoDescription: null,
    },
    {
      locale: "en",
      title: "About",
      slug: "about",
      excerpt: null,
      body: null,
      seoTitle: null,
      seoDescription: null,
    },
  ],
};

describe("sayfalar", () => {
  it("liste gerçek toplamla sayfalanır", async () => {
    const items = Array.from({ length: 25 }, (_, i) => ({
      id: `id-${i}`,
      title: `Sayfa ${i}`,
      slug: `sayfa-${i}`,
      isActive: i % 2 === 0,
      noindex: false,
      updatedAt: page.updatedAt,
      locales: ["tr"],
    }));
    mockApi({ "GET /me": { body: me() }, "GET /pages": { body: { items, total: 30 } } });
    renderAt("/icerik/sayfalar");
    expect(await screen.findByText("Sayfa 0")).toBeTruthy();
    expect(screen.getByText(/1 \/ 2|Sayfa 1 \/ 2/)).toBeTruthy();
  });

  it("boş liste boş durum gösterir; Görüntüleyici 'yeni' butonunu görmez", async () => {
    mockApi({
      "GET /me": { body: me(["content.view"]) },
      "GET /pages": { body: { items: [], total: 0 } },
    });
    renderAt("/icerik/sayfalar");
    expect(await screen.findByText("Sayfa bulunamadı")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Yeni sayfa" })).toBeNull();
  });

  it("yayın yetkisi yoksa 'Yayında' kutusu kapalı ve açıklama görünür; silme butonu yok", async () => {
    mockApi({
      "GET /me": { body: me(["content.view", "content.update", "content.create", "media.create"]) },
      "GET /pages/*": { body: page },
      ...locales,
    });
    renderAt(`/icerik/sayfalar/${page.id}`);
    const box = (await screen.findByLabelText("Yayında")) as HTMLInputElement;
    expect(box.disabled).toBe(true);
    expect(screen.getByText(/Yayına alma\/kaldırma yetkiniz yok/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Sil" })).toBeNull();
  });

  it("eşzamanlı düzenlemede 409 uyarısı; okunan sürümü gönderir", async () => {
    const calls = mockApi({
      "GET /me": { body: me() },
      "GET /pages/*": { body: page },
      ...locales,
      "PUT /pages/*": apiError(
        409,
        "Bu kayıt siz düzenlerken başka biri tarafından değiştirildi. Güncel hâli yükleyip tekrar deneyin.",
        "CONFLICT",
      ),
    });
    renderAt(`/icerik/sayfalar/${page.id}`);
    fireEvent.change(await screen.findByLabelText(/^Başlık/), {
      target: { value: "Hakkımızda 2" },
    });
    const saveBtn = screen.getByRole("button", { name: "Kaydet" }) as HTMLButtonElement;
    await waitFor(() => expect(saveBtn.disabled).toBe(false));
    fireEvent.click(saveBtn);
    expect(await screen.findByRole("button", { name: "Güncel hâli yükle" })).toBeTruthy();
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.body).toMatchObject({
      expectedUpdatedAt: page.updatedAt,
      translations: [
        { locale: "tr", title: "Hakkımızda 2" },
        { locale: "en", title: "About" },
      ],
    });
  });

  it("dil ayarları yüklenmeden kaydetme kapalı (açık dillerin çevirisi silinmesin)", async () => {
    mockApi({
      "GET /me": { body: me() },
      "GET /pages/*": { body: page },
      "GET /settings/locales": never,
    });
    renderAt(`/icerik/sayfalar/${page.id}`);
    const saveBtn = (await screen.findByRole("button", { name: "Kaydet" })) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);
  });

  it("slug hatası gönderilen dil sırasına göre doğru dil sekmesinde gösterilir", async () => {
    mockApi({
      "GET /me": { body: me() },
      "GET /pages/*": { body: page },
      ...locales,
      "PUT /pages/*": apiError(
        400,
        "Bu adres site bölümlerinden birine ayrılmış.",
        "VALIDATION_FAILED",
        [{ path: "translations.1.slug", message: '"blog" kullanılamaz (site bölümü adı)' }],
      ),
    });
    renderAt(`/icerik/sayfalar/${page.id}`);
    const saveBtn = (await screen.findByRole("button", { name: "Kaydet" })) as HTMLButtonElement;
    await waitFor(() => expect(saveBtn.disabled).toBe(false));
    fireEvent.click(saveBtn);
    const enTab = await screen.findByRole("tab", { name: /EN.*hata var/ });
    expect(screen.queryByText(/kullanılamaz/, { selector: ".field-msg" })).toBeNull(); // TR sekmesinde değil
    fireEvent.click(enTab);
    expect(await screen.findByText(/"blog" kullanılamaz/, { selector: ".field-msg" })).toBeTruthy();
  });
});

describe("menü", () => {
  const tree = {
    items: [
      {
        id: "m1",
        parentId: null,
        sourceType: "page",
        sourceId: "p1",
        sourceTitle: "Hakkımızda",
        href: null,
        isActive: true,
        translations: [{ locale: "tr", name: "Hakkımızda" }],
        children: [],
      },
      {
        id: "m2",
        parentId: null,
        sourceType: "blog",
        sourceId: null,
        sourceTitle: null,
        href: null,
        isActive: false,
        translations: [
          { locale: "tr", name: "Blog" },
          { locale: "en", name: "Blog" },
        ],
        children: [],
      },
    ],
  };
  it("sıralama düğmeleri tam listeyi gönderir; yalnız görme izni olan değiştirme düğmesi görmez", async () => {
    const calls = mockApi({
      "GET /me": { body: me() },
      "GET /menu": { body: tree },
      "PUT /menu/order": { body: tree },
    });
    renderAt("/icerik/menu");
    const down = await screen.findAllByRole("button", { name: "Aşağı taşı" });
    fireEvent.click(down[0]!);
    await waitFor(() =>
      expect(calls.find((c) => c.path === "/menu/order")?.body).toEqual({
        parentId: null,
        ids: ["m2", "m1"],
      }),
    );
    expect(screen.getByText("Pasif")).toBeTruthy();
    expect(screen.getByText("TR yalnız")).toBeTruthy();
  });

  it("Görüntüleyici: düzenleme/silme/ekleme yok", async () => {
    mockApi({ "GET /me": { body: me(["content.view"]) }, "GET /menu": { body: tree } });
    renderAt("/icerik/menu");
    await screen.findByText("Pasif");
    expect(screen.queryByRole("button", { name: /Öğe ekle|Düzenle|Sil|Aşağı taşı/ })).toBeNull();
  });
});

describe("paylaşım listeleri ve villa listesi", () => {
  it("paylaşım: tarihle aranır, seçim sırası korunur, bağlantı tarih ve süreyle oluşur; sonra seçim boşalır", async () => {
    const villa = (id: string, title: string, o: Record<string, unknown> = {}) => ({
      id,
      realTitle: title,
      title,
      regionName: "Kalkan",
      maxGuests: 6,
      bedrooms: 3,
      bathrooms: 2,
      isActive: true,
      coverUrl: null,
      nightlyMinor: 500_000,
      stay: null,
      ...o,
    });
    const calls = mockApi({
      "GET /me": { body: me() },
      "GET /shared-lists": { body: { items: [] } },
      "GET /shared-lists/search": {
        body: {
          items: [villa("v1", "Deniz Villa"), villa("v2", "Taslak Villa", { isActive: false })],
          ids: ["v1", "v2", "v3"],
          total: 3,
          page: 1,
          perPage: 24,
          flexible: [],
          dateError: null,
        },
      },
      "GET /regions": { body: [] },
      "GET /villa-types": { body: [] },
      "GET /features": { body: [] },
      "GET /settings/locales": {
        body: {
          defaultLocale: "de",
          items: [
            { code: "de", isEnabled: true, sortOrder: 0 },
            { code: "tr", isEnabled: true, sortOrder: 1 },
          ],
        },
      },
      "POST /shared-lists": {
        status: 201,
        body: {
          id: "l1",
          token: "t",
          path: "/tr/villa-listesi/t",
          url: "https://site.example/tr/villa-listesi/t",
          expiresAt: null,
          unnamed: 1,
        },
      },
    });
    renderAt("/paylasim-listeleri");
    fireEvent.click(await screen.findByRole("button", { name: "Taslak Villa" }));
    expect(screen.getByText("Yayında değil")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Deniz Villa" }));
    expect(screen.getByText("2 villa seçildi")).toBeTruthy();
    const type = (label: string, v: string) => {
      const input = screen.getByLabelText(label);
      fireEvent.change(input, { target: { value: v } });
      fireEvent.blur(input);
    };
    type("Giriş", "10.07.2030");
    type("Çıkış", "17.07.2030");
    await waitFor(() =>
      expect(calls.some((c) => c.path.includes("checkIn=2030-07-10&checkOut=2030-07-17"))).toBe(
        true,
      ),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Tümünü seç" }));
    expect(screen.getByText("3 villa seçildi")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Listeyi paylaş" }));
    const dialog = await screen.findByRole("dialog", { name: "3 villayı paylaş" });
    expect(within(dialog).getByText(/7 gece/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "3 gün" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Türkçe" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Bağlantı oluştur" }));
    const link = (await screen.findByLabelText("Paylaşım bağlantısı")) as HTMLInputElement;
    expect(link.value).toBe("https://site.example/tr/villa-listesi/t");
    expect(screen.getByText(/1 villanın bu dilde adı girilmemiş/)).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      title: null,
      note: null,
      villaIds: ["v2", "v1", "v3"],
      expiresIn: "3d",
      checkIn: "2030-07-10",
      checkOut: "2030-07-17",
      guests: null,
      locale: "tr",
    });
    fireEvent.click(screen.getByRole("button", { name: "Bitti" }));
    await waitFor(() => expect(screen.queryByText("3 villa seçildi")).toBeNull());
  });

  it("villa listesi gerçek toplamı gösterir ve sayfalar", async () => {
    const items = Array.from({ length: 50 }, (_, i) => ({
      id: `v${i}`,
      realTitle: `Villa ${i}`,
      title: null,
      isActive: true,
      deletedAt: null,
      updatedAt: "2026-11-20T10:00:00Z",
      regionName: null,
      maxGuests: 4,
      imageCount: 0,
      coverUrl: null,
    }));
    const calls = mockApi({
      "GET /me": { body: me(ALL) },
      "GET /villas": { body: { items, total: 120 } },
      "GET /regions": { body: [] },
    });
    renderAt("/villalar");
    expect(await screen.findByText("120 villa")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Sonraki|›|İleri/ }));
    await waitFor(() =>
      expect(calls.some((c) => c.path.startsWith("/villas?") && c.path.includes("offset=50"))).toBe(
        true,
      ),
    );
  });
});
