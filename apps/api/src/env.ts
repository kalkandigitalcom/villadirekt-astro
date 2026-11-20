import { z } from "zod";

/**
 * Ortam değişkenleri uygulama AÇILIRKEN doğrulanır. Eksik ya da hatalı bir
 * değer varsa süreç hiç başlamaz (fail-fast) — üretimde yarım yapılandırmayla
 * çalışan, "open mode"a düşen bir servis olmaz.
 *
 * Yeni bir ortam değişkeni eklendiğinde: buraya + .env.example'a eklenir.
 */
const EnvSchema = z.object({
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
  DATA_ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, "base64").length === 32, "base64 kodlu 32 bayt olmalı"),
  /** API bir reverse proxy arkasındaysa istemci IP'si `X-Real-IP` başlığından okunur. */
  TRUST_PROXY: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  /** 2FA uygulamasında görünen ad. */
  TOTP_ISSUER: z.string().min(1).max(40).default("Villa Yönetim"),
});

export type Env = z.infer<typeof EnvSchema>;

export class EnvError extends Error {
  override readonly name = "EnvError";
}

export function loadEnv(source: Record<string, string | undefined>): Env {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`);
    throw new EnvError(`Geçersiz ortam yapılandırması:\n${lines.join("\n")}`);
  }
  return result.data;
}
