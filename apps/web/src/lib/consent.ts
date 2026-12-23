/**
 * ÇEREZ İZNİ (KVKK / Google Consent Mode v2). Site yalnız zorunlu tercih kayıtlarını kendisi tutar (dil, para
 * birimi, favoriler, bu izin kaydı). Analiz ve pazarlama çerezleri yalnız Google Tag Manager üzerinden gelir;
 * GTM, ziyaretçi bu iki kategoriden en az birine izin vermeden yüklenmez. İzin durumu Consent Mode v2 sinyalleriyle
 * GTM'ye iletilir (varsayılan: reddedildi).
 *
 * Kayıt: localStorage `villa-consent` → { v, analytics, marketing, at }. Sürüm değişirse veya 12 ay geçerse
 * yeniden sorulur.
 */
export const CONSENT_KEY = "villa-consent";
export const CONSENT_VERSION = 1;
export const CONSENT_MAX_AGE_DAYS = 365;
export const GTM_ID = /^GTM-[A-Z0-9]{4,15}$/;

export interface Consent {
  analytics: boolean;
  marketing: boolean;
}
interface Stored extends Consent {
  v: number;
  at: string;
}

/** Kayıtlı izni okur; bozuk, eski sürüm veya süresi dolmuşsa null (yeniden sorulur). */
export function parseConsent(raw: string | null, now = new Date()): Consent | null {
  if (!raw) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object") return null;
  const s = v as Partial<Stored>;
  if (
    s.v !== CONSENT_VERSION ||
    typeof s.analytics !== "boolean" ||
    typeof s.marketing !== "boolean"
  )
    return null;
  const at = Date.parse(String(s.at));
  if (!Number.isFinite(at) || at > now.getTime() + 86_400_000) return null;
  if (now.getTime() - at > CONSENT_MAX_AGE_DAYS * 86_400_000) return null;
  return { analytics: s.analytics, marketing: s.marketing };
}

export function serializeConsent(c: Consent, now = new Date()): string {
  const s: Stored = {
    v: CONSENT_VERSION,
    analytics: c.analytics,
    marketing: c.marketing,
    at: now.toISOString(),
  };
  return JSON.stringify(s);
}

type Signal = "granted" | "denied";
/** Google Consent Mode v2 sinyalleri. */
export function consentSignals(c: Consent): Record<string, Signal> {
  const g = (b: boolean): Signal => (b ? "granted" : "denied");
  return {
    analytics_storage: g(c.analytics),
    ad_storage: g(c.marketing),
    ad_user_data: g(c.marketing),
    ad_personalization: g(c.marketing),
  };
}

export const DEFAULT_SIGNALS: Record<string, Signal> = {
  ...consentSignals({ analytics: false, marketing: false }),
  functionality_storage: "granted",
  security_storage: "granted",
};

/**
 * İzin verilmeyen kategorinin bilinen çerezleri: analiz (Google Analytics: _ga, _ga_*, _gid, _gat*) ve
 * pazarlama (Google Ads: _gcl_*, Meta: _fbp, _fbc). İzin geri alınınca silinir.
 */
export function trackingCookieNames(all: string[], c: Consent): string[] {
  return all.filter(
    (n) =>
      (!c.analytics && /^(_ga($|_)|_gid$|_gat)/.test(n)) ||
      (!c.marketing && /^(_gcl_|_fbp$|_fbc$)/.test(n)),
  );
}

export function readConsent(): Consent | null {
  try {
    return parseConsent(localStorage.getItem(CONSENT_KEY));
  } catch {
    return null;
  }
}

export function writeConsent(c: Consent): void {
  try {
    localStorage.setItem(CONSENT_KEY, serializeConsent(c));
  } catch {
    /* depolama kapalı: seçim yalnız bu sayfa için geçerli */
  }
}

/** İzin verilmeyen kategorilerin çerezlerini bu alan adından ve üst alan adlarından siler. */
export function clearTrackingCookies(c: Consent): void {
  const names = trackingCookieNames(
    document.cookie.split(";").map((x) => x.split("=")[0]?.trim() ?? ""),
    c,
  );
  const parts = location.hostname.split(".");
  const domains = ["", ...parts.slice(0, -1).map((_, i) => `.${parts.slice(i).join(".")}`)];
  for (const n of names)
    for (const d of domains)
      document.cookie = `${n}=; Max-Age=0; path=/${d ? `; domain=${d}` : ""}`;
}
