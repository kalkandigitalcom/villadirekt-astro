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
    mockApi({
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
              postCount: 3,
            },
            { id: "c2", name: "Etkinlik", slug: null, isActive: false, sortOrder: 1, postCount: 0 },
          ],
        },
      },
    });
    renderAt("/icerik/blog-kategorileri");
    expect(await screen.findByText("Rehber")).toBeTruthy();
    expect(screen.getByText("Toplam yazı")).toBeTruthy();
    expect(screen.getByText("Pasif")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Düzenle" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Sil" })).toHaveLength(2);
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
  it("kaynak türü çipi ve sitede görünüm önizlemesi (pasif öğe önizlemede yok)", async () => {
    mockApi({
      "GET /me": { body: me() },
      "GET /menu": {
        body: {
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
    expect(screen.getByText("Sayfa")).toBeTruthy();
    expect(screen.getByText("Bağlantı")).toBeTruthy();
    expect(screen.getByText("https://x.test")).toBeTruthy();
  });
});
