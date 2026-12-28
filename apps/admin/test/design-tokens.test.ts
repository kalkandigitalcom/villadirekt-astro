import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * T1 — Renk belirteçleri her iki temada WCAG AA kontrastını sağlar.
 * Belirteçler doğrudan tokens.css'ten okunur; palet değişirse test kendiliğinden yeniden denetler.
 */
const css = readFileSync(resolve(__dirname, "../src/design/tokens.css"), "utf8");

function block(selectorStart: string): Record<string, string> {
  const i = css.indexOf(selectorStart);
  if (i < 0) throw new Error(`blok yok: ${selectorStart}`);
  const body = css.slice(css.indexOf("{", i) + 1, css.indexOf("}", i));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/(--kd-[\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]!] = m[2]!;
  return out;
}

const THEMES = {
  dark: block(':root,\n:root[data-theme="dark"]'),
  light: block(':root[data-theme="light"]'),
};

function lum(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = c.map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)) as [
    number,
    number,
    number,
  ];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

/** [ön plan, arka plan, en düşük oran] */
const PAIRS: [string, string, number][] = [
  ["--kd-text", "--kd-bg", 4.5],
  ["--kd-text", "--kd-panel-solid", 4.5],
  ["--kd-muted", "--kd-bg", 4.5],
  ["--kd-muted", "--kd-panel-solid", 4.5],
  ["--kd-faint", "--kd-bg", 4.5],
  ["--kd-faint", "--kd-panel-solid", 4.5],
  ["--kd-blue-text", "--kd-bg", 4.5],
  ["--kd-blue-text", "--kd-panel-solid", 4.5],
  ["--kd-ok", "--kd-panel-solid", 4.5],
  ["--kd-warn", "--kd-panel-solid", 4.5],
  ["--kd-danger", "--kd-panel-solid", 4.5],
  ["--kd-ok", "--kd-bg", 4.5],
  ["--kd-warn", "--kd-bg", 4.5],
  ["--kd-danger", "--kd-bg", 4.5],
  ["--kd-chip-owner", "--kd-panel-solid", 4.5],
  ["--kd-chip-external", "--kd-panel-solid", 4.5],
  ["--kd-on-accent", "--kd-accent-bg", 4.5],
  ["--kd-on-accent", "--kd-accent-bg-2", 4.5],
  ["--kd-on-accent", "--kd-danger-bg", 4.5],
  // Odak halkası ve kenar dışı arayüz öğeleri: 3:1 (WCAG 1.4.11)
  ["--kd-focus", "--kd-bg", 3],
  ["--kd-focus", "--kd-panel-solid", 3],
];

