import type { TrackingCodes } from "./api.ts";
import { consentSignals, DEFAULT_SIGNALS, GTM_ID, type Consent } from "./consent.ts";
import type { TrackName } from "./track.ts";

/**
 * İZLEME ARAÇLARI (panel: Ayarlar › Analiz ve reklam). Analiz izniyle Google Analytics ve Microsoft Clarity,
 * pazarlama izniyle Google Ads, Meta Pixel ve TikTok Pixel; Google Tag Manager ikisinden biriyle yüklenir (içindeki
 * etiketler Consent Mode sinyalini okur). İzin verilmeden hiçbir betik ya da istek gitmez.
 */
const FORMATS = {
  gtmId: GTM_ID,
  ga4Id: /^G-[A-Z0-9]{6,14}$/,
  clarityId: /^[a-z0-9]{8,14}$/,
  googleAdsId: /^AW-\d{8,13}$/,
  metaPixelId: /^\d{13,18}$/,
  tiktokPixelId: /^[A-Z0-9]{18,24}$/,
} as const;
type ToolKey = keyof typeof FORMATS;
export type ToolIds = Partial<Record<ToolKey, string>> & { googleAdsLabel?: string };

/** Yalnız geçerli biçimdeki araç kodları; hiç yoksa null. */
export function toolIds(
  a: ({ gtmId?: string | null } & TrackingCodes) | undefined,
): ToolIds | null {
  if (!a) return null;
  const out: ToolIds = {};
  for (const k of Object.keys(FORMATS) as ToolKey[]) {
    const v = a[k];
    if (v && FORMATS[k].test(v)) out[k] = v;
  }
  if (Object.keys(out).length === 0) return null;
  if (out.googleAdsId && a.googleAdsLabel && /^[\w-]{10,40}$/.test(a.googleAdsLabel))
    out.googleAdsLabel = a.googleAdsLabel;
  return out;
}

/** Çerez penceresinde kategori altında yazan araç adları. */
export function toolNames(ids: ToolIds): { analytics: string[]; marketing: string[] } {
  const pick = (list: [ToolKey, string][]) => list.filter(([k]) => ids[k]).map(([, n]) => n);
  return {
    analytics: pick([
      ["ga4Id", "Google Analytics"],
      ["clarityId", "Microsoft Clarity"],
      ["gtmId", "Google Tag Manager"],
    ]),
    marketing: pick([
      ["googleAdsId", "Google Ads"],
      ["metaPixelId", "Meta Pixel"],
      ["tiktokPixelId", "TikTok Pixel"],
      ["gtmId", "Google Tag Manager"],
    ]),
  };
}

type Queue = ((...args: unknown[]) => void) & Record<string, unknown>;
type Win = Window & Record<string, unknown> & { dataLayer?: unknown[] };

const TIKTOK_METHODS =
  "page track identify instances debug on off once ready alias group enableCookie disableCookie holdConsent revokeConsent grantConsent".split(
    " ",
  );

function addScript(src: string) {
  const s = document.createElement("script");
  s.async = true;
  s.src = src;
  document.head.appendChild(s);
}

