import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ALL, apiError, me, mockApi, renderAt } from "./harness.tsx";
import { villaSaveBody } from "../src/features/villas/general-form.tsx";
import { litSpans } from "../src/features/villas/villa-list.tsx";
import { floorsOf } from "../src/features/villas/villa-scene.tsx";
import type { VillaDetail } from "../src/features/villas/types.ts";

/* T6 — Villa ve portföy ekranları: yeni düzen, korunan akışlar ve izinler (yalnız taklit API). */

afterEach(() => cleanup());

const P6 = [
  ...ALL,
  "villas.create",
  "villas.publish",
  "villas.delete",
  "media.delete",
  "prices.view",
  "prices.create",
  "prices.update",
  "prices.delete",
  "regions.view",
  "catalog.view",
  "owners.view",
];
const villaRow = (i: number, o = {}) => ({
  id: `v${i}`,
  realTitle: `Villa ${i}`,
  title: `Site Villa ${i}`,
  isActive: true,
  deletedAt: null,
  updatedAt: "2026-11-20T10:00:00Z",
  regionName: "Kalkan",
  maxGuests: 6,
  imageCount: 3,
  coverUrl: null,
  ...o,
});

describe("villa listesi", () => {
  it("durum sekmeleri sayılarla; kart görünümü detaya bağlanır; tablo görünümü korunur", async () => {
    const calls = mockApi({
      "GET /me": { body: me(P6) },
      "GET /villas": { body: { items: [villaRow(1), villaRow(2, { isActive: false })], total: 2 } },
      "GET /regions": { body: [] },
    });
    renderAt("/villalar");
    const tabs = await screen.findByRole("tablist", { name: "Durum" });
    for (const t of ["Tümü", "Yayında", "Taslak", "Silinmiş"])
      expect(within(tabs).getByRole("tab", { name: new RegExp(`^${t}`) })).toBeTruthy();
    expect(await screen.findByText("2 villa")).toBeTruthy();
    const card = screen.getByRole("link", { name: /Villa 1/ });
    expect(card.getAttribute("href")).toBe("/villalar/v1");
    expect(within(card).getByText("Sitede: Site Villa 1")).toBeTruthy();
    expect(within(card).getByText("6 kişi")).toBeTruthy();
    await waitFor(() =>
      expect(
        calls.filter((c) => c.path.startsWith("/villas?") && c.path.includes("limit=1")),
      ).toHaveLength(4),
    );
    fireEvent.click(screen.getByRole("button", { name: "Tablo" }));
    expect(screen.getByRole("table")).toBeTruthy();
    expect(screen.getByRole("cell", { name: /Villa 2/ })).toBeTruthy();
    fireEvent.click(within(tabs).getByRole("tab", { name: /^Taslak/ }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.path.includes("status=draft") && c.path.includes("limit=50")),
      ).toBe(true),
    );
  });
});

