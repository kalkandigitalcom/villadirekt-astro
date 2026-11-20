import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AppEnv } from "../http/context.ts";
import { AppError } from "../http/errors.ts";
import { randomToken, sha256Hex } from "../security/crypto.ts";

/**
 * GİRİŞ DOĞRULAMA ADIMI (şifre doğru, 2FA bekleniyor).
 * Şifre adımı oturum AÇMAZ; yalnız 10 dakikalık, tek kullanımlık bir doğrulama kaydı oluşturur
 * (Redis) ve kimliğini HttpOnly çerezde taşır. En fazla 5 hatalı kod denemesi; sonra kayıt silinir
 * ve şifre adımına dönülür. 2FA'sı kurulu olmayan kullanıcı yalnız 2FA kurulumu yapabilir.
 */
export const CHALLENGE_TTL_SECONDS = 600;
export const CHALLENGE_MAX_ATTEMPTS = 5;
const COOKIE = "villa_mfa";

export interface Challenge {
  userId: string;
  purpose: "totp" | "totp_setup";
  rememberMe: boolean;
  attempts: number;
  /** Kurulum sırasında üretilen secret (şifreli, base64); doğrulanana kadar veritabanına yazılmaz. */
  pendingSecret?: string;
}

const key = (token: string) => `mfa:${sha256Hex(token)}`;

export async function startChallenge(c: Context<AppEnv>, challenge: Challenge) {
  const token = randomToken();
  await c
    .get("services")
    .redis.set(key(token), JSON.stringify(challenge), "EX", CHALLENGE_TTL_SECONDS);
  setCookie(c, COOKIE, token, {
    prefix: "host",
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "Strict",
    maxAge: CHALLENGE_TTL_SECONDS,
  });
}

export async function readChallenge(
  c: Context<AppEnv>,
  purpose: Challenge["purpose"],
): Promise<{ token: string; challenge: Challenge }> {
  const token = getCookie(c, COOKIE, "host");
  const raw = token ? await c.get("services").redis.get(key(token)) : null;
  if (!token || !raw) throw expired();
  const challenge = JSON.parse(raw) as Challenge;
  if (challenge.purpose !== purpose) throw expired();
  return { token, challenge };
}

export async function saveChallenge(c: Context<AppEnv>, token: string, challenge: Challenge) {
  await c.get("services").redis.set(key(token), JSON.stringify(challenge), "KEEPTTL");
}

/** Hatalı deneme sayar; sınır aşılırsa kaydı siler. */
export async function failChallenge(c: Context<AppEnv>, token: string, challenge: Challenge) {
  const attempts = challenge.attempts + 1;
  if (attempts >= CHALLENGE_MAX_ATTEMPTS) await endChallenge(c, token);
  else await saveChallenge(c, token, { ...challenge, attempts });
  return CHALLENGE_MAX_ATTEMPTS - attempts;
}

export async function endChallenge(c: Context<AppEnv>, token: string) {
  await c.get("services").redis.del(key(token));
  deleteCookie(c, COOKIE, { prefix: "host", path: "/", secure: true });
}

function expired() {
  return new AppError("UNAUTHENTICATED", "Doğrulama süresi doldu. Lütfen yeniden giriş yapın.");
}