export function createTrackers(ids: ToolIds, win: Window = window) {
  const w = win as unknown as Win;
  const layer = (w.dataLayer ??= []) as unknown[];
  // Google etiketi komutları `arguments` nesnesi olarak bekler.
  function gtag(..._args: unknown[]) {
    // eslint-disable-next-line prefer-rest-params
    layer.push(arguments);
  }
  gtag("consent", "default", { ...DEFAULT_SIGNALS, wait_for_update: 500 });

  let now: Consent = { analytics: false, marketing: false };
  const loaded = new Set<string>();
  const once = (key: string, run: () => void) => {
    if (loaded.has(key)) return;
    loaded.add(key);
    run();
  };
  const call = (name: string, ...args: unknown[]) => (w[name] as Queue | undefined)?.(...args);

  const google = (id: string) => {
    once("gtag", () => {
      gtag("js", new Date());
      addScript(`https://www.googletagmanager.com/gtag/js?id=${id}`);
    });
    once(id, () => gtag("config", id));
  };
  const clarity = (id: string) => {
    once("clarity", () => {
      const q = function (...args: unknown[]) {
        ((q as unknown as { q?: unknown[] }).q ??= []).push(args);
      } as unknown as Queue;
      w["clarity"] ??= q;
      addScript(`https://www.clarity.ms/tag/${id}`);
    });
  };
  const meta = (id: string) => {
    once("meta", () => {
      if (!w["fbq"]) {
        const n = function (...args: unknown[]) {
          const m = n["callMethod"] as ((...a: unknown[]) => void) | undefined;
          if (m) m.apply(n, args);
          else (n["queue"] as unknown[]).push(args);
        } as Queue;
        Object.assign(n, { push: n, loaded: true, version: "2.0", queue: [] });
        w["fbq"] = n;
        w["_fbq"] ??= n;
        addScript("https://connect.facebook.net/en_US/fbevents.js");
      }
      // Meta'nın düğme ve form yazılarını kendiliğinden toplaması kapalı; yalnız aşağıdaki bildirimler gider.
      call("fbq", "set", "autoConfig", false, id);
      call("fbq", "init", id);
      call("fbq", "track", "PageView");
    });
  };
  const tiktok = (id: string) => {
    once("tiktok", () => {
      const ttq = (w["ttq"] ??= []) as unknown[] & Record<string, unknown>;
      w["TiktokAnalyticsObject"] = "ttq";
      const defer = (target: unknown[] & Record<string, unknown>, m: string) => {
        target[m] = (...args: unknown[]) => target.push([m, ...args]);
      };
      ttq["methods"] = TIKTOK_METHODS;
      for (const m of TIKTOK_METHODS) defer(ttq, m);
      const src = "https://analytics.tiktok.com/i18n/pixel/events.js";
      const own = Object.assign([] as unknown[], { _u: src }) as unknown as unknown[] &
        Record<string, unknown>;
      ttq["instance"] = (key: string) => {
        const e = ((ttq["_i"] as Record<string, unknown>)[key] ?? []) as unknown as unknown[] &
          Record<string, unknown>;
        for (const m of TIKTOK_METHODS) defer(e, m);
        return e;
      };
      ttq["_i"] = { [id]: own };
      ttq["_t"] = { [id]: Date.now() };
      ttq["_o"] = { [id]: {} };
      addScript(`${src}?sdkid=${id}&lib=ttq`);
      (ttq["page"] as () => void)();
    });
  };
  const tiktokCall = (method: string, ...args: unknown[]) =>
    ((w["ttq"] as Record<string, Queue> | undefined)?.[method] as Queue | undefined)?.(...args);

  return {
    /** İzin durumunu uygular: izin verilenler yüklenir, geri alınanlar susturulur. */
    apply(c: Consent) {
      now = { ...c };
      gtag("consent", "update", consentSignals(c));
      if (ids.ga4Id) w[`ga-disable-${ids.ga4Id}`] = !c.analytics;
      layer.push({
        event: "consent_update",
        consent_analytics: c.analytics,
        consent_marketing: c.marketing,
      });
      if (ids.gtmId && (c.analytics || c.marketing))
        once("gtm", () => {
          layer.push({ "gtm.start": Date.now(), event: "gtm.js" });
          addScript(`https://www.googletagmanager.com/gtm.js?id=${ids.gtmId}`);
        });
      if (ids.ga4Id && c.analytics) google(ids.ga4Id);
      if (ids.googleAdsId && c.marketing) google(ids.googleAdsId);
      if (ids.clarityId && c.analytics) clarity(ids.clarityId);
      if (loaded.has("clarity"))
        call("clarity", "consentv2", {
          ad_Storage: c.marketing ? "granted" : "denied",
          analytics_Storage: c.analytics ? "granted" : "denied",
        });
      if (loaded.has("meta")) call("fbq", "consent", c.marketing ? "grant" : "revoke");
      if (ids.metaPixelId && c.marketing) meta(ids.metaPixelId);
      if (loaded.has("tiktok")) tiktokCall(c.marketing ? "grantConsent" : "revokeConsent");
      if (ids.tiktokPixelId && c.marketing) tiktok(ids.tiktokPixelId);
    },
    /** İşlemi izinli araçlara bildirir; en az birine gittiyse true. Tutar TL kuruş gelir, lira gider. */
    event(name: TrackName, minor?: number): boolean {
      if (!now.analytics && !now.marketing) return false;
      const value = minor ? { value: minor / 100, currency: "TRY" } : {};
      const request = name === "reservation_request" || name === "offer_request";
      let sent = false;
      if (loaded.has("gtm")) {
        layer.push({ event: name, ...value });
        sent = true;
      }
      if (now.analytics && ids.ga4Id) {
        gtag("event", name, { ...value, send_to: ids.ga4Id });
        sent = true;
      }
      if (now.analytics && ids.clarityId) {
        call("clarity", "event", name);
        sent = true;
      }
      if (now.marketing && ids.googleAdsId && ids.googleAdsLabel && request) {
        gtag("event", "conversion", {
          ...value,
          send_to: `${ids.googleAdsId}/${ids.googleAdsLabel}`,
        });
        sent = true;
      }
      if (now.marketing && ids.metaPixelId) {
        call("fbq", "track", request ? "Lead" : "Contact", { ...value, content_name: name });
        sent = true;
      }
      if (now.marketing && ids.tiktokPixelId) {
        tiktokCall("track", request ? "SubmitForm" : "Contact", { ...value, content_name: name });
        sent = true;
      }
      return sent;
    },
  };
}
