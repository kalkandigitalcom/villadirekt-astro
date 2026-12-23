import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ALL, me, mockApi, renderAt } from "./harness.tsx";

const asset = (url: string, w = 512, h = 512) => ({
  id: "00000000-0000-4000-8000-0000000000a1",
  status: "ready",
  url,
  width: w,
  height: h,
  variants: [],
});

/** Ayarlar → Logo ve simgeler; panel markası (logo + sekme simgesi). */
describe("Logo ve simgeler", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
    document.querySelectorAll("link[data-brand-icon]").forEach((el) => el.remove());
  });

  it("sekme site ve panel bölümlerini gösterir; panel logosu menüde, simge sekmede kullanılır", async () => {
    mockApi({
      "GET /me": { body: me([...ALL, "settings.view", "settings.update"]) },
      "GET /auth/branding": {
        body: {
          logo: { url: "https://media.test/panel-logo.webp", width: 640, height: 160 },
          logoLight: { url: "https://media.test/panel-siyah.webp", width: 640, height: 160 },
          icons: [
            { size: 32, url: "https://media.test/i32.webp" },
            { size: 512, url: "https://media.test/i512.webp" },
          ],
        },
      },
      "GET /settings/images": {
        body: {
          siteLogo: null,
          footerLogo: null,
          favicon: asset("https://media.test/fav.webp"),
          adminLogo: null,
          adminLogoLight: null,
          adminIcon: null,
          defaultOgImage: null,
          heroBackground: null,
          pageHeroBackground: null,
          watermarkLogo: null,
        },
      },
    });
    renderAt("/ayarlar?tab=logo");
    expect(await screen.findByText("Sitenin sekme simgesi (favicon)")).toBeTruthy();
    expect(screen.getByText("Panel logosu – siyah (açık tema)")).toBeTruthy();
    expect(screen.getByText("Panel logosu – beyaz (koyu tema)")).toBeTruthy();
    expect(screen.getByText("Panel sekme simgesi")).toBeTruthy();
    // Vitrin görselleri bu sekmede değil.
    expect(screen.queryByText("Anasayfa vitrin görseli")).toBeNull();
    await waitFor(() =>
      expect(document.querySelectorAll("img.brand-logo").length).toBeGreaterThan(0),
    );
    // Koyu temada beyaz, açık temada siyah logo (görünürlüğü CSS seçer).
    expect(document.querySelector(".brand-on-dark img")?.getAttribute("src")).toContain(
      "panel-logo",
    );
    expect(document.querySelector(".brand-on-light img")?.getAttribute("src")).toContain(
      "panel-siyah",
    );
    // Yalnız ≤192 boyutlar sekme simgesi olur.
    const links = [...document.querySelectorAll<HTMLLinkElement>("link[data-brand-icon]")];
    expect(links.map((l) => l.getAttribute("sizes"))).toEqual(["32x32"]);
  });

  it("yalnız beyaz logo varsa açık temada yazı marka gösterilir", async () => {
    mockApi({
      "GET /me": { body: me(ALL) },
      "GET /auth/branding": {
        body: {
          logo: { url: "https://media.test/beyaz.webp", width: 640, height: 160 },
          logoLight: null,
          icons: [],
        },
      },
    });
    renderAt("/");
    await waitFor(() => expect(document.querySelector(".brand-on-light")).toBeTruthy());
    expect(document.querySelector(".brand-on-light")?.textContent).toBe("KALKAN DIGITAL");
    expect(document.querySelector(".brand-on-light img")).toBeNull();
  });

  it("logo yüklenmemişse yazı marka kalır", async () => {
    mockApi({
      "GET /me": { body: me(ALL) },
      "GET /auth/branding": { body: { logo: null, icons: [] } },
    });
    renderAt("/");
    await waitFor(() => expect(screen.getAllByText("KALKAN DIGITAL").length).toBeGreaterThan(0));
    expect(document.querySelector("img.brand-logo")).toBeNull();
    expect(document.querySelector("link[data-brand-icon]")).toBeNull();
  });
});
