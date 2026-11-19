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
