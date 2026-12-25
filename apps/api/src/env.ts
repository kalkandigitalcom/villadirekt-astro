import { z } from "zod";

/**
 * Ortam değişkenleri uygulama AÇILIRKEN doğrulanır. Eksik ya da hatalı bir
 * değer varsa süreç hiç başlamaz (fail-fast) — üretimde yarım yapılandırmayla
 * çalışan, "open mode"a düşen bir servis olmaz.
 *
 * Yeni bir ortam değişkeni eklendiğinde: buraya + .env.example'a eklenir.
 */
const key32 = z
  .string()
  .refine((v) => Buffer.from(v, "base64").length === 32, "base64 kodlu 32 bayt olmalı");

const encryptionFields = {
  DATA_ENCRYPTION_KEY: key32,
  /** Geçerli anahtarın kimliği (1–255). Anahtar değişiminde artırılır; bkz. docs/sifreleme-anahtari.md. */
  DATA_ENCRYPTION_KEY_ID: z.coerce.number().int().min(1).max(255).default(1),
  /** Önceki anahtarlar (yalnız okuma): "1:base64,2:base64". Yeniden şifreleme bitince kaldırılır. */
  DATA_ENCRYPTION_PREVIOUS_KEYS: z
    .string()
    .default("")
    .transform((v, ctx) => {
      const entries: { id: number; key: Buffer }[] = [];
      for (const part of v
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean)) {
        const [id, key] = part.split(":");
        const buffer = Buffer.from(key ?? "", "base64");
        if (
          !/^\d{1,3}$/.test(id ?? "") ||
          Number(id) < 1 ||
          Number(id) > 255 ||
          buffer.length !== 32
        ) {
          ctx.addIssue({
            code: "custom",
            message: "Biçim: kimlik:base64anahtar (32 bayt), virgülle ayrılmış",
          });
          return z.NEVER;
        }
        entries.push({ id: Number(id), key: buffer });
      }
      return entries;
    }),
};

