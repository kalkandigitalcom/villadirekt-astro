import { z } from "zod";
import { SiteSettingsSchema } from "./settings.ts";

/**
 * Analiz, reklam ve site doğrulama kodları (Ayarlar › Analiz ve reklam). Alana yalnız kod ya da aracın verdiği kod
 * parçasının tamamı yapıştırılabilir: içinden kod alınır, gerisi atılır. Sitede yalnız bu biçime uyan değer kullanılır
 * (betiğe güvenle yerleşir).
 */
interface TrackingField {
  /** Kaydedilen biçim. */
  format: RegExp;
  /** Yapıştırılan metinden kodu bulan kalıplar (ilk yakalama grubu). */
  find: RegExp[];
  upper?: boolean;
  error: string;
}
export const TRACKING_FIELDS = {
  ga4Id: {
    format: /^G-[A-Z0-9]{6,14}$/,
    find: [/\b(G-[A-Z0-9]{6,14})\b/i],
    upper: true,
    error: "Geçerli bir ölçüm kimliği girin (ör. G-ABC123DEF4)",
  },
  clarityId: {
    format: /^[a-z0-9]{8,14}$/,
    find: [
      /"script"\s*,\s*"([a-z0-9]{8,14})"/,
      /clarity\.ms\/tag\/([a-z0-9]{8,14})/,
      /^([a-z0-9]{8,14})$/,
    ],
    error: "Geçerli bir Clarity proje kodu girin (ör. abcd1234ef)",
  },
  metaPixelId: {
    format: /^\d{13,18}$/,
    find: [/(?:^|\D)(\d{13,18})(?:\D|$)/],
    error: "Geçerli bir Pixel numarası girin (13–18 rakam)",
  },
  googleAdsId: {
    format: /^AW-\d{8,13}$/,
    find: [/\b(AW-\d{8,13})\b/i],
    upper: true,
    error: "Geçerli bir Google Ads kimliği girin (ör. AW-123456789)",
  },
  googleAdsLabel: {
    format: /^[\w-]{10,40}$/,
    find: [/AW-\d+\/([\w-]{10,40})/i, /^([\w-]{10,40})$/],
    error: "Geçerli bir dönüşüm etiketi girin (ör. AbC-D_efG-h12_34-567)",
  },
  tiktokPixelId: {
    format: /^[A-Z0-9]{18,24}$/,
    find: [/ttq\.load\(\s*['"]([A-Z0-9]{18,24})['"]/i, /^([A-Z0-9]{18,24})$/i],
    upper: true,
    error: "Geçerli bir TikTok Pixel kodu girin (18–24 harf ve rakam)",
  },
  googleVerification: {
    format: /^[\w-]{20,100}$/,
    find: [
      /content=["']([\w-]{20,100})["']/i,
      /google-site-verification[=:]\s*([\w-]{20,100})/i,
      /^([\w-]{20,100})$/,
    ],
    error: "Search Console'un verdiği meta etiketini ya da içindeki kodu girin",
  },
  metaVerification: {
    format: /^[a-z0-9]{20,64}$/,
    find: [
      /content=["']([a-z0-9]{20,64})["']/i,
      /facebook-domain-verification=([a-z0-9]{20,64})/i,
      /^([a-z0-9]{20,64})$/i,
    ],
    error: "Meta'nın verdiği meta etiketini ya da içindeki kodu girin",
  },
} as const satisfies Record<string, TrackingField>;
export type TrackingKey = keyof typeof TRACKING_FIELDS;
export const TRACKING_KEYS = Object.keys(TRACKING_FIELDS) as TrackingKey[];
export type TrackingCodes = Partial<Record<TrackingKey, string | null>>;

/** Yazılan ya da yapıştırılan metinden kod; boşsa null, bulunamazsa undefined. */
export function trackingCode(key: TrackingKey, raw: string): string | null | undefined {
  const f: TrackingField = TRACKING_FIELDS[key];
  const text = raw.trim();
  if (!text) return null;
  for (const re of f.find) {
    const hit = re.exec(text)?.[1];
    if (!hit) continue;
    const code = f.upper ? hit.toUpperCase() : hit;
    if (f.format.test(code)) return code;
  }
  return undefined;
}

/** Kayıttaki değerlerden yalnız biçime uyanlar (public yanıt). */
export function cleanTracking(raw: unknown): Record<TrackingKey, string | null> {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(
    TRACKING_KEYS.map((k) => {
      const v = o[k];
      return [k, typeof v === "string" && TRACKING_FIELDS[k].format.test(v) ? v : null];
    }),
  ) as Record<TrackingKey, string | null>;
}

const field = (key: TrackingKey) =>
  z
    .string()
    .max(6000)
    .nullable()
    .default(null)
    .transform((v, ctx) => {
      const code = trackingCode(key, v ?? "");
      if (code !== undefined) return code;
      ctx.addIssue({ code: "custom", message: TRACKING_FIELDS[key].error });
      return z.NEVER;
    });

/** PUT /settings/tracking */
export const TrackingSettingsSchema = z.object({
  expectedUpdatedAt: SiteSettingsSchema.shape.expectedUpdatedAt,
  gtmContainerId: SiteSettingsSchema.shape.gtmContainerId,
  cookiePageId: SiteSettingsSchema.shape.cookiePageId,
  tracking: z.object({
    ga4Id: field("ga4Id"),
    clarityId: field("clarityId"),
    metaPixelId: field("metaPixelId"),
    googleAdsId: field("googleAdsId"),
    googleAdsLabel: field("googleAdsLabel"),
    tiktokPixelId: field("tiktokPixelId"),
    googleVerification: field("googleVerification"),
    metaVerification: field("metaVerification"),
  }),
});
