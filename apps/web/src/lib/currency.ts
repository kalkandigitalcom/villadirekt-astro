/**
 * Site geneli görüntüleme para birimi (TL / EUR / USD / GBP).
 *
 * Tutarlar sunucuda TL olarak üretilir (rezervasyon, teklif ve ödeme her zaman TL); ziyaretçi başka para birimi
 * seçerse sayfadaki tutarlar tarayıcıda güncel kurla çevrilip yuvarlanır. Seçim tarayıcıda saklanır
 * (localStorage + çerez) ve tüm sayfalara uygulanır. JS yoksa TL görünür.
 *
 * Ana para birimi (Ayarlar → Genel, `site.defaultCurrency`): sayfa sunucuda bu para biriminde yazılır ve ziyaretçi
 * bir seçim yapmadıysa tarayıcıda da bu kalır. Kuru tanımsızsa TL gösterilir (`resolveDisplay`).
 *
 * Sunucu tarafı işaretleme: TL tutarını gösteren öğe `data-try="<kuruş>"` taşır (yalnız tutar metni içerir).
 * Başka para birimindeki tutar `data-minor` + `data-cur` taşır. React adaları `useCurrency` ile aynı seçimi izler.
 */
export const CURRENCIES = ["TRY", "EUR", "USD", "GBP"] as const;
export type DisplayCurrency = (typeof CURRENCIES)[number];
/** 1 birim yabancı para = kaç TL (sitenin kur tablosu). */
export type Rates = Partial<Record<Exclude<DisplayCurrency, "TRY">, number>>;

export const CURRENCY_EVENT = "villa:currency";
const STORAGE_KEY = "villa-currency";

export const isCurrency = (v: unknown): v is DisplayCurrency =>
  typeof v === "string" && (CURRENCIES as readonly string[]).includes(v);

/** Kuru tanımlı (seçilebilir) para birimleri; TL her zaman. */
export function availableCurrencies(rates: Rates): DisplayCurrency[] {
  return CURRENCIES.filter((c) => c === "TRY" || (rates[c] ?? 0) > 0);
}

/** Ana para birimi: kuru tanımlıysa kendisi, değilse TL. */
export function resolveDisplay(preferred: unknown, rates: Rates): DisplayCurrency {
  return isCurrency(preferred) && availableCurrencies(rates).includes(preferred)
    ? preferred
    : "TRY";
}

/** Sunucu çıktısında kullanılan gösterim: para birimi + kur tablosu (Astro.locals.display). */
export interface Display {
  cur: DisplayCurrency;
  rates: Rates;
}

/** TL kuruş tutarını sitenin gösterim para biriminde biçimler (sunucu çıktısı; gösterim yoksa TL). */
export function formatPrice(minor: number, localeTag: string, display?: Display): string {
  return formatDisplay(minor, "TRY", display?.cur ?? "TRY", display?.rates ?? {}, localeTag);
}

/** `minor` (kuruş/sent) tutarı `from` para biriminden `to` para birimine çevirir; kur yoksa null. */
export function convertMinor(
  minor: number,
  from: string,
  to: DisplayCurrency,
  rates: Rates,
): number | null {
  const tl = (c: string) => (c === "TRY" ? 1 : (rates as Record<string, number | undefined>)[c]);
  const a = tl(from);
  const b = tl(to);
  if (!a || !b) return null;
  return (minor * a) / b;
}

const formatters = new Map<string, Intl.NumberFormat>();
export function formatIn(minor: number, cur: string, localeTag: string): string {
  const key = `${localeTag}:${cur}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat(localeTag, {
      style: "currency",
      currency: cur,
      currencyDisplay: "narrowSymbol",
      maximumFractionDigits: 0,
      minimumFractionDigits: 0,
    });
    formatters.set(key, f);
  }
  return f.format(Math.round(minor / 100));
}

/** Tutarı seçili para biriminde biçimler; kur yoksa kendi para biriminde bırakır. */
export function formatDisplay(
  minor: number,
  from: string,
  cur: DisplayCurrency,
  rates: Rates,
  localeTag: string,
): string {
  const v = convertMinor(minor, from, cur, rates);
  return v === null ? formatIn(minor, from, localeTag) : formatIn(v, cur, localeTag);
}

/* ---------------- Tarayıcı ---------------- */

/** Sayfanın kur tablosu ve dil etiketi (`<html data-rates data-ltag>`). */
export function pageRates(): { rates: Rates; tag: string; base: DisplayCurrency } {
  if (typeof document === "undefined") return { rates: {}, tag: "tr-TR", base: "TRY" };
  const el = document.documentElement;
  let rates: Rates;
  try {
    rates = JSON.parse(el.dataset["rates"] ?? "{}") as Rates;
  } catch {
    rates = {};
  }
  return {
    rates,
    tag: el.dataset["ltag"] ?? "tr-TR",
    base: resolveDisplay(el.dataset["dcur"], rates),
  };
}

export function storedCurrency(rates: Rates): DisplayCurrency {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (isCurrency(v) && availableCurrencies(rates).includes(v)) return v;
  } catch {
    /* depolama kapalı */
  }
  // Ziyaretçi seçim yapmadı: sitenin ana para birimi (sayfa da bununla yazıldı).
  return typeof document === "undefined"
    ? "TRY"
    : resolveDisplay(document.documentElement.dataset["dcur"], rates);
}

export function setCurrency(cur: DisplayCurrency): void {
  try {
    localStorage.setItem(STORAGE_KEY, cur);
  } catch {
    /* depolama kapalı */
  }
  document.cookie = `currency=${cur}; path=/; max-age=31536000; samesite=lax`;
  window.dispatchEvent(new CustomEvent(CURRENCY_EVENT, { detail: cur }));
}

/** Sunucuda işaretlenmiş tutarları (`data-try`, `data-minor`+`data-cur`) seçili para birimine çevirir. */
export function convertMarked(root: ParentNode, cur: DisplayCurrency, rates: Rates, tag: string) {
  for (const el of root.querySelectorAll<HTMLElement>("[data-try]")) {
    el.textContent = formatDisplay(Number(el.dataset["try"]), "TRY", cur, rates, tag);
  }
  for (const el of root.querySelectorAll<HTMLElement>("[data-minor][data-cur]")) {
    el.textContent = formatDisplay(
      Number(el.dataset["minor"]),
      el.dataset["cur"] ?? "TRY",
      cur,
      rates,
      tag,
    );
  }
  for (const el of root.querySelectorAll<HTMLElement>("[data-cur-note]")) el.hidden = cur === "TRY";
}