/** Yalnız şifreleme anahtarları (yönetim komutları için). */
export const EncryptionEnvSchema = z.object(encryptionFields);

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    HOST: z.string().default("0.0.0.0"),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    APP_VERSION: z.string().default("dev"),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    /** Redis zorunlu: oturum doğrulama adımı, yetki önbelleği ve hız sınırı. Yoksa API açılmaz (GVN-01). */
    REDIS_URL: z.url({ protocol: /^rediss?$/ }),
    /** Admin panelinin origin'i (ör. https://admin.alanadi.com). CSRF kontrolü ve e-posta bağlantıları. */
    ADMIN_ORIGIN: z.url({ protocol: /^https?$/ }).transform((v) => new URL(v).origin),
    /** Uygulama seviyesinde şifreleme anahtarı: base64, 32 bayt (`openssl rand -base64 32`). */
    ...encryptionFields,
    /**
     * Görsel deposu: r2 (üretim), local (yerel geliştirme; diskte kalıcı) veya memory (yalnız otomatik testler;
     * tarayıcı yükleyemez).
     */
    STORAGE_DRIVER: z.enum(["r2", "local", "memory"]).default("r2"),
    /** Yerel depo klasörü (STORAGE_DRIVER=local). Varsayılan: depo kökünde `var/storage` (git dışı). */
    LOCAL_STORAGE_DIR: z.string().min(1).optional(),
    R2_ACCOUNT_ID: z.string().min(1).optional(),
    R2_ACCESS_KEY_ID: z.string().min(1).optional(),
    R2_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    /** İşlenmiş görseller (CDN üzerinden herkese açık). */
    R2_PUBLIC_BUCKET: z.string().min(1).optional(),
    /** Ham yüklemeler ve orijinaller (herkese kapalı). */
    R2_PRIVATE_BUCKET: z.string().min(1).optional(),
    MEDIA_PUBLIC_BASE_URL: z.url({ protocol: /^https?$/ }).optional(),
    /** API bir reverse proxy arkasındaysa istemci IP'si `X-Real-IP` başlığından okunur. */
    TRUST_PROXY: z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
    /** 2FA uygulamasında görünen ad. */
    TOTP_ISSUER: z.string().min(1).max(40).default("Villa Yönetim"),
    /**
     * Paneldeki konum haritasının uydu görünümü için ArcGIS anahtarı (isteğe bağlı; ücretsiz ArcGIS hesabıyla
     * alınır). Tarayıcıya gider; ArcGIS'te yalnız panel adresine ve basemap hizmetine kısıtlanmalı.
     */
    ARCGIS_API_KEY: z.string().trim().min(10).max(500).optional(),
    /**
     * Fiyat listesinin fotoğrafını okumak için Google Gemini anahtarı (isteğe bağlı; Google AI Studio'dan
     * ücretsiz alınır). Sunucudan çıkmaz; boşsa "Fotoğraf ekle" düğmesi görünmez.
     */
    GEMINI_API_KEY: z
      .string()
      .trim()
      .max(500)
      .optional()
      .transform((v) => v || undefined),
    /**
     * Herkese açık Google Drive klasörlerini okumak için API anahtarı (isteğe bağlı, ücretsiz; Google Cloud'da
     * yalnız Drive API'ye kısıtlanmalı). Sunucudan çıkmaz; boşsa Drive'dan fotoğraf aktarma çalışmaz.
     */
    GOOGLE_DRIVE_API_KEY: z
      .string()
      .trim()
      .max(500)
      .optional()
      .transform((v) => v || undefined),
    /** Public sitenin origin'i (misafire giden rezervasyon/voucher bağlantıları). */
    PUBLIC_SITE_ORIGIN: z
      .url({ protocol: /^https?$/ })
      .transform((v) => new URL(v).origin)
      .optional(),
    /** API'nin internete açık origin'i (iCal dışa aktarma bağlantıları). */
    PUBLIC_API_ORIGIN: z
      .url({ protocol: /^https$/ })
      .transform((v) => new URL(v).origin)
      .optional(),
    /**
     * Mail taşıyıcısı: resend (üretim), memory (yalnız geliştirme/test) veya paused (mail sağlayıcısı
     * henüz yok: mailler kuyrukta "bekliyor" kalır, gönderilmez; resend'e geçilince sırayla gider).
     */
    MAIL_DRIVER: z.enum(["resend", "memory", "paused"]).default("resend"),
    RESEND_API_KEY: z
      .string()
      .regex(/^re_[A-Za-z0-9_]{8,}$/, "Resend anahtarı biçimi geçersiz")
      .optional(),
    /** Gönderen adres/ad (site ayarlarında tanımlıysa o önceliklidir). */
    MAIL_FROM: z.email().optional(),
    MAIL_FROM_NAME: z.string().max(80).optional(),
    /** Yeni talep/mesaj bildirimlerinin gideceği adresler (virgülle). Boşsa site iletişim e-postası. */
    MAIL_ADMIN_NOTIFY_TO: z
      .string()
      .default("")
      .transform((v, ctx) => {
        const list = v
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean);
        for (const e of list)
          if (!z.email().safeParse(e).success) {
            ctx.addIssue({ code: "custom", message: `Geçersiz e-posta: ${e}` });
            return z.NEVER;
          }
        return list;
      }),
    /** API sürecinde mail kuyruğunu sürekli gönder (birden çok kopya güvenli: SKIP LOCKED). */
    MAIL_WORKER_ENABLED: z
      .enum(["true", "false"])
      .default("true")
      .transform((v) => v === "true"),
  })
  .superRefine((env, ctx) => {
    if (env.STORAGE_DRIVER === "memory" && env.NODE_ENV === "production")
      ctx.addIssue({
        code: "custom",
        path: ["STORAGE_DRIVER"],
        message: "Üretimde bellek deposu kullanılamaz",
      });
    if (env.STORAGE_DRIVER === "local" && env.NODE_ENV === "production")
      ctx.addIssue({
        code: "custom",
        path: ["STORAGE_DRIVER"],
        message: "Üretimde yerel dosya deposu kullanılamaz (yalnız R2)",
      });
    if (env.STORAGE_DRIVER === "local" && !env.MEDIA_PUBLIC_BASE_URL && !env.PUBLIC_SITE_ORIGIN)
      ctx.addIssue({
        code: "custom",
        path: ["PUBLIC_SITE_ORIGIN"],
        message:
          "Yerel depo görsel adresi için PUBLIC_SITE_ORIGIN veya MEDIA_PUBLIC_BASE_URL gerekli",
      });
    if (env.STORAGE_DRIVER === "r2")
      for (const key of [
        "R2_ACCOUNT_ID",
        "R2_ACCESS_KEY_ID",
        "R2_SECRET_ACCESS_KEY",
        "R2_PUBLIC_BUCKET",
        "R2_PRIVATE_BUCKET",
        "MEDIA_PUBLIC_BASE_URL",
      ] as const)
        if (!env[key])
          ctx.addIssue({ code: "custom", path: [key], message: "R2 deposu için zorunlu" });
    if (env.R2_PUBLIC_BUCKET && env.R2_PUBLIC_BUCKET === env.R2_PRIVATE_BUCKET)
      ctx.addIssue({
        code: "custom",
        path: ["R2_PRIVATE_BUCKET"],
        message: "Herkese açık ve özel kova farklı olmalı",
      });
    if (env.MAIL_DRIVER === "memory" && env.NODE_ENV === "production")
      ctx.addIssue({
        code: "custom",
        path: ["MAIL_DRIVER"],
        message: "Üretimde bellek mail taşıyıcısı kullanılamaz",
      });
    if (env.MAIL_DRIVER === "resend" && !env.RESEND_API_KEY)
      ctx.addIssue({
        code: "custom",
        path: ["RESEND_API_KEY"],
        message: "Resend taşıyıcısı için zorunlu",
      });
    if (env.DATA_ENCRYPTION_PREVIOUS_KEYS.some((k) => k.id === env.DATA_ENCRYPTION_KEY_ID))
      ctx.addIssue({
        code: "custom",
        path: ["DATA_ENCRYPTION_PREVIOUS_KEYS"],
        message: "Önceki anahtar kimliği geçerli anahtarla aynı olamaz",
      });
  });

export type Env = z.infer<typeof EnvSchema>;

export class EnvError extends Error {
  override readonly name = "EnvError";
}

export function loadEnv(source: Record<string, string | undefined>): Env {
  // Compose'taki `${X:-}` boş metin üretir: boş değer "tanımsız" sayılır (varsayılan/opsiyonel işlesin).
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ""));
  const result = EnvSchema.safeParse(cleaned);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`);
    throw new EnvError(`Geçersiz ortam yapılandırması:\n${lines.join("\n")}`);
  }
  return result.data;
}
