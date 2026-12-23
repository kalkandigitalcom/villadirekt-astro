/**
 * Arayüz simgeleri — satır içi SVG yolları (ikon kütüphanesi yok; Lucide tarzı, 24×24, `currentColor`).
 * Emoji ve metin karakteri (✓, ✦, ←, → …) yerine kullanılır: her cihazda aynı görünür.
 * Astro'da `components/Icon.astro`, adalarda `islands/Icon.tsx`, istemci betiğinde `iconSvg()` kullanılır.
 */
export const ICON_PATHS = {
  x: "M18 6 6 18M6 6l12 12",
  check: "M20 6 9 17l-5-5",
  sparkle:
    "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z",
  "arrow-left": "M19 12H5M12 19l-7-7 7-7",
  "arrow-right": "M5 12h14M12 5l7 7-7 7",
  "chevron-down": "M6 9l6 6 6-6",
  "chevron-left": "M15 18l-6-6 6-6",
  "chevron-right": "M9 18l6-6-6-6",
} as const;
export type IconName = keyof typeof ICON_PATHS;
export const FILLED_ICONS: readonly IconName[] = ["sparkle"];

/** İstemci betikleri için SVG metni (yalnız sabit yollar; kullanıcı verisi içermez). */
export function iconSvg(name: IconName, size = 16): string {
  const filled = FILLED_ICONS.includes(name);
  return `<svg class="ui-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${filled ? "currentColor" : "none"}" stroke="currentColor" stroke-width="${filled ? 1 : 2}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${ICON_PATHS[name]}"/></svg>`;
}
