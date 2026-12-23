import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeSwitcher } from "../src/components/theme-switcher.tsx";
import {
  __resetThemeForTests,
  initTheme,
  resolveTheme,
  setThemePref,
  syncThemeUser,
  THEME_LAST_KEY,
  themeKey,
} from "../src/lib/theme.ts";

/* T1 — Gece / Gündüz / Sistem tercihi: tarayıcıda, kullanıcıya özel saklanır; API'ye istek yok. */

type Listener = (e: { matches: boolean }) => void;
let systemDark = true;
let mqListeners: Listener[] = [];

function mockSystem() {
  mqListeners = [];
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      get matches() {
        return systemDark;
      },
      addEventListener: (_: string, l: Listener) => mqListeners.push(l),
      removeEventListener: () => undefined,
    })),
  );
}

const html = () => document.documentElement;

beforeEach(() => {
  localStorage.clear();
  systemDark = true;
  mockSystem();
  __resetThemeForTests();
  delete html().dataset["theme"];
  delete html().dataset["themePref"];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("tema tercihi", () => {
  it("kayıt yoksa varsayılan Gece uygulanır", () => {
    initTheme();
    expect(html().dataset["theme"]).toBe("dark");
    expect(html().dataset["themePref"]).toBe("dark");
  });

  it("son tercih açılışta uygulanır", () => {
    localStorage.setItem(THEME_LAST_KEY, "light");
    initTheme();
    expect(html().dataset["theme"]).toBe("light");
  });

  it("geçersiz kayıt yok sayılır", () => {
    localStorage.setItem(THEME_LAST_KEY, "pembe");
    initTheme();
    expect(html().dataset["theme"]).toBe("dark");
  });

  it("Sistem: işletim sistemi ayarını izler ve değişince günceller", () => {
    systemDark = false;
    expect(resolveTheme("system")).toBe("light");
    localStorage.setItem(THEME_LAST_KEY, "system");
    initTheme();
    expect(html().dataset["theme"]).toBe("light");
    systemDark = true;
    act(() => mqListeners.forEach((l) => l({ matches: true })));
    expect(html().dataset["theme"]).toBe("dark");
    expect(html().dataset["themePref"]).toBe("system");
  });

  it("kullanıcı seçimi hem kullanıcı anahtarına hem son tercihe yazılır", () => {
    initTheme();
    syncThemeUser("u-1");
    setThemePref("light");
    expect(localStorage.getItem(themeKey("u-1"))).toBe("light");
    expect(localStorage.getItem(THEME_LAST_KEY)).toBe("light");
    expect(html().dataset["theme"]).toBe("light");
  });

  it("her kullanıcı kendi tercihini görür (aynı tarayıcı)", () => {
    initTheme();
    syncThemeUser("u-1");
    setThemePref("light");
    syncThemeUser(null); // çıkış
    syncThemeUser("u-2"); // ikinci kullanıcı: kaydı yok → mevcut tercih ona yazılır
    expect(localStorage.getItem(themeKey("u-2"))).toBe("light");
    setThemePref("dark");
    syncThemeUser(null);
    syncThemeUser("u-1"); // ilk kullanıcı tekrar girer → kendi tercihi geri gelir
    expect(html().dataset["theme"]).toBe("light");
    expect(localStorage.getItem(THEME_LAST_KEY)).toBe("light");
    expect(localStorage.getItem(themeKey("u-2"))).toBe("dark");
  });

  it("depolama kapalıyken hata vermez, tercih oturumda geçerli kalır", () => {
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceeded");
    });
    initTheme();
    expect(() => setThemePref("light")).not.toThrow();
    expect(html().dataset["theme"]).toBe("light");
    spy.mockRestore();
  });

  it("kullanıcı değiştirince yumuşak geçiş sınıfı kısa süre eklenir", () => {
    vi.useFakeTimers();
    initTheme();
    setThemePref("light");
    expect(html().classList.contains("theme-transition")).toBe(true);
    vi.advanceTimersByTime(500);
    expect(html().classList.contains("theme-transition")).toBe(false);
    vi.useRealTimers();
  });
});

describe("ThemeSwitcher", () => {
  it("erişilebilir radyo grubu: üç seçenek, seçili olan işaretli", () => {
    initTheme();
    render(<ThemeSwitcher />);
    const group = screen.getByRole("radiogroup", { name: "Görünüm" });
    expect(group).toBeTruthy();
    const gece = screen.getByRole("radio", { name: "Gece" });
    expect(gece.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: "Gündüz" }).getAttribute("aria-checked")).toBe(
      "false",
    );
    expect(screen.getByRole("radio", { name: "Sistem" }).getAttribute("tabindex")).toBe("-1");
  });

  it("tıklama ve ok tuşlarıyla tema değişir", () => {
    initTheme();
    render(<ThemeSwitcher compact />);
    fireEvent.click(screen.getByRole("radio", { name: "Gündüz" }));
    expect(html().dataset["theme"]).toBe("light");
    fireEvent.keyDown(screen.getByRole("radio", { name: "Gündüz" }), { key: "ArrowRight" });
    expect(html().dataset["themePref"]).toBe("system");
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "Sistem" }));
    fireEvent.keyDown(screen.getByRole("radio", { name: "Sistem" }), { key: "ArrowRight" });
    expect(html().dataset["theme"]).toBe("dark");
    expect(localStorage.getItem(THEME_LAST_KEY)).toBe("dark");
  });
});

describe("theme-init.js (boyamadan önce)", () => {
  const src = readFileSync(resolve(__dirname, "../public/theme-init.js"), "utf8");
  const run = () => new Function(src)();

  it("theme.ts ile aynı kuralı uygular", () => {
    run();
    expect(html().getAttribute("data-theme")).toBe("dark");
    localStorage.setItem(THEME_LAST_KEY, "light");
    run();
    expect(html().getAttribute("data-theme")).toBe("light");
    localStorage.setItem(THEME_LAST_KEY, "system");
    systemDark = false;
    run();
    expect(html().getAttribute("data-theme")).toBe("light");
    expect(html().getAttribute("data-theme-pref")).toBe("system");
  });

  it("satır içi betik değil, ayrı dosya olarak yüklenir (CSP uyumu)", () => {
    const index = readFileSync(resolve(__dirname, "../index.html"), "utf8");
    expect(index).toContain('<script src="/theme-init.js"></script>');
    expect(index).not.toMatch(/<script>(?!<\/script>)/);
  });
});
