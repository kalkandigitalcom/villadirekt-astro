import type { Redis } from "ioredis";
import { AppError } from "../http/errors.ts";

/**
 * Sabit pencereli sayaç (Redis, atomik Lua). Redis erişilemezse istek REDDEDİLİR:
 * hız sınırı hiçbir koşulda "açık moda" düşmez (eski sistemde düşüyordu; GVN-01).
 */
const SCRIPT = `
local c = redis.call('INCR', KEYS[1])
if c == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return {c, redis.call('TTL', KEYS[1])}`;

export interface Limit {
  key: string;
  max: number;
  windowSeconds: number;
}

export async function consume(redis: Redis, limit: Limit): Promise<void> {
  let result: [number, number];
  try {
    result = (await redis.eval(SCRIPT, 1, `rl:${limit.key}`, limit.windowSeconds)) as [
      number,
      number,
    ];
  } catch {
    throw new AppError("INTERNAL", "Servis geçici olarak kullanılamıyor.");
  }
  if (result[0] > limit.max) throw new RateLimited(Math.max(result[1], 1));
}

export class RateLimited extends AppError {
  constructor(readonly retryAfterSeconds: number) {
    super("RATE_LIMITED", "Çok fazla deneme yapıldı. Lütfen biraz sonra tekrar deneyin.");
    this.headers["Retry-After"] = String(retryAfterSeconds);
  }
}

export const LIMITS = {
  loginPerEmail: (email: string): Limit => ({
    key: `login:e:${email}`,
    max: 10,
    windowSeconds: 900,
  }),
  loginPerIp: (ip: string): Limit => ({ key: `login:ip:${ip}`, max: 30, windowSeconds: 900 }),
  /** 2FA kurulumu (henüz kalıcı kilit yok). Kurulu 2FA'da hatalar veritabanında sayılır: 5 hata → 15 dk kilit. */
  totpSetupPerUser: (userId: string): Limit => ({
    key: `totp:setup:${userId}`,
    max: 10,
    windowSeconds: 900,
  }),
  resetPerEmail: (email: string): Limit => ({
    key: `reset:e:${email}`,
    max: 3,
    windowSeconds: 3600,
  }),
  resetPerIp: (ip: string): Limit => ({ key: `reset:ip:${ip}`, max: 10, windowSeconds: 3600 }),
  tokenPerIp: (ip: string): Limit => ({ key: `token:ip:${ip}`, max: 20, windowSeconds: 900 }),
  /** Ücretsiz dış kota korunur. */
  photoRead: (userId: string): Limit => ({
    key: `photo:u:${userId}`,
    max: 40,
    windowSeconds: 3600,
  }),
  driveList: (userId: string): Limit => ({
    key: `drive:list:u:${userId}`,
    max: 60,
    windowSeconds: 3600,
  }),
  driveImport: (userId: string): Limit => ({
    key: `drive:get:u:${userId}`,
    max: 600,
    windowSeconds: 3600,
  }),
  passwordChange: (userId: string): Limit => ({
    key: `pwd:u:${userId}`,
    max: 5,
    windowSeconds: 900,
  }),
};
