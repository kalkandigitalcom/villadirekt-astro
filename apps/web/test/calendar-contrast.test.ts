// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Takvim gün durumlarının renkleri (global.css): seçili gün üzerine gelindiğinde açık zemine dönmemeli ve tüm
 * etkin durumlarda rakam WCAG 2.2 AA kontrastını (metin ≥ 4.5:1, odak halkası ≥ 3:1) sağlamalı. jsdom :hover
 * hesaplamadığı için kurallar stil dosyasından okunur.
 */
const css = readFileSync(new URL("../src/styles/global.css", import.meta.url), "utf8");

const vars = Object.fromEntries(
  [...css.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1]!, m[2]!.toLowerCase()]),
);

interface Decls {
  color?: string;
  background?: string;
  outline?: string;
  [property: string]: string | undefined;
}

/** Seçici listesi tam olarak `selector` olan kuralın bildirimleri. */
function rule(selector: string): Decls {
  const norm = (s: string) =>
    s.replace(/\s+/g, " ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").trim();
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const sels = m[1]!
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split(",")
      .map(norm);
    if (sels.includes(norm(selector)))
      return Object.fromEntries(
        m[2]!
          .split(";")
          .map((d) => d.split(":").map((x) => x.trim()))
          .filter((d) => d.length >= 2 && d[0])
          .map(([k, ...v]) => [k!, v.join(":")]),
      );
  }
  throw new Error(`Kural yok: ${selector}`);
}

const color = (value: string | undefined): string => {
  const v = (value ?? "").trim();
  const ref = /var\(--([a-z-]+)\)/.exec(v);
  const hex = ref ? vars[ref[1]!] : v;
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`Renk çözülemedi: ${value}`);
  return hex.toLowerCase();
};

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

