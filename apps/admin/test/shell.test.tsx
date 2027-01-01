import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { findActive, NAV } from "../src/components/layout.tsx";
import { ALL, me, mockApi, renderAt } from "./harness.tsx";

/* T2 — Kabuk: kenar menü, üst çubuk, marka, mobil çekmece. Menü içeriği ve izin süzmesi değişmedi. */

const empty = {
  "GET /reservations": { body: { items: [], total: 0 } },
  "GET /villas/options": { body: { items: [] } },
};

afterEach(() => {
  cleanup();
  document.documentElement.classList.remove("nav-locked");
});

describe("kabuk", () => {
  it("tüm izinlerle menü öğelerinin hepsi aynı adres ve adla görünür", async () => {
    const every = [...new Set([...ALL, ...NAV.flatMap((g) => g.items.flatMap((i) => i.perms))])];
    mockApi({ "GET /me": { body: me(every) }, ...empty });
    renderAt("/rezervasyonlar");
    const nav = await screen.findByRole("navigation", { name: "Ana menü" });
    const all = NAV.flatMap((g) => g.items);
    expect(all).toHaveLength(27);
    for (const i of all) {
      const link = within(nav).getByRole("link", { name: i.label });
      expect(link.getAttribute("href")).toBe(i.to);
    }
    for (const g of NAV) expect(within(nav).getByText(g.group)).toBeTruthy();
  });

  it("üst çubukta 'Siteyi görüntüle' yeni sekmede açılır; site adresi yoksa görünmez", async () => {
    mockApi({
      "GET /me": { body: { ...me(ALL), siteUrl: "https://villa.example.com" } },
      ...empty,
    });
    renderAt("/rezervasyonlar");
    const banner = await screen.findByRole("banner");
    const link = await within(banner).findByRole("link", { name: /Siteyi görüntüle/ });
    expect(link.getAttribute("href")).toBe("https://villa.example.com");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    cleanup();
    mockApi({ "GET /me": { body: { ...me(ALL), siteUrl: null } }, ...empty });
    renderAt("/rezervasyonlar");
    const banner2 = await screen.findByRole("banner");
    await within(banner2).findByText("Test Yönetici"); // /me yüklendi
    expect(within(banner2).queryByRole("link", { name: /Siteyi görüntüle/ })).toBeNull();
  });

  it("marka yalnız düz metin KALKAN DIGITAL ve panele gider", async () => {
    mockApi({ "GET /me": { body: me(ALL) }, ...empty });
    renderAt("/rezervasyonlar");
    const nav = await screen.findByRole("navigation", { name: "Ana menü" });
    const brand = within(nav).getByRole("link", { name: "KALKAN DIGITAL" });
    expect(brand.textContent).toBe("KALKAN DIGITAL");
    expect(brand.querySelector("svg, img")).toBeNull();
    expect(brand.getAttribute("href")).toBe("/");
  });

  it("aktif sayfa işaretli (aria-current) ve üst çubukta konum gösterilir", async () => {
    mockApi({ "GET /me": { body: me(ALL) }, ...empty });
    renderAt("/rezervasyonlar");
    const nav = await screen.findByRole("navigation", { name: "Ana menü" });
    const link = within(nav).getByRole("link", { name: "Rezervasyonlar" });
    expect(link.getAttribute("aria-current")).toBe("page");
    expect(link.className).toContain("active");
    expect(
      within(nav).getByRole("link", { name: "Panel" }).getAttribute("aria-current"),
    ).toBeNull();
    const banner = screen.getByRole("banner");
    expect(within(banner).getByText("Satış")).toBeTruthy();
    expect(within(banner).getByText("Rezervasyonlar")).toBeTruthy();
  });

  it("Satış açılır menüsü: başlık daraltılır/açılır, durum hatırlanır; Mesajlar dışarıda", async () => {
    localStorage.removeItem("nav-group:Satış");
    mockApi({ "GET /me": { body: me(ALL) }, ...empty, "GET /reports/dashboard": { body: {} } });
    renderAt("/");
    const nav = await screen.findByRole("navigation", { name: "Ana menü" });
    const head = within(nav).getByRole("button", { name: "Satış" });
    expect(head.getAttribute("aria-expanded")).toBe("true");
    const panel = document.getElementById(head.getAttribute("aria-controls")!)!;
    expect(
      within(panel)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual([
      "Rezervasyonlar",
      "Uygunluk Takvimi",
      "Takvim Kapatma Listesi",
      "WhatsApp Kapatmaları",
      "iCal Kayıtları",
      "Teklif Talepleri",
    ]);
    expect(within(panel).queryByRole("link", { name: "Mesajlar" })).toBeNull();
    expect(within(nav).getByRole("link", { name: "Mesajlar" })).toBeTruthy();
    fireEvent.click(head);
    expect(head.getAttribute("aria-expanded")).toBe("false");
    expect(panel.hidden).toBe(true);
    expect(localStorage.getItem("nav-group:Satış")).toBe("closed");
    fireEvent.click(head);
    expect(panel.hidden).toBe(false);
    localStorage.removeItem("nav-group:Satış");
    // Portföy de aynı şekilde açılıp kapanır.
    const portfolio = within(nav).getByRole("button", { name: "Portföy" });
    fireEvent.click(portfolio);
    expect(portfolio.getAttribute("aria-expanded")).toBe("false");
    expect(within(nav).queryByRole("link", { name: "Villalar" })).toBeNull();
    fireEvent.click(portfolio);
    expect(within(nav).getByRole("link", { name: "Villalar" })).toBeTruthy();
    localStorage.removeItem("nav-group:Portföy");
  });

  it("alt sayfada en uzun eşleşen menü öğesi seçilir", () => {
    expect(findActive("/")?.label).toBe("Panel");
    expect(findActive("/rezervasyonlar/abc/duzenle")?.label).toBe("Rezervasyonlar");
    expect(findActive("/icerik/blog-kategorileri")?.label).toBe("Blog kategorileri");
    expect(findActive("/icerik/blog/yeni")?.label).toBe("Blog yazıları");
    expect(findActive("/profil")).toBeNull();
  });

  it("izinsiz öğe ve boş grup menüde yer almaz", async () => {
    mockApi({ "GET /me": { body: me(["reservations.view"]) }, ...empty });
    renderAt("/rezervasyonlar");
    const nav = await screen.findByRole("navigation", { name: "Ana menü" });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual(["KALKAN DIGITAL", "Rezervasyonlar"]);
    expect(within(nav).queryByText("Portföy")).toBeNull();
  });

  it("kullanıcı adı profil bağlantısında; çıkış düğmesi erişilebilir", async () => {
    mockApi({ "GET /me": { body: me(ALL) }, ...empty });
    renderAt("/rezervasyonlar");
    const banner = await screen.findByRole("banner");
    const profile = await within(banner).findByRole("link", { name: /Test Yönetici/ });
    expect(profile.getAttribute("href")).toBe("/profil");
    expect(within(banner).getByRole("button", { name: "Çıkış" })).toBeTruthy();
    expect(within(banner).getByRole("radiogroup", { name: "Görünüm" })).toBeTruthy();
  });
});

describe("çıkış", () => {
  const routes = { "GET /me": { body: me(ALL) }, ...empty };
  it("Çıkış'a basınca sayfa yenilemeden giriş ekranı açılır", async () => {
    const calls = mockApi({ ...routes, "POST /auth/logout": { status: 204 } });
    const router = renderAt("/rezervasyonlar");
    fireEvent.click(await screen.findByRole("button", { name: "Çıkış" }));
    expect(await screen.findByLabelText(/^Şifre/)).toBeTruthy();
    expect(router.state.location.pathname).toBe("/giris");
    expect(screen.queryByRole("navigation", { name: "Ana menü" })).toBeNull();
    expect(calls.filter((c) => c.path === "/auth/logout")).toHaveLength(1);
  });

  it("sunucuya ulaşılamazsa çıkılmış gibi göstermez, uyarır", async () => {
    mockApi({ ...routes, "POST /auth/logout": { status: 500, body: {} } });
    const router = renderAt("/rezervasyonlar");
    fireEvent.click(await screen.findByRole("button", { name: "Çıkış" }));
    expect(await screen.findByText("Çıkış yapılamadı, tekrar deneyin.")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/rezervasyonlar");
  });
});

describe("mobil çekmece", () => {
  it("açılır, odak menüye geçer, kaydırma kilitlenir; Esc kapatır ve odağı geri verir", async () => {
    mockApi({ "GET /me": { body: me(ALL) }, ...empty });
    renderAt("/rezervasyonlar");
    const toggle = await screen.findByRole("button", { name: "Menüyü aç" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.getAttribute("aria-controls")).toBe("ana-menu");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.documentElement.classList.contains("nav-locked")).toBe(true);
    const nav = screen.getByRole("navigation", { name: "Ana menü" });
    await waitFor(() => expect(nav.contains(document.activeElement)).toBe(true));
    expect(document.activeElement?.textContent).toBe("Rezervasyonlar");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle);
    expect(document.documentElement.classList.contains("nav-locked")).toBe(false);
  });

  it("odak çekmece içinde döner (Tab / Shift+Tab)", async () => {
    mockApi({ "GET /me": { body: me(["reservations.view"]) }, ...empty });
    renderAt("/rezervasyonlar");
    fireEvent.click(await screen.findByRole("button", { name: "Menüyü aç" }));
    const nav = screen.getByRole("navigation", { name: "Ana menü" });
    const brand = within(nav).getByRole("link", { name: "KALKAN DIGITAL" });
    // Son odaklanabilir öğe: çekmecenin altındaki tema seçicinin seçili düğmesi.
    const last = within(nav).getByRole("radio", { name: "Gece" });
    last.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(brand);
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("menü bağlantısına tıklanınca sayfa değişir ve çekmece kapanır", async () => {
    mockApi({ "GET /me": { body: me(ALL) }, ...empty, "GET /reports/dashboard": { body: {} } });
    const router = renderAt("/rezervasyonlar");
    const toggle = await screen.findByRole("button", { name: "Menüyü aç" });
    fireEvent.click(toggle);
    const nav = screen.getByRole("navigation", { name: "Ana menü" });
    fireEvent.click(within(nav).getByRole("link", { name: "Uygunluk Takvimi" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/takvim"));
    await waitFor(() => expect(toggle.getAttribute("aria-expanded")).toBe("false"));
  });

  it("kapat düğmesi ve arka plan çekmeceyi kapatır", async () => {
    mockApi({ "GET /me": { body: me(ALL) }, ...empty });
    renderAt("/rezervasyonlar");
    const toggle = await screen.findByRole("button", { name: "Menüyü aç" });
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: "Menüyü kapat" }));
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    fireEvent.click(document.querySelector(".backdrop")!);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });
});
