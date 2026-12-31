import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { me, mockApi, renderAt } from "./harness.tsx";

/* T7 — İçerik ekranlarının yeni düzeni (yalnız taklit API; kayıt/yayın gönderilmez). */

afterEach(() => cleanup());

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

describe("içerik listeleri", () => {
  it("sayfalar: durum sekmeleri sayılarla, adres ve dil çipleri", async () => {
    const calls = mockApi({
      "GET /me": { body: { ...me(), siteUrl: "https://site.example" } },
      ...locales,
      "GET /pages": {
        body: {
          items: [
            {
              id: "p1",
              title: "Hakkımızda",
              slug: "hakkimizda",
              isActive: true,
              noindex: true,
              updatedAt: "2026-11-20T10:00:00Z",
              locales: ["tr"],
              uses: ["menu", "privacy", "terms"],
            },
          ],
          total: 1,
        },
      },
    });
    renderAt("/icerik/sayfalar");
    expect(await screen.findByText("Hakkımızda")).toBeTruthy();
    const tabs = screen.getByRole("tablist", { name: "Durum" });
    for (const t of ["Tümü", "Yayında", "Taslak"])
      expect(within(tabs).getByRole("tab", { name: new RegExp(`^${t}`) })).toBeTruthy();
    expect(screen.getByText("/tr/hakkimizda", { exact: false })).toBeTruthy();
    // Eksik çeviri ve sayfanın görevi kartta görünür.
    expect(await screen.findByText("İngilizce yok")).toBeTruthy();
    const uses = within(screen.getByRole("list", { name: "Nerede kullanılıyor" }));
    expect(uses.getAllByRole("listitem").map((x) => x.textContent)).toEqual([
      "Menüde",
      "Rezervasyon formunda",
      "Google’da çıkmıyor",
    ]);
    expect(screen.getByRole("link", { name: "Sitede gör" }).getAttribute("href")).toBe(
      "https://site.example/tr/hakkimizda",
    );
    await waitFor(() =>
      expect(
        calls.filter((c) => c.path.startsWith("/pages?") && c.path.includes("limit=1")),
      ).toHaveLength(3),
    );
    fireEvent.click(within(tabs).getByRole("tab", { name: /^Taslak/ }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.path.includes("status=draft") && c.path.includes("limit=25")),
      ).toBe(true),
    );
  });

  it("blog: kategori düğmesi süzer; planlı yazı ne zaman çıkacağını söyler, siteye bağlantısı olmaz", async () => {
    const calls = mockApi({
      "GET /me": { body: me() },
      "GET /blog/categories": {
        body: {
          items: [
            {
              id: "c1",
              name: "Rehber",
              slug: "rehber",
              isActive: true,
              sortOrder: 0,
              postCount: 1,
            },
          ],
        },
      },
      "GET /blog/posts": {
        body: {
          items: [
            {
              id: "b1",
              title: "Gün batımı",
              isActive: true,
              publishedAt: "2099-01-01T10:00:00Z",
              updatedAt: "2026-11-20T10:00:00Z",
              categoryName: "Rehber",
              author: "Örnek Yazar",
              locales: ["tr"],
            },
          ],
          total: 1,
        },
      },
    });
    renderAt("/icerik/blog");
    expect(await screen.findByText("Gün batımı")).toBeTruthy();
    expect(screen.getByText("Planlı")).toBeTruthy();
    expect(screen.getByText("Örnek Yazar")).toBeTruthy();
    expect(screen.getByText(/Yayınlanacak: .*2099/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Sitede gör" })).toBeNull();
    const chips = within(screen.getByRole("group", { name: "Kategori" }));
    fireEvent.click(chips.getByRole("button", { name: /^Rehber/ }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.path.startsWith("/blog/posts?") && c.path.includes("categoryId=c1")),
      ).toBe(true),
    );
    expect(screen.getByRole("link", { name: "Yeni yazı" })).toBeTruthy();
  });

  it("blog kategorileri: özet ve kartlar; düzenle/sil korunur", async () => {
    const calls = mockApi({
      "GET /me": { body: me() },
      "PUT /blog/categories/order": { body: { ok: true } },
      "POST /blog/categories/*/publish": { body: { ok: true } },
      "DELETE /blog/categories/*": { status: 204, body: null },
      "GET /blog/categories": {
        body: {
          items: [
            {
              id: "c1",
              name: "Rehber",
              slug: "rehber",
              isActive: true,
              sortOrder: 0,
              postCount: 3,
            },
            { id: "c2", name: "Etkinlik", slug: null, isActive: false, sortOrder: 1, postCount: 0 },
          ],
        },
      },
    });
    renderAt("/icerik/blog-kategorileri");
    const row = (await screen.findByText("Rehber")).closest("li")!;
    expect(within(row).getByRole("link", { name: "3 yazı" }).getAttribute("href")).toBe(
      "/icerik/blog?categoryId=c1",
    );
    fireEvent.click(screen.getByRole("button", { name: "Yayına al" }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === "/blog/categories/c2/publish")?.body).toEqual({
        isActive: true,
      }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Etkinlik: yukarı taşı" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ ids: ["c2", "c1"] }),
    );
    fireEvent.click(within(row).getByRole("button", { name: "Sil" }));
    const ask = await screen.findByRole("dialog", { name: "Rehber silinsin mi?" });
    expect(within(ask).getByText(/3 yazı silinmez/)).toBeTruthy();
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(within(ask).getByRole("button", { name: "Kategoriyi sil" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
  });
});

describe("içerik düzenleyici", () => {
  it("yan panelde yayın durumu, Google önizlemesi, çıkış uyarısı; alttaki kaydet aynı formu gönderir", async () => {
    const calls = mockApi({
      "GET /me": { body: me() },
      ...locales,
      "PUT /pages/*": { body: {} },
      "GET /pages/p1": {
        body: {
          id: "p1",
          isActive: true,
          noindex: false,
          uses: ["privacy"],
          coverAssetId: null,
          cover: null,
          updatedAt: "2026-11-20T10:00:00.000Z",
          translations: [
            {
              locale: "tr",
              title: "Koşullar",
              slug: "kosullar",
              excerpt: "Kısa özet",
              body: null,
              seoTitle: null,
              seoDescription: null,
            },
          ],
        },
      },
    });
    renderAt("/icerik/sayfalar/p1");
    const preview = await screen.findByLabelText("Arama sonucu önizlemesi");
    expect(within(preview).getByText("Koşullar")).toBeTruthy();
    expect(within(preview).getByText("Kısa özet")).toBeTruthy();
    expect(within(preview).getByText("/tr/kosullar", { exact: false })).toBeTruthy();
    expect(screen.getByText("Sitede açık, Google’da çıkabilir.")).toBeTruthy();
    expect(screen.queryByText("Kaydedilmemiş değişiklikler var.")).toBeNull();
    fireEvent.click(screen.getByLabelText("Google’da çıkmasın"));
    expect(screen.getByText("Sitede açık, Google’da çıkmaz.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Adresi ve metni değiştir" }));
    fireEvent.change(screen.getByLabelText("Google başlığı"), {
      target: { value: "x".repeat(65) },
    });
    expect(screen.getByText("65/60").className).toContain("is-over");
    // Rezervasyon formunun metni kapatılırken sonucu söylenir.
    fireEvent.click(screen.getByLabelText("Yayında"));
    expect(screen.getByRole("alert").textContent).toContain("rezervasyon talebi alınmaz");
    // Kaydetmeden çıkarken sorulur.
    fireEvent.click(screen.getAllByRole("link", { name: "Sayfalar" })[0]!);
    fireEvent.click(await screen.findByRole("button", { name: "Burada kal" }));
    fireEvent.click(await screen.findByRole("button", { name: "Değişiklikleri kaydet" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PUT")?.body).toMatchObject({
        isActive: false,
        noindex: true,
      }),
    );
  });
});

describe("menü", () => {
  it("sitedeki menü önizlenir; açık olduğu hâlde görünmeyen öğe nedenini söyler; gizleme geri alınır", async () => {
    const calls = mockApi({
      "GET /me": { body: me() },
      ...locales,
      "POST /menu/*/publish": { body: { ok: true } },
      "GET /menu": {
        body: {
          site: [
            { locale: "tr", items: [{ id: "m1", name: "Biz", children: [] }] },
            { locale: "en", items: [] },
          ],
          items: [
            {
              id: "m1",
              parentId: null,
              sourceType: "page",
              sourceId: "p1",
              sourceTitle: "Hakkımızda",
              href: null,
              isActive: true,
              translations: [
                { locale: "tr", name: "Biz" },
                { locale: "en", name: "Us" },
              ],
              children: [],
            },
            {
              id: "m2",
              parentId: null,
              sourceType: "custom",
              sourceId: null,
              sourceTitle: null,
              href: "https://x.test",
              isActive: false,
              translations: [
                { locale: "tr", name: "Kampanya" },
                { locale: "en", name: "Deal" },
              ],
              children: [],
            },
          ],
        },
      },
    });
    renderAt("/icerik/menu");
    const preview = await screen.findByLabelText("Site menüsü önizlemesi");
    expect(within(preview).getAllByText("Biz").length).toBeGreaterThan(0);
    expect(within(preview).queryByText("Kampanya")).toBeNull();
    expect(screen.getByText("Yazı sayfası: Hakkımızda")).toBeTruthy();
    expect(screen.getByText("Bağlantı: https://x.test")).toBeTruthy();
    // m1 İngilizce adı olduğu hâlde orada yok; m2 zaten gizli, uyarı gerekmez.
    expect(screen.getAllByText(/sitede görünmüyor/).map((x) => x.textContent)).toEqual([
      "İngilizce sitede görünmüyor: bağlı olduğu kayıt yayında değil veya bu dilde yazılmamış.",
    ]);
    fireEvent.click(within(preview).getByRole("button", { name: "İngilizce" }));
    expect(within(preview).getByText("Bu dilde görünen başlık yok.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Açık" }));
    fireEvent.click(await screen.findByRole("button", { name: "Geri al" }));
    await waitFor(() =>
      expect(calls.filter((c) => c.method === "POST").map((c) => [c.path, c.body])).toEqual([
        ["/menu/m1/publish", { isActive: false }],
        ["/menu/m1/publish", { isActive: true }],
      ]),
    );
  });

  it("yeni başlık: hazır ekran seçilince adlar dolar, adres dil öneksiz gider", async () => {
    const calls = mockApi({
      "GET /me": { body: me() },
      ...locales,
      "GET /menu": { body: { items: [], site: [] } },
      "GET /pages": { body: { items: [], total: 0 } },
      "GET /regions": { body: [] },
      "GET /villa-types": { body: [] },
      "GET /blog/categories": { body: { items: [] } },
      "POST /menu": { status: 201, body: { items: [] } },
    });
    renderAt("/icerik/menu");
    fireEvent.click(await screen.findByRole("button", { name: "Başlık ekle" }));
    const save = (await screen.findByRole("button", { name: "Kaydet" })) as HTMLButtonElement;
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.change(screen.getByLabelText("Hazır ekran"), { target: { value: "contact" } });
    fireEvent.change(screen.getByLabelText(/İngilizce/), { target: { value: "Write to us" } });
    // Başka ekran seçilince yalnız elle değiştirilmeyen ad yenilenir.
    fireEvent.change(screen.getByLabelText("Hazır ekran"), { target: { value: "offer_request" } });
    fireEvent.click(save);
    await waitFor(() =>
      expect(calls.find((c) => c.method === "POST")?.body).toEqual({
        parentId: null,
        sourceType: "custom",
        sourceId: null,
        href: "/teklif-al",
        isActive: true,
        translations: [
          { locale: "tr", name: "Teklif al" },
          { locale: "en", name: "Write to us" },
        ],
      }),
    );
  });
});