describe("takvim gün renkleri", () => {
  const surface = color("var(--surface)");
  const text = color(rule(".cal-day").color);
  const selected = rule(".cal-day.check-in");
  const selectedHover = rule(".cal-day.check-in:hover");

  it("genel hover kuralı seçili ve aralık içi günleri kapsamaz (seçili gün açık zemine dönmez)", () => {
    expect(
      rule(
        '.cal-day:not([aria-disabled="true"]):not(.check-in):not(.check-out):not(.in-range):hover',
      ).background,
    ).toBeDefined();
    // eski, seçiliyi de ezen kural geri gelmemeli
    expect(css).not.toMatch(/\.cal-day:hover:not\(\[aria-disabled="true"\]\)\s*\{/);
    expect(rule(".cal-day.check-out:hover")).toEqual(selectedHover);
  });

  it("seçili gün: normal ve hover durumunda beyaz rakam ≥ 4.5:1; hover zemini koyulaşır", () => {
    const ink = color(selected.color);
    expect(contrast(ink, color(selected.background))).toBeGreaterThanOrEqual(4.5);
    expect(color(selectedHover.color)).toBe(ink);
    expect(contrast(ink, color(selectedHover.background))).toBeGreaterThanOrEqual(4.5);
    expect(luminance(color(selectedHover.background))).toBeLessThan(
      luminance(color(selected.background)),
    );
  });

  it("normal, hover, aralık içi ve aralık içi hover: koyu rakam ≥ 4.5:1", () => {
    const hover = rule(
      '.cal-day:not([aria-disabled="true"]):not(.check-in):not(.check-out):not(.in-range):hover',
    );
    for (const bg of [
      surface,
      color(hover.background),
      color(rule(".cal-day.in-range").background),
      color(rule('.cal-day.in-range:not([aria-disabled="true"]):hover').background),
    ])
      expect(contrast(text, bg), bg).toBeGreaterThanOrEqual(4.5);
  });

  it("odak halkası zemine karşı ≥ 3:1 ve seçili günde de görünür (dışarıda, 1px boşlukla)", () => {
    const focus = rule(".cal-day:focus-visible");
    const ring = color(focus.outline?.split(" ").pop());
    expect(contrast(ring, surface)).toBeGreaterThanOrEqual(3);
    expect(focus["outline-offset"]).toBe("1px");
  });

  it("dolu: sade düz zemin (tarama/çizgi deseni yok) + üstü çizili rakam ≥ 4.5:1; yalnız seçilemezken", () => {
    const booked = rule(
      '.cal-day.night-booked[aria-disabled="true"]:not(.check-out):not(.check-in):not(.split-in):not(.split-both)',
    );
    expect(booked.background).not.toMatch(/gradient/);
    expect(booked["text-decoration"]).toBe("line-through");
    expect(contrast(color(booked.color), color(booked.background))).toBeGreaterThanOrEqual(4.5);
    expect(css).not.toMatch(/night-booked[^{]*\{[^}]*repeating-linear-gradient/);
  });

  it("çapraz gün: sağ üstten sol alta keskin çizgi; rakam beyaz yarıda ≥ 4.5:1, kırmızı yarıda beyaz haleli; çizgi boş yarıya karşı ≥ 1.8:1", () => {
    const block = /\.cal-grid td \.cal-day\.split-out,[^{]*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(block).toMatch(/linear-gradient\(\s*to bottom right/);
    const tl = /--tl:\s*((?:#[0-9a-f]{6})|var\(--[a-z-]+\))/.exec(block)?.[1];
    const line = /calc\(50% - 0\.75px\),\s*((?:#[0-9a-f]{6})|var\(--[a-z-]+\)) calc/.exec(
      block,
    )?.[1];
    expect(color(tl)).toBe(color("var(--cal-busy-half)"));
    expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5);
    // Doygun kırmızı yarıda koyu rakam beyaz hale ile ayrışır.
    expect(css).toMatch(/\.split-both \.cal-num \{\s*text-shadow:\s*0 0 2px #fff/);
    expect(contrast(color(line), surface)).toBeGreaterThanOrEqual(1.8);
    expect(css).not.toMatch(/\.cal-tag/);
  });

  it("renk standardı: public 'Dolu' kırmızı (site sahibinin tercihi); belirteçler tek yerde tanımlı", () => {
    // Takvim bölümü yalnız merkezi --cal-* belirteçlerini kullanır (bağımsız sabit tanımı yok).
    for (const hex of ["#dc2626", "#e5383b", "#991b1b", "#d9d2c6"])
      expect(css.split(hex).length - 1, hex).toBe(1);
    const busy = color("var(--cal-busy)");
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(busy.slice(i, i + 2), 16));
    // Tam kırmızı: kırmızı kanal çok baskın (soluk pembe değil).
    expect(r!).toBeGreaterThan(200);
    expect(r!).toBeGreaterThan(g! + 120);
    expect(r!).toBeGreaterThan(b! + 120);
    expect(contrast(color("var(--cal-busy-ink)"), busy)).toBeGreaterThanOrEqual(4.5);
  });

  it("dolu dönemden sonraki gün fiyatsız olsa da çapraz (yarım kırmızı) çizilir", () => {
    const r = rule(".cal-grid td .cal-day.split-out.night-unpriced:not(.check-out):not(.check-in)");
    expect(r.background).toMatch(/linear-gradient\(\s*to bottom right,\s*var\(--tl\)/);
    expect(r["--br"]).toBe("#f6f4f0");
  });

  it("onay bekleyen gece sarı: koyu rakam ≥ 4.5:1; seçim görünümünü ezmez; çapraz yarıda sarı", () => {
    const r = rule(".cal-day.night-pending:not(.check-out):not(.check-in):not(.in-range)");
    const bg = color(r.background);
    const [red, green, blue] = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16));
    expect(red! > 200 && green! > 180 && blue! < 120).toBe(true); // sarı
    expect(contrast(text, bg)).toBeGreaterThanOrEqual(4.5);
    expect(css).toMatch(/\.split-both\.pm-pending \{\s*--br: var\(--cal-pending\)/);
    expect(css).toMatch(/\.split-both\.am-pending \{\s*--tl: var\(--cal-pending\)/);
  });

  it("diğer durumlar korunur: fiyatsız düz zemin, geçmiş soluk, aralık içi köşesiz", () => {
    expect(rule(".cal-day.night-unpriced:not(.check-out):not(.check-in)").background).toBe(
      "#f6f4f0",
    );
    expect(rule(".cal-day.past").color).toBe("#b7b2aa");
    expect(rule(".cal-day.in-range")["border-radius"]).toBe("0");
  });
});