describe.each(Object.entries(THEMES))("%s tema kontrastı", (name, t) => {
  it("tüm belirteçler tanımlı", () => {
    for (const [fg, bg] of PAIRS) {
      expect(t[fg], `${name} ${fg}`).toMatch(/^#/);
      expect(t[bg], `${name} ${bg}`).toMatch(/^#/);
    }
  });
  it.each(PAIRS)("%s / %s ≥ %s", (fg, bg, min) => {
    expect(ratio(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(min);
  });
});

describe("takvim renk standardı (tokens.css --kd-cal-*)", () => {
  const shared = block("/* ── Takvim renk standardı");
  const pct = (t: Record<string, string>) => {
    const m = new RegExp(`--kd-cal-tint:\\s*(\\d+)%`).exec(
      css.slice(
        css.indexOf(t === THEMES.dark ? ":root,\n:root[data-theme" : ':root[data-theme="light"]'),
      ),
    );
    return Number(m?.[1]) / 100;
  };
  const mix = (a: string, b: string, p: number) =>
    "#" +
    [1, 3, 5]
      .map((i) =>
        Math.round(parseInt(a.slice(i, i + 2), 16) * p + parseInt(b.slice(i, i + 2), 16) * (1 - p))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("");
  const KINDS = ["confirmed", "pending", "owner", "external"] as const;

  it("çip yazısı zeminine ≥4.5:1 (beyaz; bekleyende koyu)", () => {
    for (const k of KINDS) {
      const ink = k === "pending" ? shared["--kd-cal-pending-ink"] : shared["--kd-cal-chip-ink"];
      expect(ratio(ink!, shared[`--kd-cal-${k}-chip`]!), k).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(Object.entries(THEMES))(
    "%s: gece zemininde rakam ≥4.5:1; işaret rengi yüzeye ≥3:1 (sarı hariç)",
    (_n, t) => {
      const p = pct(t);
      expect(p).toBeGreaterThan(0.2);
      for (const k of KINDS) {
        const tint = mix(t[`--kd-cal-${k}`]!, t["--kd-cal-tint-base"]!, p);
        expect(ratio(t["--kd-text"]!, tint), `${k} ${tint}`).toBeGreaterThanOrEqual(4.5);
        if (k !== "pending" || t === THEMES.dark)
          expect(ratio(t[`--kd-cal-${k}`]!, t["--kd-panel-solid"]!), k).toBeGreaterThanOrEqual(3);
      }
    },
  );

  it("türler doğru renk ailesinde: onaylı yeşil, bekleyen sarı, elle kapatma kırmızı, iCal mavi", () => {
    const hue = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [
        number,
        number,
        number,
      ];
      const mx = Math.max(r, g, b),
        mn = Math.min(r, g, b),
        d = mx - mn;
      const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      return (h * 60 + 360) % 360;
    };
    const range: Record<(typeof KINDS)[number], [number, number]> = {
      confirmed: [120, 165],
      pending: [40, 60],
      owner: [0, 15],
      external: [195, 215],
    };
    for (const t of [...Object.values(THEMES), shared])
      for (const k of KINDS) {
        const v = t[`--kd-cal-${k}`] ?? t[`--kd-cal-${k}-chip`];
        if (!v) continue;
        const h = hue(v);
        expect(h >= range[k][0] && h <= range[k][1], `${k} ${v} ${h}`).toBe(true);
      }
  });

  it("takvim stilleri renk sabiti yazmaz; çip, örnek ve gece zemini belirteçten gelir", () => {
    const styles = readFileSync(resolve(__dirname, "../src/styles.css"), "utf8");
    for (const old of ["#2457e6", "#8a5a00", "#6d4fd6", "#52627f", "#b07a12"])
      expect(styles.includes(old), old).toBe(false);
    for (const cls of ["sw-confirmed", "sw-owner", "kind-pill.sw-owner"])
      expect(styles).toMatch(new RegExp(`\\.${cls} \\{[^}]*var\\(--kd-cal-`));
    expect(styles).toMatch(/--night-confirmed: var\(--kd-cal-confirmed-tint\)/);
  });

  it("ay dışı gün stili doluluk rengini ezmez (gri zemin yalnız boş gecede; opaklıkla soldurma yok)", () => {
    const styles = readFileSync(resolve(__dirname, "../src/styles.css"), "utf8").replace(
      /\/\*[\s\S]*?\*\//g,
      "",
    );
    const rules = [...styles.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) =>
      /\.cal-day\.out\b/.test(m[1]!),
    );
    expect(rules.length).toBeGreaterThan(0);
    for (const [, sel, body] of rules) {
      if (/background/.test(body!)) expect(sel, sel).toMatch(/\.night-free:not\(\.split\)/);
      if (/opacity/.test(body!)) expect(body).toMatch(/opacity:\s*1;/);
      if (/[^-]color:/.test(body!)) expect(sel, sel).toMatch(/\.night-free/);
    }
  });

  it("takvimde yatay kayıt şeridi yok; hücre zemini ve çapraz bölünme çizgisi korunur", () => {
    const styles = readFileSync(resolve(__dirname, "../src/styles.css"), "utf8");
    expect(styles).not.toMatch(/\.cal-chip/);
    expect(styles).not.toMatch(/\.chip-(reservation|owner|external|conflict)/);
    expect(styles).toMatch(
      /\.cal-day\.split \{\s*background: linear-gradient\(\s*to bottom right,[^}]*--occ-line/,
    );
    expect(styles).toMatch(/\.cal-day\.night-owner \{\s*background: var\(--night-owner\)/);
    // Hücrenin tamamı tıklanır (görünmez düğme) — panel erişimi korunur.
    expect(styles).toMatch(/\.cal-hit \{[^}]*position: absolute;[^}]*background: transparent;/);
  });
});

describe("panel markası", () => {
  it("panel Kalkan Digital renklerini taşır; VillaDirekt sitesinin sarı ve mavileri kullanılmaz", () => {
    const dir = resolve(__dirname, "../src");
    const site = /#(f7d513|3590cb|17699f|0f2f4a)\b/i;
    const bad = readdirSync(dir)
      .filter((f) => f.endsWith(".css"))
      .filter((f) => site.test(readFileSync(resolve(dir, f), "utf8")));
    expect(bad).toEqual([]);
  });
});