describe("villa sırası", () => {
  it("karttaki numaradan yer değişir; o sıradaki villa görünür; bildirimden geri alınır", async () => {
    const calls = mockApi({
      "GET /me": { body: me(P6) },
      "GET /villas": {
        body: {
          items: [villaRow(1, { position: 800 })],
          total: 1,
          from: "2026-12-28",
          positions: 811,
        },
      },
      "GET /regions": { body: [] },
      "POST /villas/v1/position": { body: { from: 800, to: 2 } },
    });
    renderAt("/villalar");
    fireEvent.click(await screen.findByRole("button", { name: /800\. sırada, değiştir/ }));
    const dialog = await screen.findByRole("dialog", { name: "Sırayı değiştir" });
    const box = within(dialog).getByLabelText("Kaçıncı sıraya geçsin?");
    fireEvent.change(box, { target: { value: "900" } });
    expect(within(dialog).getByText("1 ile 811 arasında bir sayı yazın.")).toBeTruthy();
    fireEvent.change(box, { target: { value: "2" } });
    fireEvent.click(await within(dialog).findByRole("button", { name: /Yer değiştir/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Geri al" }));
    await waitFor(() =>
      expect(calls.filter((c) => c.method === "POST").map((c) => c.body)).toEqual([
        { position: 2, mode: "swap" },
        { position: 800, mode: "swap" },
      ]),
    );
    expect(calls.some((c) => c.path.includes("offset=1") && c.path.includes("limit=1"))).toBe(true);
  });
});

describe("villa satırı", () => {
  it("dolu geceler, fiyat, fotoğraf ve kısayollar; eksikler açıkça yazar; fotoğrafsız villa çizimle gösterilir", async () => {
    mockApi({
      "GET /me": { body: me(P6) },
      "GET /villas": {
        body: {
          from: "2026-12-24",
          items: [
            villaRow(1, {
              nights: `${"0".repeat(3)}11${"0".repeat(55)}`,
              price: { nightlyMinor: 390000, currency: "TRY" },
              photos: ["https://cdn.test/a.webp", "https://cdn.test/b.webp"],
              bedrooms: 3,
            }),
            villaRow(2, { nights: "0".repeat(60), price: null, imageCount: 0, bedrooms: 4 }),
          ],
          total: 2,
        },
      },
      "GET /regions": { body: [] },
    });
    renderAt("/villalar");
    const first = (await screen.findByRole("link", { name: /Villa 1/ })).closest("article")!;
    expect(within(first).getByText("2 dolu")).toBeTruthy();
    expect(within(first).getByText("21 Şub")).toBeTruthy();
    expect(first.querySelector(".vl-price")?.textContent).toBe("₺3.900 gecelik");
    expect(first.querySelectorAll(".vl-media img")).toHaveLength(1); // ötekiler fare gelince iner
    const second = screen.getByRole("link", { name: /Villa 2/ }).closest("article")!;
    expect(within(second).getByText("Hepsi boş")).toBeTruthy();
    expect(within(second).getByText("Fiyat girilmemiş")).toBeTruthy();
    expect(second.querySelectorAll(".villa-scene > g:last-child .vs-win")).toHaveLength(4);
    expect(within(second).getByRole("link", { name: "Görsel ekle" }).getAttribute("href")).toBe(
      "/villalar/v2?tab=gorseller",
    );
  });

  it("doluluk aralıkları ve pencere dağılımı", () => {
    expect(litSpans("0110001")).toEqual([
      [1, 2],
      [6, 1],
    ]);
    expect(litSpans("000")).toEqual([]);
    for (const n of [1, 3, 6, 9, 12]) expect(floorsOf(n).reduce((a, b) => a + b, 0)).toBe(n);
  });
});

const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const detail = (o = {}) => ({
  id: ID,
  realTitle: "Villa Defne İç",
  regionId: null,
  ownerId: null,
  owner: null,
  isActive: false,
  deletedAt: null,
  revision: 3,
  maxGuests: 6,
  bedrooms: 3,
  bathrooms: 2,
  bedroomLayout: [],
  bathroomLayout: [],
  cleaningFeeMinor: null,
  cleaningCurrency: "TRY",
  cleaningWaivedFromNights: null,
  depositMinor: null,
  depositCurrency: "TRY",
  poolHeatingFeeMinor: null,
  poolHeatingCurrency: "TRY",
  poolHeatingMonths: null,
  minimumStayNights: null,
  checkInTime: null,
  checkOutTime: null,
  prepaymentRateBp: null,
  commissionRateBp: 1500,
  latitude: null,
  longitude: null,
  tourismDocumentNumber: null,
  noindex: false,
  sortOrder: 0,
  hasPrivateLink: false,
  publishedAt: null,
  translations: [
    {
      locale: "tr",
      title: "Villa Defne",
      slug: "villa-defne",
      description: null,
      badge: null,
      seoTitle: null,
      seoDescription: null,
    },
  ],
  typeIds: [],
  featureIds: [],
  ruleIds: [],
  inclusionIds: [],
  pools: [],
  distances: [],
  videos: [],
  images: [],
  readiness: { blocking: [{ code: "NO_IMAGES" }], warnings: [] },
  ...o,
});
const base = (o = {}) => ({
  "GET /me": { body: me(P6) },
  [`GET /villas/${ID}`]: { body: detail(o) },
  "GET /regions": { body: [] },
  "GET /owners": { body: [] },
  "GET /settings/locales": {
    body: { defaultLocale: "tr", items: [{ code: "tr", isEnabled: true, sortOrder: 0 }] },
  },
  "GET /villa-types": { body: [] },
  "GET /features": { body: [] },
  "GET /house-rules": { body: [] },
  "GET /price-inclusions": { body: [] },
  "GET /distance-places": {
    body: [
      { id: "p1", sortOrder: 0, usage: 1, translations: [{ locale: "tr", name: "Plaj" }] },
      { id: "p2", sortOrder: 1, usage: 0, translations: [{ locale: "tr", name: "Market" }] },
    ],
  },
});

describe("villa detayı", () => {
  it("başlıkta ad, durum, özet bilgiler ve yayın hazırlığı; bölüm gezintisi ve kaydet", async () => {
    mockApi(base());
    renderAt(`/villalar/${ID}`);
    expect(await screen.findByRole("heading", { level: 1, name: "Villa Defne İç" })).toBeTruthy();
    expect(screen.getByText(/Sitede: Villa Defne/)).toBeTruthy();
    expect(screen.getByText("6 kişi")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Yayın için 1 eksik/ })).toBeTruthy();
    const nav = screen.getByRole("navigation", { name: "Form adımları" });
    expect(
      within(nav)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual([
      "1. Temel bilgiler",
      "2. SEO & Bağlantı",
      "3. Odalar & Havuz",
      "4. Kurallar",
      "5. Rezervasyon",
      "6. Mesafeler",
      "7. Diğer bilgiler",
    ]);
    expect(
      within(nav)
        .getByRole("button", { name: /Temel bilgiler/ })
        .getAttribute("aria-current"),
    ).toBe("step");
    expect(screen.getByRole("button", { name: "Kaydet" })).toBeTruthy();
  });

  it("kaydedilmemiş değişiklik: adım değişimi serbest, sekme değişimi sorar", async () => {
    mockApi(base());
    renderAt(`/villalar/${ID}`);
    expect(await screen.findByText("Tüm değişiklikler kayıtlı")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Villanın gerçek ismi"), { target: { value: "Yeni" } });
    expect(screen.getByText("Kaydedilmemiş değişiklik var")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "İleri" }));
    expect(await screen.findByRole("heading", { name: "SEO & Bağlantı" })).toBeTruthy();
    expect(screen.queryByText("Kaydedilmemiş değişiklikler var")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /^Yayın/ }));
    expect(await screen.findByText("Kaydedilmemiş değişiklikler var")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Kaydetmeden geç" }));
    expect(await screen.findByText("Yayına almak için 1 eksik var")).toBeTruthy();
  });

  it("açıklama yazma: yazılar seçilen dillerin kutularına konur, Kaydet'e basmadan gönderilmez", async () => {
    const text = (locale: string, body: string) => ({
      locale,
      title: "Villa Defne",
      sections: [{ heading: "Havuz", text: body }],
      html: `<h3>Havuz</h3><p>${body}</p>`,
      seoTitle: `${locale} başlık`,
      seoDescription: `${locale} özet`,
    });
    const calls = mockApi({
      ...base(),
      "GET /settings/locales": {
        body: {
          defaultLocale: "tr",
          items: ["tr", "de", "en"].map((code, sortOrder) => ({
            code,
            isEnabled: true,
            sortOrder,
          })),
        },
      },
      [`POST /villas/${ID}/write-text`]: {
        body: {
          texts: [
            text("tr", "Türkçe yazı"),
            text("de", "Deutscher Text"),
            text("en", "English text"),
          ],
          missing: ["Havuz ölçüsü"],
          hints: ["Jakuzi"],
        },
      },
      [`PUT /villas/${ID}`]: async () => ({ body: detail() }),
    });
    renderAt(`/villalar/${ID}`);
    fireEvent.click(await screen.findByRole("button", { name: "Açıklamayı yaz" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("Türkçe yazı")).toBeTruthy();
    expect(within(dialog).getByText("Havuz ölçüsü")).toBeTruthy();
    expect(within(dialog).getByText(/Jakuzi/)).toBeTruthy();
    const sent = () => calls.filter((c) => c.method === "POST").map((c) => c.body);
    expect(sent()[0]).toMatchObject({ title: "Villa Defne", length: "long", variant: 0 });
    fireEvent.click(within(dialog).getByRole("button", { name: "Başka türlü yaz" }));
    await waitFor(() => expect(sent()[1]).toMatchObject({ variant: 1 }));
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "İngilizce" }));
    const use = await within(dialog).findByRole("button", { name: "2 dili kullan" });
    await waitFor(() => expect((use as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(use);
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const { translations } = calls.find((c) => c.method === "PUT")!.body as {
      translations: { locale: string; title: string; description: string; seoTitle: string }[];
    };
    expect(translations.map((t) => t.locale).sort()).toEqual(["de", "tr"]);
    expect(translations.find((t) => t.locale === "de")).toMatchObject({
      title: "Villa Defne",
      seoTitle: "de başlık",
      description: "<h3>Havuz</h3><p>Deutscher Text</p>",
    });
  });

  it("yalnız Google metinleri: SEO kutuları dolar, açıklama ve başlıksız dil değişmez", async () => {
    const seo = (locale: string) => ({
      locale,
      title: "Villa Defne",
      html: "<p>Yeni yazı</p>",
      sections: [],
      seoTitle: `${locale} Google başlığı`,
      seoDescription: `${locale} Google açıklaması`,
    });
    const calls = mockApi({
      ...base(),
      "GET /settings/locales": {
        body: {
          defaultLocale: "tr",
          items: ["tr", "de"].map((code, sortOrder) => ({ code, isEnabled: true, sortOrder })),
        },
      },
      [`POST /villas/${ID}/write-text`]: {
        body: { texts: [seo("tr"), seo("de")], missing: [], hints: [] },
      },
      [`PUT /villas/${ID}`]: async () => ({ body: detail() }),
    });
    renderAt(`/villalar/${ID}?adim=icerik`);
    fireEvent.click(await screen.findByRole("button", { name: "Yalnız Google metinleri" }));
    expect(await screen.findByDisplayValue("tr Google başlığı")).toBeTruthy();
    expect(screen.queryByDisplayValue("de Google başlığı")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const sent = calls.find((c) => c.method === "PUT")!.body as {
      translations: { locale: string; description: string | null; seoDescription: string }[];
    };
    expect(sent.translations.map((t) => t.locale)).toEqual(["tr"]);
    expect(sent.translations[0]?.seoDescription).toBe("tr Google açıklaması");
    expect(sent.translations[0]?.description ?? "").not.toContain("Yeni yazı");
  });

  it("tümünü seç: liste tek düğmeyle seçilir ve kaldırılır; arama yazılıysa yalnız bulunanlar", async () => {
    const names = ["Deniz", "Lüks", "Balayı", "Doğa", "Aile", "Ekonomik", "Jakuzi", "Sauna"];
    const more = Array.from({ length: 12 }, (_, i) => `Seçenek ${i + 1}`);
    const calls = mockApi({
      ...base(),
      "GET /villa-types": {
        body: [...names, ...more].map((name, i) => ({
          id: `t${i}`,
          translations: [{ locale: "tr", name }],
        })),
      },
      [`PUT /villas/${ID}`]: async () => ({ body: detail() }),
    });
    renderAt(`/villalar/${ID}`);
    const form = await screen.findByRole("form", { name: "Villa bilgileri" });
    const group = within(form).getByRole("group", { name: "Villa tipleri" });
    fireEvent.click(
      await within(group).findByRole("button", { name: "Villa tipleri: Tümünü seç" }),
    );
    expect(within(group).getByText("20 / 20 seçili")).toBeTruthy();
    fireEvent.click(within(group).getByRole("button", { name: "Villa tipleri: Seçimi kaldır" }));
    expect(within(group).getByText("0 / 20 seçili")).toBeTruthy();
    fireEvent.change(within(group).getByRole("searchbox"), { target: { value: "seçenek 1" } });
    fireEvent.click(within(group).getByRole("button", { name: "Villa tipleri: Bulunanları seç" }));
    expect(within(group).getByText("4 / 20 seçili")).toBeTruthy();
    fireEvent.click(within(form).getAllByRole("button", { name: /^Kaydet/ })[0]!);
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect((calls.find((c) => c.method === "PUT")?.body as { typeIds: string[] }).typeIds).toEqual([
      "t8",
      "t17",
      "t18",
      "t19",
    ]);
  });

  it("1. adım Temel bilgiler: iç ad, bölge, mülk sahibi, kapasite, yatak odası, banyo, açıklama, villa tipleri", async () => {
    const calls = mockApi({
      ...base(),
      "GET /villa-types": {
        body: [{ id: "t1", translations: [{ locale: "tr", name: "Muhafazakar" }] }],
      },
      [`PUT /villas/${ID}`]: async () => ({ body: detail() }),
    });
    const router = renderAt(`/villalar/${ID}`);
    const form = await screen.findByRole("form", { name: "Villa bilgileri" });
    for (const l of [
      "Villanın gerçek ismi",
      "Başlık",
      "Bölge",
      "Mülk sahibi",
      "Kapasite (kişi)",
      "Yatak odası",
      "Banyo",
    ])
      expect(
        within(form).getByLabelText(new RegExp(`^${l.replace(/[()]/g, "\\$&")}`), {
          selector: "input, select",
        }),
      ).toBeTruthy();
    for (const g of ["Villa tipleri", "Özellikler"])
      expect(within(form).getByRole("group", { name: g })).toBeTruthy();
    for (const g of ["Ev kuralları", "Fiyata dahil"])
      expect(within(form).queryByRole("group", { name: g })).toBeNull();
    // Diğer adımların alanları bu adımda yok.
    expect(within(form).queryByLabelText("Turizm belgesi numarası")).toBeNull();
    expect(within(form).queryByLabelText("Minimum gece")).toBeNull();
    // Açıklama görsel editörde: araç çubuğu ve metin kutusu var; içerik editör komutuyla yazılır.
    const desc = await within(form).findByRole("textbox", { name: "Açıklama" });
    expect(within(form).getByRole("toolbar", { name: "Açıklama biçimlendirme" })).toBeTruthy();
    expect(within(form).getByRole("button", { name: "Kalın" })).toBeTruthy();
    expect(within(form).getByRole("button", { name: "Tablo ekle" })).toBeTruthy();
    (
      desc as HTMLElement & { editor: { commands: { setContent: (h: string, o: object) => void } } }
    ).editor.commands.setContent("<p>Deniz <strong>manzaralı</strong></p>", { emitUpdate: true });
    fireEvent.click(await within(form).findByRole("checkbox", { name: "Muhafazakar" }));
    // İleri → 2. adım (SEO & Bağlantı) → 3. adım (Odalar & Havuz) → 4. adım (Kurallar); adres ?adim= ile izlenir.
    fireEvent.click(within(form).getByRole("button", { name: "İleri" }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ adim: "icerik" }));
    fireEvent.click(within(form).getByRole("button", { name: "İleri" }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ adim: "odalar" }));
    expect(await within(form).findByRole("button", { name: "Yatak odası ekle" })).toBeTruthy();
    fireEvent.click(within(form).getByRole("button", { name: "İleri" }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ adim: "kurallar" }));
    expect(await within(form).findByRole("combobox", { name: "Giriş saati" })).toBeTruthy();
    // Kaydet tüm adımları birlikte gönderir (1. adımdaki değişiklikler dahil).
    fireEvent.click(within(form).getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const body = calls.find((c) => c.method === "PUT")!.body as {
      typeIds: string[];
      translations: { locale: string; description: string | null }[];
    };
    expect(body.typeIds).toEqual(["t1"]);
    expect(body.translations.find((t) => t.locale === "tr")?.description).toBe(
      "<p>Deniz <strong>manzaralı</strong></p>",
    );
  });

  it("yayın kontrolü: eksik, uyarı ve karşılanan koşullar listelenir; eksikken yayına alınamaz", async () => {
    mockApi(
      base({
        readiness: { blocking: [{ code: "NO_IMAGES" }], warnings: [{ code: "MISSING_OWNER" }] },
      }),
    );
    renderAt(`/villalar/${ID}?tab=yayin`);
    expect(await screen.findByText("Fotoğraf yok")).toBeTruthy();
    expect(screen.getByText("Mülk sahibi seçilmedi")).toBeTruthy();
    expect(screen.getByText("Bölge seçili")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Yayına al" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("yayın: fiyatsız tarihler okunur yazılır, düzeltme yeri açılır; yayından kaldırma ve silme sorar", async () => {
    const calls = mockApi(
      base({
        isActive: true,
        readiness: {
          blocking: [],
          warnings: [
            { code: "PRICE_GAPS", detail: "2026-12-31/2027-04-15,2027-12-01/2027-12-31" },
            { code: "MISSING_TRANSLATION", detail: "de" },
          ],
        },
      }),
    );
    const router = renderAt(`/villalar/${ID}?tab=yayin`);
    expect(await screen.findByText("31 Aralık 2026 – 15 Nisan 2027")).toBeTruthy();
    expect(screen.getByText("105 gece")).toBeTruthy();
    expect(screen.queryByText(/2027-04-15/)).toBeNull();
    expect(screen.getByText("Almanca başlık yok")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Yayından kaldır" }));
    fireEvent.click(await screen.findByRole("button", { name: "Vazgeç" }));
    fireEvent.click(screen.getByRole("button", { name: "Villayı sil" }));
    fireEvent.click(await screen.findByRole("button", { name: "Vazgeç" }));
    expect(calls.some((c) => c.method !== "GET")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Başlığı yaz" }));
    await waitFor(() =>
      expect(router.state.location.search).toMatchObject({ tab: "genel", adim: "icerik" }),
    );
  });

  it("fiyatlar: hepsini sil önce sorar, sonra ilk geceden son geceye temizler", async () => {
    const price = (id: string, firstNight: string, lastNight: string) => ({
      id,
      firstNight,
      lastNight,
      checkOut: lastNight,
      nights: 30,
      nightlyMinor: 500_000,
      currency: "TRY",
    });
    const calls = mockApi({
      ...base(),
      [`GET /villas/${ID}/prices`]: {
        body: {
          prices: [
            price("p2", "2027-07-01", "2027-07-31"),
            price("p1", "2027-05-01", "2027-05-31"),
          ],
          discounts: [],
          coverage: { from: "2027-01-01", to: "2027-12-31", unpriced: [] },
        },
      },
      [`POST /villas/${ID}/prices/clear`]: { body: {} },
    });
    renderAt(`/villalar/${ID}?tab=fiyatlar`);
    fireEvent.click(await screen.findByRole("button", { name: "Hepsini sil" }));
    expect(screen.getByText(/2 fiyat dönemi silinir/)).toBeTruthy();
    expect(calls.some((c) => c.path.endsWith("/clear"))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "2 dönemi sil" }));
    await waitFor(() =>
      expect(calls.find((c) => c.path.endsWith("/clear"))?.body).toEqual({
        firstNight: "2027-05-01",
        lastNight: "2027-07-31",
      }),
    );
  });

  it("fotoğraf pencerenin herhangi bir yerine bırakılınca alınır, tarayıcı dosyayı açmaz", async () => {
    mockApi({
      ...base(),
      [`GET /villas/${ID}/prices`]: {
        body: {
          prices: [],
          discounts: [],
          coverage: { from: "2027-01-01", to: "2027-12-31", unpriced: [] },
        },
      },
    });
    renderAt(`/villalar/${ID}?tab=fiyatlar`);
    fireEvent.click(await screen.findByRole("button", { name: "Mesajdan veya fotoğraftan gir" }));
    const dataTransfer = { types: ["Files"], files: [new File(["x"], "liste.png")] };
    expect(fireEvent.dragOver(document.body, { dataTransfer })).toBe(false);
    expect(screen.getByText("Bırakın, okuyalım")).toBeTruthy();
    expect(fireEvent.drop(document.body, { dataTransfer })).toBe(false);
    expect(screen.queryByText("Bırakın, okuyalım")).toBeNull();
    // Test ortamı fotoğraf açamaz: dosyanın okuyucuya ulaştığı hatadan anlaşılır.
    expect(await screen.findByText(/Bu dosya açılamadı/)).toBeTruthy();
    // Yazı sürüklemeye karışılmaz.
    expect(fireEvent.dragOver(document.body, { dataTransfer: { types: ["text/plain"] } })).toBe(
      true,
    );
  });

  it("mesajdan fiyat kilitliyse giriş açılmaz; ücretli olduğu ve WhatsApp bağlantısı görünür", async () => {
    const prices = {
      body: {
        prices: [],
        discounts: [],
        coverage: { from: "2027-01-01", to: "2027-12-31", unpriced: [] },
      },
    };
    const locked = (whatsapp: string | null, allowed = false) => ({
      ...base(),
      "GET /me": { body: { ...me(P6), priceImport: { allowed, enabled: false, whatsapp } } },
      [`GET /villas/${ID}/prices`]: prices,
    });
    const name = "Mesajdan veya fotoğraftan gir";
    mockApi(locked("905321234567"));
    renderAt(`/villalar/${ID}?tab=fiyatlar`);
    fireEvent.click(await screen.findByRole("button", { name }));
    expect(screen.getByText("Bu özellik ücretlidir")).toBeTruthy();
    expect(screen.queryByLabelText("Ya da mesajı yapıştırın")).toBeNull();
    expect(screen.queryByText("Kilidi yönet")).toBeNull();
    expect(screen.getByRole("link", { name: /WhatsApp’tan yazın/ }).getAttribute("href")).toContain(
      "https://wa.me/905321234567?text=",
    );
    cleanup();
    mockApi(locked(null));
    renderAt(`/villalar/${ID}?tab=fiyatlar`);
    fireEvent.click(await screen.findByRole("button", { name }));
    expect(screen.getByText(/yazılımcınıza iletin/)).toBeTruthy();
    cleanup();
    // Super Admin kilitliyken de kullanır ve kilidi görür.
    mockApi(locked(null, true));
    renderAt(`/villalar/${ID}?tab=fiyatlar`);
    expect(await screen.findByText("Kilidi yönet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name }));
    expect(screen.getByLabelText("Ya da mesajı yapıştırın")).toBeTruthy();
  });

  it("fiyatlar: mesajdan giriş okunanı gösterir, şartları ve dönemleri birlikte kaydeder", async () => {
    const calls = mockApi({
      ...base({ commissionRateBp: 1500 }),
      [`GET /villas/${ID}/prices`]: {
        body: {
          prices: [],
          discounts: [],
          coverage: { from: "2027-01-01", to: "2027-12-31", unpriced: [] },
        },
      },
      [`PUT /villas/${ID}`]: async () => ({ body: detail({ revision: 4 }) }),
      [`POST /villas/${ID}/prices/bulk`]: { status: 201, body: {} },
    });
    renderAt(`/villalar/${ID}?tab=fiyatlar`);
    fireEvent.click(await screen.findByRole("button", { name: "Mesajdan veya fotoğraftan gir" }));
    // Google anahtarı yokken de fotoğraf eklenir (tarayıcıdaki okuyucu); daha iyisi için tarif durur.
    expect(screen.getByRole("button", { name: /^Fotoğraf ekleyin/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Google AI Studio" }).getAttribute("href")).toBe(
      "https://aistudio.google.com/apikey",
    );
    fireEvent.change(screen.getByLabelText("Ya da mesajı yapıştırın"), {
      target: {
        value:
          "2027\n1-14 Haziran 6.500 TL\n15-30 Haziran 8.500 TL\nminumum 3 gece\n7 gece altı temizlik ücreti 4.000₺\n8 kişilik",
      },
    });
    expect(screen.getByText("1 – 14 Haziran 2027")).toBeTruthy();
    expect(screen.getByText("₺4.000, 7 geceden itibaren ücretsiz")).toBeTruthy();
    expect(screen.getByText("8 kişilik")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: /Minimum konaklama/ }));
    fireEvent.click(screen.getByRole("button", { name: "2 dönem ve 1 şart kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith("/prices/bulk"))).toBe(true));
    const put = calls.find((c) => c.method === "PUT")?.body as Record<string, unknown>;
    expect(put).toMatchObject({
      cleaningFeeMinor: 400_000,
      cleaningWaivedFromNights: 7,
      commissionRateBp: 1500,
    });
    expect(calls.find((c) => c.path.endsWith("/prices/bulk"))?.body).toMatchObject({
      periods: [
        { firstNight: "2027-06-01", lastNight: "2027-06-14", nightlyAmount: "6500.00" },
        { firstNight: "2027-06-15", lastNight: "2027-06-30", nightlyAmount: "8500.00" },
      ],
    });
    await waitFor(() => expect(screen.queryByLabelText("Ya da mesajı yapıştırın")).toBeNull());
  });

  it("fiyatlar: 12 aylık kapsama özeti (dönem sayısı, en düşük/en yüksek, fiyatsız gece)", async () => {
    mockApi({
      ...base(),
      [`GET /villas/${ID}/prices`]: {
        body: {
          prices: [
            {
              id: "p1",
              firstNight: "2027-01-01",
              lastNight: "2027-01-31",
              checkOut: "2027-02-01",
              nights: 31,
              nightlyMinor: 500000,
              currency: "TRY",
            },
            {
              id: "p2",
              firstNight: "2027-02-01",
              lastNight: "2027-02-28",
              checkOut: "2027-03-01",
              nights: 28,
              nightlyMinor: 900000,
              currency: "TRY",
            },
          ],
          discounts: [],
          coverage: {
            from: "2027-01-01",
            to: "2027-12-31",
            unpriced: [{ firstNight: "2027-03-01", lastNight: "2027-12-31", nights: 306 }],
          },
        },
      },
    });
    renderAt(`/villalar/${ID}?tab=fiyatlar`);
    expect(await screen.findByText("Önümüzdeki 12 ay")).toBeTruthy();
    const stats = screen.getByText("En düşük gecelik").closest("dl") as HTMLElement;
    expect(stats.textContent).toBe("En düşük gecelik₺5.000En yüksek gecelik₺9.000Fiyatsız306 gece");
    // Fiyatsız tarihler listede; düğmesi pencereyi o tarihlerle açar.
    fireEvent.click(screen.getByRole("button", { name: "1 Mart – 31 Aralık 2027 için fiyat gir" }));
    const dlg = await screen.findByRole("dialog", { name: "Fiyat dönemi ekle" });
    expect((within(dlg).getByLabelText("İlk gece") as HTMLInputElement).value).toBe("01.03.2027");
    expect(within(dlg).queryByLabelText("Ne yapılsın?")).toBeNull();
    fireEvent.click(within(dlg).getByRole("button", { name: "Vazgeç" }));
    expect(screen.getByRole("button", { name: "Dönem ekle" })).toBeTruthy();
  });

  it("fiyatlar: ek ücretler ve depozito kartı villa kaydını günceller (diğer alanlar aynen gider)", async () => {
    const calls = mockApi({
      ...base({
        cleaningFeeMinor: 150000,
        cleaningCurrency: "TRY",
        poolHeatingMonths: [6, 7],
        minimumStayNights: 3,
      }),
      [`GET /villas/${ID}/prices`]: {
        body: {
          prices: [],
          discounts: [],
          coverage: { from: "2027-01-01", to: "2027-12-31", unpriced: [] },
        },
      },
      [`PUT /villas/${ID}`]: async () => ({ body: detail({ revision: 4 }) }),
    });
    renderAt(`/villalar/${ID}?tab=fiyatlar`);
    const card = (await screen.findByRole("heading", { name: "Ek ücretler ve depozito" })).closest(
      "section",
    ) as HTMLElement;
    for (const l of [
      "Temizlik ücreti",
      "Temizlik para birimi",
      "Kaç gece ve üzeri ücretsiz?",
      "Depozito tutarı",
      "Depozito para birimi",
      "Gecelik ısıtma ücreti",
      "Havuz ısıtma para birimi",
    ])
      expect(within(card).getByLabelText(l, { selector: "input, select" })).toBeTruthy();
    expect((within(card).getByLabelText("Temizlik ücreti") as HTMLInputElement).value).toBe("1500");
    expect(
      (within(card).getByRole("checkbox", { name: "Haziran" }) as HTMLInputElement).checked,
    ).toBe(true);
    fireEvent.change(within(card).getByLabelText("Temizlik ücreti"), { target: { value: "2000" } });
    fireEvent.click(within(card).getByRole("checkbox", { name: "Ağustos" }));
    fireEvent.click(within(card).getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const body = calls.find((c) => c.method === "PUT")!.body as Record<string, unknown>;
    expect(body).toMatchObject({
      expectedRevision: 3,
      cleaningFeeMinor: 200000,
      poolHeatingMonths: [6, 7, 8],
      minimumStayNights: 3,
      realTitle: "Villa Defne İç",
    });
  });

  it("hata başka adımdaysa o adıma geçilir; hata alan adıyla yazılır ve kutusu işaretlenir", async () => {
    mockApi({
      ...base(),
      [`PUT /villas/${ID}`]: apiError(400, "Geçersiz istek.", "VALIDATION_FAILED", [
        { path: "minimumStayNights", message: "En fazla 90 olabilir" },
      ]),
    });
    const router = renderAt(`/villalar/${ID}`);
    const form = await screen.findByRole("form", { name: "Villa bilgileri" });
    fireEvent.click(within(form).getByRole("button", { name: "Kaydet" }));
    await waitFor(() =>
      expect(router.state.location.search).toMatchObject({ adim: "rezervasyon" }),
    );
    const field = await screen.findByLabelText("Minimum gece");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(within(form).getByText("Minimum gece: En fazla 90 olabilir")).toBeTruthy();
  });

  it("1. adımdaki Başlık, İçerik ve SEO adımındaki başlıkla aynı; gerçek isim boşsa null gider", async () => {
    const calls = mockApi({
      ...base(),
      [`PUT /villas/${ID}`]: async () => ({ body: detail() }),
    });
    const router = renderAt(`/villalar/${ID}`);
    const form = await screen.findByRole("form", { name: "Villa bilgileri" });
    const title = within(form).getByLabelText(/^Başlık/, { selector: "input" }) as HTMLInputElement;
    expect(title.value).toBe("Villa Defne");
    fireEvent.change(title, { target: { value: "Villa Mavi Deniz" } });
    fireEvent.change(within(form).getByLabelText("Villanın gerçek ismi", { selector: "input" }), {
      target: { value: "  " },
    });
    fireEvent.click(within(form).getByRole("button", { name: /SEO & Bağlantı/ }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ adim: "icerik" }));
    const contentTitle = (
      await within(form).findAllByLabelText("Başlık", {
        selector: "input",
      })
    )[0] as HTMLInputElement;
    expect(contentTitle.value).toBe("Villa Mavi Deniz");
    fireEvent.click(within(form).getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const body = calls.find((c) => c.method === "PUT")!.body as {
      realTitle: string | null;
      translations: { locale: string; title: string }[];
    };
    expect(body.realTitle).toBeNull();
    expect(body.translations.find((t) => t.locale === "tr")?.title).toBe("Villa Mavi Deniz");
  });

  it("2. adım Kurallar: giriş/çıkış saati, ev kuralları ve fiyata dahil; kaydette gider", async () => {
    const calls = mockApi({
      ...base({ checkInTime: "16:00", ruleIds: [] }),
      "GET /house-rules": {
        body: [{ id: "r1", translations: [{ locale: "tr", name: "Sigara İçilmez" }] }],
      },
      "GET /price-inclusions": {
        body: [{ id: "i1", translations: [{ locale: "tr", name: "Elektrik" }] }],
      },
      [`PUT /villas/${ID}`]: async () => ({ body: detail() }),
    });
    renderAt(`/villalar/${ID}?adim=kurallar`);
    const form = await screen.findByRole("form", { name: "Villa bilgileri" });
    const giris = (await within(form).findByRole("combobox", {
      name: "Giriş saati",
    })) as HTMLInputElement;
    expect(giris.value).toBe("16:00");
    // Çıkış saati girilmemiş: hazır saatle dolu gelir; tıklayınca 24 saatlik listeden değiştirilir.
    const cikis = within(form).getByRole("combobox", { name: "Çıkış saati" }) as HTMLInputElement;
    expect(cikis.value).toBe("10:00");
    fireEvent.click(cikis);
    fireEvent.click(within(form).getByRole("option", { name: "11:00" }));
    fireEvent.click(await within(form).findByRole("checkbox", { name: "Sigara İçilmez" }));
    fireEvent.click(await within(form).findByRole("checkbox", { name: "Elektrik" }));
    fireEvent.click(within(form).getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")!.body).toMatchObject({
      checkInTime: "16:00",
      checkOutTime: "11:00",
      ruleIds: ["r1"],
      inclusionIds: ["i1"],
    });
  });

  it("1. adımda Konum: harita + 'enlem, boylam' kutusu; yapıştırılan değer kaydedilir; Diğer adımında enlem yok", async () => {
    const calls = mockApi({
      ...base({ latitude: "36.264600", longitude: "29.413400" }),
      [`PUT /villas/${ID}`]: async () => ({ body: detail() }),
    });
    renderAt(`/villalar/${ID}`);
    const form = await screen.findByRole("form", { name: "Villa bilgileri" });
    const box = within(form).getByLabelText("Google Haritalar'dan kopyaladığınız konum", {
      selector: "input",
    }) as HTMLInputElement;
    expect(box.value).toBe("36.264600, 29.413400");
    expect(await within(form).findByLabelText("Konum haritası")).toBeTruthy();
    fireEvent.change(box, { target: { value: "36.2, 29.4, x" } });
    fireEvent.blur(box);
    expect(within(form).getByText(/Enlem ve boylamı virgülle yazın/)).toBeTruthy();
    fireEvent.change(box, { target: { value: "36.26746019195374, 29.40091181273647" } });
    fireEvent.keyDown(box, { key: "Enter" });
    fireEvent.click(within(form).getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    // API sözleşmesi sayı bekler (metin gönderilirse "expected number, received string").
    expect(calls.find((c) => c.method === "PUT")!.body).toMatchObject({
      latitude: 36.26746,
      longitude: 29.400912,
    });
    fireEvent.click(within(form).getByRole("button", { name: /Diğer bilgiler/ }));
    // Açık = Google'da çıkar; kapatınca önizleme gider.
    const google = (await within(form).findByLabelText("Google'da çıksın")) as HTMLInputElement;
    expect(google.checked).toBe(true);
    expect(within(form).getByLabelText("Arama sonucu önizlemesi")).toBeTruthy();
    fireEvent.click(google);
    expect(within(form).queryByLabelText("Arama sonucu önizlemesi")).toBeNull();
    expect(within(form).queryByLabelText("Sıra")).toBeNull(); // sıra villa kartından değişir
    expect(within(form).queryByLabelText("Enlem")).toBeNull();
    expect(within(form).queryByLabelText("Turizm belgesi numarası")).toBeNull();
  });

  it("kapasite: − / + ile değişir; odalar bölümüyle tutmazsa uyarır ve tek tıkla düzeltir", async () => {
    const calls = mockApi({
      ...base({
        maxGuests: 6,
        bedrooms: 3,
        bathrooms: 1,
        bedroomLayout: [{ double: 1, single: 0, count: 4 }],
        bathroomLayout: [{ bath: "ensuite", count: 1 }],
      }),
      [`PUT /villas/${ID}`]: async () => ({ body: detail() }),
    });
    renderAt(`/villalar/${ID}`);
    const form = await screen.findByRole("form", { name: "Villa bilgileri" });
    fireEvent.click(within(form).getByRole("button", { name: "Bir kişi artır" }));
    expect(within(form).getByText(/bölümünde 4 oda var/)).toBeTruthy();
    expect(within(form).queryByText(/bölümünde 1 banyo var/)).toBeNull();
    fireEvent.click(within(form).getByRole("button", { name: "4 yap" }));
    expect(within(form).queryByText(/bölümünde 4 oda var/)).toBeNull();
    fireEvent.click(within(form).getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")!.body).toMatchObject({
      maxGuests: 7,
      bedrooms: 4,
      bathrooms: 1,
    });
  });

  it("1. adımda tek YouTube videosu: konumun altında; kaydedince tek bağlantı gider; 5. adımda video yok", async () => {
    const calls = mockApi({
      ...base({ videos: ["dQw4w9WgXcQ", "9bZkp7q19f0"] }),
      [`PUT /villas/${ID}`]: async () => ({ body: detail() }),
    });
    renderAt(`/villalar/${ID}`);
    const form = await screen.findByRole("form", { name: "Villa bilgileri" });
    const video = within(form).getByLabelText("YouTube video bağlantısı") as HTMLInputElement;
    expect(video.value).toBe("dQw4w9WgXcQ");
    expect(within(form).getByText(/2 video kayıtlı/)).toBeTruthy();
    // Konum bölümünden sonra gelir.
    const konum = within(form).getByLabelText("Google Haritalar'dan kopyaladığınız konum", {
      selector: "input",
    });
    expect(konum.compareDocumentPosition(video) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.change(video, { target: { value: " https://youtu.be/9bZkp7q19f0 " } });
    fireEvent.click(within(form).getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")!.body).toMatchObject({
      videos: ["https://youtu.be/9bZkp7q19f0"],
    });
    fireEvent.click(within(form).getByRole("button", { name: /Mesafeler/ }));
    expect(await within(form).findByText("Yakındaki yerler")).toBeTruthy();
    expect(within(form).queryByLabelText(/YouTube/)).toBeNull();
  });

  it("Mesafeler: yer katalogdan seçilir, yalnız sayı girilir, birim km/m; kaydette gider", async () => {
    const calls = mockApi({
      ...base({ distances: [{ placeId: "p1", value: 1.5, unit: "km" }] }),
      [`PUT /villas/${ID}`]: async () => ({ body: detail() }),
    });
    renderAt(`/villalar/${ID}?adim=ek`);
    const form = await screen.findByRole("form", { name: "Villa bilgileri" });
    const beach = (await within(form).findByLabelText("Plaj mesafesi")) as HTMLInputElement;
    expect(beach.value).toBe("1,5");
    // Ekli yer yeniden önerilmez; eklenmemiş yer düğmeyle gelir.
    expect(within(form).queryByRole("button", { name: "Plaj ekle" })).toBeNull();
    fireEvent.click(within(form).getByRole("button", { name: "Market ekle" }));
    const market = within(form).getByLabelText("Market mesafesi");
    // Sayı yerine metin girilince kaydetmez.
    fireEvent.change(market, { target: { value: "500 m" } });
    fireEvent.click(within(form).getByRole("button", { name: "Kaydet" }));
    expect(await within(form).findByText(/Mesafe sıfırdan büyük bir sayı olmalı/)).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    fireEvent.change(market, { target: { value: "500" } });
    fireEvent.click(
      within(within(form).getByRole("group", { name: "Market birimi" })).getByRole("button", {
        name: "Metre",
      }),
    );
    fireEvent.click(within(form).getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")!.body).toMatchObject({
      distances: [
        { placeId: "p1", value: 1.5, unit: "km" },
        { placeId: "p2", value: 500, unit: "m" },
      ],
    });
    fireEvent.click(within(form).getByRole("button", { name: "Plaj mesafesini sil" }));
    expect(within(form).queryByLabelText("Plaj mesafesi")).toBeNull();
    expect(within(form).getByRole("button", { name: "Plaj ekle" })).toBeTruthy();
  });

  it("Mesafeleri hesapla: elle yazılanı korur, yalnız işaretlenenleri forma yazar", async () => {
    const calls = mockApi({
      ...base({
        latitude: "36.3000000",
        longitude: "29.4000000",
        distances: [{ placeId: "p1", value: 9, unit: "km" }],
      }),
      [`POST /villas/${ID}/suggest-distances`]: {
        body: {
          items: [
            { placeId: "p1", value: 12, unit: "km", found: "Deneme Plajı" },
            { placeId: "p2", value: 650, unit: "m", found: null },
          ],
          missing: [],
        },
      },
    });
    renderAt(`/villalar/${ID}?adim=ek`);
    fireEvent.click(await screen.findByRole("button", { name: "Mesafeleri hesapla" }));
    const box = (await screen.findByLabelText("Plaj")) as HTMLInputElement;
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      latitude: 36.3,
      longitude: 29.4,
    });
    expect(box.checked).toBe(false);
    expect(screen.getByText("Deneme Plajı, şu an yazan: 9 km")).toBeTruthy();
    expect((screen.getByLabelText("Market") as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "İşaretlileri yaz" }));
    const value = (n: string) => (screen.getByLabelText(`${n} mesafesi`) as HTMLInputElement).value;
    expect([value("Plaj"), value("Market")]).toEqual(["9", "650"]);
  });

  it("konumu olmayan villada hesaplama kapalıdır ve ne yapılacağı yazar", async () => {
    mockApi(base({ latitude: null, longitude: null }));
    renderAt(`/villalar/${ID}?adim=ek`);
    const b = await screen.findByRole("button", { name: "Mesafeleri hesapla" });
    expect((b as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/villanın yerini haritada işaretleyin/)).toBeTruthy();
  });

  it("2. adım Odalar ve havuz: yatak odası ve banyo kartları (tip, adet) ve havuzlar; kaydette gider", async () => {
    const calls = mockApi({
      ...base({
        bedroomLayout: [{ double: 1, single: 0, count: 2 }],
        bathroomLayout: [{ bath: "ensuite", count: 1 }],
        pools: [
          // API numeric alanları metin döndürür; kayıtta sayı gitmeli.
          {
            kind: "main",
            poolType: null,
            widthM: "4.00",
            lengthM: "8.00",
            depthM: null,
            sheltered: false,
          },
          {
            kind: "child",
            poolType: null,
            widthM: "2.00",
            lengthM: "3.50",
            depthM: "0.60",
            sheltered: true,
          },
        ],
      }),
      [`PUT /villas/${ID}`]: async () => ({ body: detail() }),
    });
    renderAt(`/villalar/${ID}?adim=odalar`);
    const form = await screen.findByRole("form", { name: "Villa bilgileri" });
    const first = await within(form).findByRole("group", { name: "1. Yatak odası" });
    // Kayıttaki "2 oda" iki ayrı karttır.
    const val = (g: HTMLElement, l: string) =>
      (within(g).getByLabelText(l) as HTMLSelectElement).value;
    const beds = "Bu odada hangi yataklar var?";
    expect(val(first, beds)).toBe("1-0");
    // Seçenekler yazıyla: sayı tek başına durmaz.
    expect(
      [...(within(first).getByLabelText(beds) as HTMLSelectElement).options].map((o) => o.text),
    ).toEqual([
      "1 çift kişilik yatak",
      "2 tek kişilik yatak",
      "1 tek kişilik yatak",
      "1 çift kişilik + 1 tek kişilik yatak",
      "1 çift kişilik + 2 tek kişilik yatak",
      "2 çift kişilik yatak",
      "3 tek kişilik yatak",
      "Başka bir düzen…",
    ]);
    expect(within(form).getByRole("group", { name: "2. Yatak odası" })).toBeTruthy();
    // Oda kartlarında video alanı yok.
    expect(within(first).queryByLabelText("Video")).toBeNull();
    // Havuzlar da aynı kart tasarımında.
    const pool = within(form).getByRole("group", { name: "1. Havuz" });
    expect(
      within(pool).getByRole("button", { name: "Ana havuz" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect((within(pool).getByLabelText("En (m)") as HTMLInputElement).value).toBe("4");
    fireEvent.change(within(pool).getByLabelText("Boy (m)"), { target: { value: "9" } });
    // Derinlik: ondalık virgülle yazılır; "1," iken metin korunur.
    const depth = within(pool).getByLabelText("Derinlik (m)") as HTMLInputElement;
    expect(depth.value).toBe("");
    fireEvent.change(depth, { target: { value: "1," } });
    expect(depth.value).toBe("1,");
    fireEvent.change(depth, { target: { value: "1,8" } });
    expect(depth.value).toBe("1,8");
    // Banyolar: her türün yanında sayısı; "Yok" iken azaltılamaz.
    const ensuite = within(form).getByRole("group", { name: "Ebeveyn banyosu" });
    const shared = within(form).getByRole("group", { name: "Ortak banyo" });
    expect(within(ensuite).getByText("1")).toBeTruthy();
    expect(within(shared).getByText("Yok")).toBeTruthy();
    expect(
      (within(shared).getByRole("button", { name: "Ortak banyo azalt" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(within(shared).getByRole("button", { name: "Ortak banyo artır" }));
    fireEvent.click(within(form).getByRole("button", { name: "Yatak odası ekle" }));
    // Bir odada iki tek kişilik yatak.
    const third = within(form).getByRole("group", { name: "3. Yatak odası" });
    fireEvent.change(within(third).getByLabelText(beds), { target: { value: "custom" } });
    fireEvent.change(within(third).getByLabelText("Çift kişilik"), { target: { value: "0" } });
    fireEvent.click(within(form).getByRole("button", { name: "Kaydet" }));
    expect(await within(form).findByText(/3\. yatak odasında en az bir yatak/)).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    fireEvent.change(within(third).getByLabelText(beds), { target: { value: "0-2" } });
    expect(within(third).queryByLabelText("Tek kişilik")).toBeNull();
    fireEvent.click(within(third).getByRole("button", { name: "3. yatak odasını kopyala" }));
    fireEvent.click(within(form).getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")!.body).toMatchObject({
      bedroomLayout: [
        { double: 1, single: 0, count: 1 },
        { double: 1, single: 0, count: 1 },
        { double: 0, single: 2, count: 1 },
        { double: 0, single: 2, count: 1 },
      ],
      bathroomLayout: [
        { bath: "ensuite", count: 1 },
        { bath: "shared", count: 1 },
      ],
      pools: [
        expect.objectContaining({ kind: "main", widthM: 4, lengthM: 9, depthM: 1.8 }),
        expect.objectContaining({ kind: "child", widthM: 2, lengthM: 3.5, depthM: 0.6 }),
      ],
    });
    fireEvent.click(within(form).getByRole("button", { name: "1. yatak odası sil" }));
    expect(within(form).queryByRole("group", { name: "4. Yatak odası" })).toBeNull();
  });

  it("Rezervasyon adımı: minimum gece, ön ödeme, komisyon, turizm belgesi numarası; ek ücret alanları yok", async () => {
    const calls = mockApi({
      ...base(),
      [`PUT /villas/${ID}`]: async () => ({ body: detail() }),
    });
    renderAt(`/villalar/${ID}?adim=rezervasyon`);
    const form = await screen.findByRole("form", { name: "Villa bilgileri" });
    expect(await within(form).findByLabelText("Minimum gece")).toBeTruthy();
    // Ön ödeme sitedeki orandan gelir; "Bu villaya özel" seçilince yüzde kutusu açılır (virgül de olur).
    expect(within(form).queryByLabelText("Ön ödeme oranı", { selector: "input" })).toBeNull();
    fireEvent.click(within(form).getByRole("button", { name: "Bu villaya özel" }));
    const pre = within(form).getByLabelText("Ön ödeme oranı", { selector: "input" });
    fireEvent.change(pre, { target: { value: "yirmi" } });
    fireEvent.click(within(form).getByRole("button", { name: "Kaydet" }));
    expect(
      await within(form).findByText("Ön ödeme oranı 0 ile 100 arasında bir sayı olmalı."),
    ).toBeTruthy();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    fireEvent.change(pre, { target: { value: "12,5" } });
    expect(within(form).getByText("1.250 TL")).toBeTruthy();
    fireEvent.click(within(form).getByRole("button", { name: "Bir gece artır" }));
    expect(within(form).getByLabelText("Komisyon oranı")).toBeTruthy();
    fireEvent.change(within(form).getByLabelText("Turizm belgesi numarası"), {
      target: { value: "07-9999" },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")!.body).toMatchObject({
      tourismDocumentNumber: "07-9999",
      prepaymentRateBp: 1250,
    });
    expect(within(form).queryByLabelText("Temizlik Ücreti")).toBeNull();
    expect(within(form).queryByLabelText("Hasar depozitosu")).toBeNull();
    expect(within(form).queryByRole("checkbox", { name: "Haz" })).toBeNull();
  });

  it("fiyat dönemi ve indirim tarihleri: girişe odaklanınca takvim açılır, odak girişte kalır", async () => {
    mockApi({
      ...base(),
      [`GET /villas/${ID}/prices`]: {
        body: {
          prices: [],
          discounts: [],
          coverage: { from: "2027-01-01", to: "2027-12-31", unpriced: [] },
        },
      },
    });
    renderAt(`/villalar/${ID}?tab=fiyatlar`);
    for (const btn of ["Dönem ekle", "İndirim ekle"]) {
      fireEvent.click(await screen.findByRole("button", { name: btn }));
      const dlg = await screen.findByRole("dialog");
      const input = within(dlg).getAllByRole("combobox")[0]!;
      input.focus();
      await waitFor(() => expect(input.getAttribute("aria-expanded")).toBe("true"));
      expect(document.activeElement).toBe(input);
      expect(document.getElementById(input.getAttribute("aria-controls")!)).toBeTruthy();
      fireEvent.keyDown(input, { key: "Escape" }); // yalnız takvim kapanır, modal açık kalır
      expect(input.getAttribute("aria-expanded")).toBe("false");
      await waitFor(() => expect(screen.getAllByRole("dialog")).toEqual([dlg]));
      fireEvent.click(within(dlg).getByRole("button", { name: "Vazgeç" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
  });

  it("görseller: durum özeti ve sürükle-bırak alanı (yükleme izniyle)", async () => {
    mockApi(
      base({
        images: [
          {
            id: "i1",
            status: "ready",
            fileBase: "x",
            width: 10,
            height: 10,
            isCover: true,
            sortOrder: 0,
            errorMessage: null,
            alts: {},
            variants: [{ width: 640, height: 480, url: "data:," }],
          },
        ],
      }),
    );
    renderAt(`/villalar/${ID}?tab=gorseller`);
    expect(await screen.findByText("Görselleri buraya sürükleyip bırakın")).toBeTruthy();
    const stats = screen.getByLabelText("Görsel durumu");
    expect(within(stats).getByText("hazır", { exact: false })).toBeTruthy();
    expect(screen.getByText("Alt metin ekle")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Görsel yükle" })).toBeTruthy();
  });
});

const P63 = [
  ...P6,
  "regions.create",
  "regions.update",
  "regions.delete",
  "catalog.create",
  "catalog.update",
  "catalog.delete",
  "owners.create",
  "owners.update",
  "owners.delete",
];
const region = (id: string, name: string, o: Record<string, unknown> = {}) => ({
  id,
  parentId: null,
  sortOrder: 0,
  isActive: true,
  showInFilter: true,
  depth: 0,
  latitude: null,
  longitude: null,
  villaCount: 0,
  translations: [{ locale: "tr", name, slug: name.toLowerCase(), description: null }],
  children: [],
  ...o,
});

describe("villaSaveBody (fiyat adımı gibi tam kayıtlar)", () => {
  it("API'nin metin döndürdüğü koordinat ve havuz ölçülerini sayıya çevirir", () => {
    const v = detail({
      latitude: "36.264600",
      longitude: "29.413400",
      pools: [
        {
          kind: "main",
          poolType: null,
          widthM: "4.00",
          lengthM: "8.00",
          depthM: null,
          sheltered: false,
        },
      ],
    }) as unknown as VillaDetail;
    expect(villaSaveBody(v)).toMatchObject({
      latitude: 36.2646,
      longitude: 29.4134,
      pools: [{ kind: "main", widthM: 4, lengthM: 8, depthM: null }],
    });
    expect(villaSaveBody(detail() as unknown as VillaDetail)).toMatchObject({
      latitude: null,
      longitude: null,
    });
  });
});

describe("bölgeler", () => {
  const tree = [
    region("r1", "Kaş", {
      villaCount: 7,
      subtreeVillaCount: 12,
      photo: {
        url: "https://cdn.test/kas.webp",
        largeUrl: "https://cdn.test/kas-l.webp",
        own: false,
      },
      children: [
        region("r2", "Kalkan", { parentId: "r1", depth: 1, villaCount: 5 }),
        region("r3", "Patara", { parentId: "r1", depth: 1, isActive: false }),
      ],
    }),
    region("r4", "Fethiye", { villaCount: 2 }),
  ];
  const api = () =>
    mockApi({
      "GET /me": { body: me(P63) },
      "GET /regions": { body: tree },
      "PUT /regions/root/children-order": { body: null },
      "PUT /regions/r1/children-order": { body: null },
    });

  it("kartlar alt bölgeler dahil villa sayısıyla; içine girilir; arama her seviyede bulur", async () => {
    api();
    renderAt("/bolgeler");
    expect(await screen.findByText(/^4 bölge, 14 villa/)).toBeTruthy();
    expect(screen.getByText("12 villa")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Kalkan 5" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Yeni ana bölge" })).toBeTruthy();

    fireEvent.click(screen.getByRole("link", { name: "Kaş" }));
    expect(await screen.findByRole("heading", { name: "Kaş" })).toBeTruthy();
    for (const name of ["Düzenle", "Taşı", "Sil", "Kaş içine bölge ekle"])
      expect(screen.getByRole("button", { name })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Villaları gör" }).getAttribute("href")).toContain(
      "regionId=r1",
    );
    expect(screen.queryByText("Fethiye")).toBeNull();
    expect(screen.getByText("Sitede gizli")).toBeTruthy(); // Patara
    // İçi dolu bölge silinemez; neden baştan yazar.
    fireEvent.click(screen.getByRole("button", { name: "Sil" }));
    const why = await screen.findByRole("dialog", { name: "Kaş şu an silinemez" });
    expect(within(why).getByText(/2 alt bölge ve 7 villa/)).toBeTruthy();
    fireEvent.click(within(why).getByRole("button", { name: "Tamam" }));

    const search = screen.getByLabelText("Bölge ara");
    fireEvent.change(search, { target: { value: "patara" } });
    fireEvent.keyDown(search, { key: "Enter" });
    await waitFor(() => expect(screen.queryByText("Kalkan")).toBeNull());
    expect(screen.getByRole("link", { name: "Patara" })).toBeTruthy();
  });

  it("oklarla sıralama aynı seviyedeki bölgelerin tamamını gönderir", async () => {
    const calls = api();
    renderAt("/bolgeler?bolge=r1");
    fireEvent.click(await screen.findByRole("button", { name: "Patara: öne al" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PUT")).toMatchObject({
        path: "/regions/r1/children-order",
        body: { ids: ["r3", "r2"] },
      }),
    );
  });
});

describe("katalog", () => {
  const types = [
    {
      id: "c1",
      sortOrder: 0,
      usage: 4,
      showOnHomepage: true,
      translations: [
        { locale: "tr", name: "Muhafazakar" },
        { locale: "en", name: "Secluded" },
      ],
    },
    {
      id: "c2",
      sortOrder: 1,
      usage: 0,
      showOnHomepage: false,
      translations: [{ locale: "tr", name: "Balayı" }],
    },
  ];
  const api = () =>
    mockApi({
      "GET /me": { body: me(P63) },
      "GET /settings/locales": {
        body: {
          defaultLocale: "tr",
          items: [
            { code: "tr", isEnabled: true, sortOrder: 0 },
            { code: "en", isEnabled: true, sortOrder: 1 },
          ],
        },
      },
      "GET /villa-types": { body: types },
      "GET /features": {
        body: [{ ...types[1], id: "f1", translations: [{ locale: "tr", name: "Klima" }] }],
      },
      "GET /house-rules": { body: [] },
      "GET /price-inclusions": { body: [] },
      "GET /distance-places": { body: [] },
      "PATCH /villa-types/c2": { body: types[1] },
      "PUT /villa-types/order": { body: null },
    });

  it("kartlar, eksik çeviri ve kullanım; süzgeç; yıldız ve oklar kaydeder", async () => {
    const calls = api();
    renderAt("/katalog");
    expect(await screen.findByRole("button", { name: "Muhafazakar" })).toBeTruthy();
    expect(screen.getByText("4 villada")).toBeTruthy();
    expect(await screen.findByText("İngilizce adı yok")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Balayı: anasayfada göster" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ showOnHomepage: true }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Balayı: öne al" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ ids: ["c2", "c1"] }),
    );
    fireEvent.click(screen.getByRole("button", { name: /^Hiçbir villada yok/ }));
    expect(screen.queryByRole("button", { name: "Muhafazakar" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Balayı: öne al" })).toBeNull(); // süzülüyken sıralanmaz
    fireEvent.click(screen.getByRole("tab", { name: /^Özellikler/ }));
    expect(await screen.findByRole("button", { name: "Klima" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Yeni özellik" })).toBeTruthy();
  });

  it("silme pencerenin içinden; kullanımdaki kayıtta neden silinemediği yazar", async () => {
    api();
    renderAt("/katalog");
    fireEvent.click(await screen.findByRole("button", { name: "Muhafazakar" }));
    fireEvent.click(
      within(await screen.findByRole("dialog", { name: "Muhafazakar" })).getByRole("button", {
        name: "Sil",
      }),
    );
    const why = await screen.findByRole("dialog", { name: "Muhafazakar şu an silinemez" });
    expect(within(why).getByText(/4 villada kullanılıyor/)).toBeTruthy();
    expect(within(why).queryByRole("button", { name: "Sil" })).toBeNull();
  });
});

describe("mülk sahipleri", () => {
  const owners = [
    {
      id: "o1",
      firstName: "Ayşe",
      lastName: "Kaya",
      phone: "+90 555 111 22 33",
      email: "ayse@example.com",
      iban: "TR** **** 1234",
      villaCount: 4,
      villas: ["Deniz", "Güneş", "Mavi", "Zeytin"].map((n, i) => ({
        id: `v${i}`,
        name: `Villa ${n}`,
        isActive: i > 0,
        coverUrl: null,
      })),
    },
    {
      id: "o2",
      firstName: "Mehmet",
      lastName: "Demir",
      phone: "0555 000 00 00",
      email: null,
      iban: null,
      villaCount: 0,
      villas: [],
    },
  ];
  const api = () =>
    mockApi({
      "GET /me": { body: me(P63) },
      "GET /owners": { body: owners },
      "PUT /owners/o1": { body: owners[0] },
    });

  it("kartta villaları ve iletişim; villa adıyla aranır; eksikler süzülür", async () => {
    api();
    renderAt("/sahipler");
    expect(await screen.findByText("Ayşe Kaya")).toBeTruthy();
    expect(screen.getByText("AK")).toBeTruthy();
    expect(screen.queryByText("Villa Zeytin")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "1 villa daha" }));
    expect(screen.getByRole("link", { name: "Villa Zeytin" }).getAttribute("href")).toBe(
      "/villalar/v3",
    );
    // WhatsApp yalnız ülke kodlu numarada.
    expect(
      screen.getAllByRole("link", { name: "WhatsApp" }).map((a) => a.getAttribute("href")),
    ).toEqual(["https://wa.me/905551112233"]);
    const search = screen.getByLabelText("Ara");
    fireEvent.change(search, { target: { value: "zeytin" } });
    fireEvent.keyDown(search, { key: "Enter" });
    await waitFor(() => expect(screen.queryByText("Mehmet Demir")).toBeNull());
    fireEvent.change(search, { target: { value: "" } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(await screen.findByText("Mehmet Demir")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /^IBAN yok/ }));
    await waitFor(() => expect(screen.queryByText("Ayşe Kaya")).toBeNull());
    expect(screen.getByText("Mehmet Demir")).toBeTruthy();
  });

  it("telefon düzeltmek IBAN açtırmaz ve IBAN'a dokunmaz; villası olan silinemez", async () => {
    const calls = api();
    renderAt("/sahipler");
    fireEvent.click(await screen.findByRole("button", { name: "Ayşe Kaya: düzenle" }));
    const dialog = await screen.findByRole("dialog", { name: "Ayşe Kaya" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Sil" }));
    const why = await screen.findByRole("dialog", { name: "Ayşe Kaya şu an silinemez" });
    fireEvent.click(within(why).getByRole("button", { name: "Tamam" }));
    const form = await screen.findByRole("dialog", { name: "Ayşe Kaya" });
    fireEvent.change(within(form).getByLabelText("Telefon"), {
      target: { value: "+905559998877" },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const body = calls.find((c) => c.method === "PUT")?.body as Record<string, unknown>;
    expect(body["phone"]).toBe("+905559998877");
    expect("iban" in body).toBe(false);
    expect(calls.some((c) => c.path === "/owners/o1" && c.method === "GET")).toBe(false);
  });
});

describe("paylaşım listeleri", () => {
  it("durum sekmeleri sayılarla, villa adları kartta; iptal yalnız etkin listede", async () => {
    mockApi({
      "GET /me": { body: me(P63) },
      "GET /villas/options": {
        body: { items: [{ id: "v1", realTitle: "Deniz Villa", title: null, isActive: true }] },
      },
      "GET /shared-lists": {
        body: {
          items: [
            {
              id: "l1",
              title: "Ahmet Bey",
              note: "Temmuz",
              villaIds: ["v1"],
              stay: { checkIn: "2030-07-10", checkOut: "2030-07-17", guests: 4 },
              expiresAt: null,
              revokedAt: null,
              createdAt: "2026-11-01T10:00:00Z",
            },
            {
              id: "l2",
              title: null,
              note: null,
              villaIds: ["v1"],
              expiresAt: null,
              revokedAt: "2026-11-02T10:00:00Z",
              createdAt: "2026-11-01T10:00:00Z",
            },
          ],
        },
      },
    });
    renderAt("/paylasim-listeleri?sekme=gonderilen");
    expect(await screen.findByText("Ahmet Bey")).toBeTruthy();
    expect(screen.getByText(/7 gece, 4 kişi/)).toBeTruthy();
    const tabs = screen.getByRole("tablist", { name: "Liste durumu" });
    expect(within(tabs).getByRole("tab", { name: /^Açık/ })).toBeTruthy();
    expect(await screen.findAllByText("Deniz Villa")).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "İptal et" })).toHaveLength(1);
    fireEvent.click(within(tabs).getByRole("tab", { name: /^İptal/ }));
    await waitFor(() => expect(screen.queryByText("Ahmet Bey")).toBeNull());
    expect(screen.getByText("Başlıksız liste")).toBeTruthy();
  });
});

/* ───────────── Fiyat dönemleri takvim katmanı (yalnız görsel bilgi) ───────────── */
describe("fiyat dönemi takviminde kayıtlı dönemler", () => {
  const PR = (id: string, a: string, b: string, nights: number, minor: number) => ({
    id,
    firstNight: a,
    lastNight: b,
    checkOut: b,
    nights,
    nightlyMinor: minor,
    currency: "TRY",
  });
  const overview = {
    prices: [
      PR("p1", "2027-01-01", "2027-01-10", 10, 900000),
      PR("p2", "2027-01-11", "2027-01-31", 21, 1200000),
    ],
    discounts: [
      {
        id: "d1",
        firstNight: "2027-01-20",
        lastNight: "2027-01-25",
        checkOut: "2027-01-26",
        nights: 6,
        kind: "percent",
        percentBp: 1000,
        fixedMinor: null,
        fixedCurrency: null,
      },
    ],
    coverage: { from: "2027-01-01", to: "2027-12-31", unpriced: [] },
  };
  const setup = () =>
    mockApi({
      ...base(),
      [`GET /villas/${ID}/prices`]: { body: overview },
      [`PUT /villas/${ID}/prices/p2`]: { body: overview },
      [`POST /villas/${ID}/prices`]: { status: 201, body: overview },
      [`POST /villas/${ID}/discounts`]: { status: 201, body: overview },
    });
  const dayBtn = (iso: string) =>
    document.querySelector<HTMLButtonElement>(`button[data-day="${iso}"]`)!;
  const cell = (iso: string) => dayBtn(iso).closest(".dp-cell")!;

  it("kartlar: her dönemin takvimdeki tonuyla aynı renk örneği (bitişik dönemler farklı ton)", async () => {
    setup();
    renderAt(`/villalar/${ID}?tab=fiyatlar`);
    await screen.findByText("Fiyat dönemleri");
    const sw = [...document.querySelectorAll('[aria-label$=". Dönem"] .pc-sw')].map(
      (e) => e.className,
    );
    expect(sw).toEqual(["pl-mark pc-sw pc-t0", "pl-mark pc-sw pc-t1"]);
    // İndirimler ve ek ücret grupları da aynı kart tasarımında.
    const disc = screen.getByRole("group", { name: "1. İndirim" });
    expect(within(disc).getByRole("button", { name: "1. indirimi sil" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Temizlik" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Havuz ısıtma" })).toBeTruthy();
  });

  it("düzenleme: kayıtlı dönemler, indirim ve düzenlenen dönemin eski tarihleri ayrı işaretli; yeni seçim karışmaz; kayıt isteği aynı", async () => {
    const calls = setup();
    renderAt(`/villalar/${ID}?tab=fiyatlar`);
    fireEvent.click(await screen.findByRole("button", { name: "2. dönemi düzenle" }));
    const dlg = await screen.findByRole("dialog", { name: "Fiyat dönemini düzenle" });
    const from = within(dlg).getByLabelText("İlk gece");
    from.focus();
    await waitFor(() => expect(from.getAttribute("aria-expanded")).toBe("true"));
    // renk açıklaması
    const legend = screen.getByRole("list", { name: "Renklerin anlamı" });
    for (const t of [
      "Fiyat dönemi",
      "İndirim / özel fiyat",
      "Düzenlenen dönem (kayıtlı tarihler)",
      "Yeni seçim",
      "Fiyatsız gün",
    ])
      expect(within(legend).getByText(t)).toBeTruthy();
    // düzenlenen dönem: turuncu (pc-edit), diğer dönem kendi tonunda, indirim ayrı çizgi, boş gün işaretsiz
    expect(dayBtn("2027-01-15").getAttribute("aria-label")).toContain(
      "düzenlenen dönem (kayıtlı tarihler) 11 Oca – 31 Oca 2027",
    );
    expect(cell("2027-01-15").querySelector(".pc-bar")!.className).toContain("pc-edit");
    expect(cell("2027-01-11").querySelector(".pc-bar")!.className).toContain("pc-s");
    expect(dayBtn("2027-01-05").getAttribute("aria-label")).toContain(
      "fiyat dönemi 1 Oca – 10 Oca 2027, ₺9.000,00 gecelik",
    );
    expect(cell("2027-01-05").querySelector(".pc-bar")!.className).toContain("pc-t0");
    expect(cell("2027-01-10").querySelector(".pc-bar")!.className).toContain("pc-e");
    expect(dayBtn("2027-01-22").getAttribute("aria-label")).toContain("%10 indirim");
    expect(cell("2027-01-22").querySelector(".pc-dbar")).toBeTruthy();
    expect(cell("2027-01-05").querySelector(".pc-dbar")).toBeNull();
    expect(dayBtn("2027-02-05").getAttribute("aria-label")).toContain("fiyat tanımlı değil");
    expect(cell("2027-02-05").querySelector(".dp-decor")).toBeNull();
    // üzerine gelince bilgi satırı
    fireEvent.mouseEnter(dayBtn("2027-01-22"));
    const info = document.querySelector(".dp-info")!.textContent!;
    expect(info).toContain("Düzenlenen dönem (kayıtlı): 11 Oca – 31 Oca 2027 (21 gece)");
    expect(info).toContain("₺12.000,00/gece");
    expect(info).toContain("İndirim %10 (20 Oca – 25 Oca 2027)");
    // yeni tarih: seçim bandı yeni aralıkta, eski tarihler hâlâ turuncu işaretli
    fireEvent.change(from, { target: { value: "15.01.2027" } });
    expect(dayBtn("2027-01-15").getAttribute("aria-pressed")).toBe("true");
    expect(cell("2027-01-12").className).not.toContain("in-band");
    expect(cell("2027-01-12").querySelector(".pc-bar")!.className).toContain("pc-edit");
    expect(within(dlg).getByText(/Kayıtlı: 11\.01\.2027 – 31\.01\.2027/)).toBeTruthy();
    expect(within(dlg).getByText(/Yeni: 15\.01\.2027/)).toBeTruthy();
    expect(within(dlg).queryByRole("status")).toBeNull(); // kendi dönemiyle çakışma sayılmaz
    // başka dönemle kesişince bilgilendirme (karar sunucuda; düzenlemede reddedilir)
    fireEvent.change(from, { target: { value: "05.01.2027" } });
    expect(within(dlg).getByRole("status").textContent).toMatch(
      /Bu tarihlerde zaten fiyat var, böyle kaydedilemez: 1 – 10 Ocak 2027/,
    );
    fireEvent.change(from, { target: { value: "15.01.2027" } });
    fireEvent.keyDown(from, { key: "Escape" });
    fireEvent.click(within(dlg).getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.path).toBe(`/villas/${ID}/prices/p2`);
    expect(put.body).toEqual({
      firstNight: "2027-01-15",
      lastNight: "2027-01-31",
      nightlyAmount: expect.anything(),
      currency: "TRY",
    });
  });

  it("yeni dönem: çakışma bilgisi seçili moda göre (Reddet / Üzerine yaz); istek gövdesi değişmez", async () => {
    const calls = setup();
    renderAt(`/villalar/${ID}?tab=fiyatlar`);
    fireEvent.click(await screen.findByRole("button", { name: "Dönem ekle" }));
    const dlg = await screen.findByRole("dialog", { name: "Fiyat dönemi ekle" });
    fireEvent.change(within(dlg).getByLabelText("İlk gece"), { target: { value: "08.01.2027" } });
    fireEvent.change(within(dlg).getByLabelText("Son gece"), { target: { value: "12.01.2027" } });
    expect(within(dlg).getByRole("status").textContent).toContain(
      "Bu tarihlerde zaten fiyat var, böyle kaydedilemez: 1 – 10 Ocak 2027, 11 – 31 Ocak 2027",
    );
    fireEvent.change(within(dlg).getByLabelText("Ne yapılsın?"), {
      target: { value: "overwrite" },
    });
    expect(within(dlg).getByRole("status").textContent).toContain(
      "Seçtiğiniz gecelerde yeni fiyat geçerli olur",
    );
    // yeni dönemde "düzenlenen" işareti yok
    within(dlg).getByLabelText("İlk gece").focus();
    await waitFor(() =>
      expect(screen.getByRole("list", { name: "Renklerin anlamı" })).toBeTruthy(),
    );
    expect(
      within(screen.getByRole("list", { name: "Renklerin anlamı" })).queryByText(/Düzenlenen/),
    ).toBeNull();
    expect(document.querySelector(".pc-bar.pc-edit")).toBeNull();
    fireEvent.keyDown(within(dlg).getByLabelText("İlk gece"), { key: "Escape" });
    fireEvent.change(within(dlg).getByLabelText("Gecelik tutar"), { target: { value: "5000" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({
      firstNight: "2027-01-08",
      lastNight: "2027-01-12",
      nightlyAmount: expect.anything(),
      currency: "TRY",
      mode: "overwrite",
    });
  });

  it("indirim: takvimde dönemler ve indirimler görünür; kayıtlı indirimle çakışma bilgisi", async () => {
    setup();
    renderAt(`/villalar/${ID}?tab=fiyatlar`);
    fireEvent.click(await screen.findByRole("button", { name: "İndirim ekle" }));
    const dlg = await screen.findByRole("dialog", { name: "İndirim / özel fiyat" });
    const from = within(dlg).getByLabelText("İlk gece");
    fireEvent.change(from, { target: { value: "24.01.2027" } });
    fireEvent.change(within(dlg).getByLabelText("Son gece"), { target: { value: "28.01.2027" } });
    expect(within(dlg).getByRole("status").textContent).toContain(
      "Bu tarihlerde zaten indirim var, böyle kaydedilemez. Önce onu silin: 20 – 25 Ocak 2027",
    );
    from.focus();
    await waitFor(() => expect(from.getAttribute("aria-expanded")).toBe("true"));
    expect(cell("2027-01-22").querySelector(".pc-dbar")).toBeTruthy();
    expect(cell("2027-01-22").querySelector(".pc-bar")!.className).toContain("pc-t1");
  });

  it("özel gecelik fiyat: para birimi seçilmez, tarihlerdeki fiyat döneminden gelir; para birimi gönderilmez", async () => {
    const gbp = {
      ...overview,
      prices: [
        PR("p1", "2027-01-01", "2027-01-10", 10, 900000),
        { ...PR("p2", "2027-01-11", "2027-01-31", 21, 1000000), currency: "GBP" },
      ],
      discounts: [],
    };
    const calls = mockApi({
      ...base(),
      [`GET /villas/${ID}/prices`]: { body: gbp },
      [`POST /villas/${ID}/discounts`]: { status: 201, body: gbp },
    });
    renderAt(`/villalar/${ID}?tab=fiyatlar`);
    fireEvent.click(await screen.findByRole("button", { name: "İndirim ekle" }));
    const dlg = await screen.findByRole("dialog", { name: "İndirim / özel fiyat" });
    fireEvent.change(within(dlg).getByLabelText(/^Tür/), { target: { value: "fixed" } });
    expect(within(dlg).queryByLabelText(/^Para birimi/)).toBeNull();
    // TRY ve GBP dönemlerine yayılan aralık: uyarı
    fireEvent.change(within(dlg).getByLabelText("İlk gece"), { target: { value: "09.01.2027" } });
    fireEvent.change(within(dlg).getByLabelText("Son gece"), { target: { value: "12.01.2027" } });
    expect(within(dlg).getByText(/TRY ve GBP fiyatlı dönemleri kapsıyor/)).toBeTruthy();
    // Yalnız GBP dönemi: tutar GBP
    fireEvent.change(within(dlg).getByLabelText("İlk gece"), { target: { value: "15.01.2027" } });
    fireEvent.change(within(dlg).getByLabelText("Son gece"), { target: { value: "18.01.2027" } });
    expect(within(dlg).getByLabelText(/^Gecelik tutar \(GBP\)/)).toBeTruthy();
    expect(
      within(dlg).getByText("Fiyat dönemi GBP olduğu için tutar GBP olarak kaydedilir."),
    ).toBeTruthy();
    fireEvent.change(within(dlg).getByLabelText(/^Gecelik tutar/), { target: { value: "8.500" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({
      firstNight: "2027-01-15",
      lastNight: "2027-01-18",
      kind: "fixed",
      fixedAmount: "8500",
    });
  });
});
