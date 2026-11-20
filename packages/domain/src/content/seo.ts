/**
 * SEO yardımcıları (saf). Başlık ve açıklama uzunluk kuralları, hreflang listesi.
 */
export const SEO_LIMITS = { title: 60, description: 160 } as const;

/** "Sayfa başlığı | Site adı"; site adı boşsa veya başlık zaten içeriyorsa eklenmez. */
export function pageTitle(title: string, siteName: string | null | undefined): string {
  const t = title.trim();
  const s = siteName?.trim();
  if (!s || t.toLocaleLowerCase("tr").includes(s.toLocaleLowerCase("tr"))) return t;
  return `${t} | ${s}`;
}

/** Açıklamayı kelime sınırında kısaltır. */
export function clampDescription(
  text: string | null | undefined,
  max: number = SEO_LIMITS.description,
): string | null {
  if (!text) return null;
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t || null;
  return `${t.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

export interface Alternate {
  locale: string;
  path: string;
}

/**
 * hreflang bağlantıları: yalnız içeriğin gerçekten çevrildiği diller + x-default (varsayılan dil).
 * Varsayılan dilde çeviri yoksa x-default eklenmez.
 */
export function hreflangLinks(
  origin: string,
  alternates: readonly Alternate[],
  defaultLocale: string,
): { hreflang: string; href: string }[] {
  const out = alternates.map((a) => ({ hreflang: a.locale, href: `${origin}${a.path}` }));
  const def = alternates.find((a) => a.locale === defaultLocale);
  if (def) out.push({ hreflang: "x-default", href: `${origin}${def.path}` });
  return out;
}
