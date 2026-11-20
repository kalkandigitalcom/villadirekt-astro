import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Kiraligim webhook imzası: `Kiraligim-Signature: v1=hex(HMAC-SHA256(secret, "<ts>.<ham gövde>"))`,
 * `Kiraligim-Timestamp` (unix sn). ±5 dk dışı reddedilir (yeniden oynatma); karşılaştırma sabit süreli.
 */
export const WEBHOOK_TOLERANCE_SECONDS = 300;

export function signWebhook(secret: string, timestamp: string | number, rawBody: string): string {
  return (
    "v1=" + createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest("hex")
  );
}

export function verifyWebhook(input: {
  secret: string;
  signature: string | null | undefined;
  timestamp: string | null | undefined;
  rawBody: string;
  nowSeconds: number;
}): boolean {
  const { secret, signature, timestamp, rawBody } = input;
  if (!secret || !signature || !timestamp || !/^\d{1,12}$/.test(timestamp)) return false;
  if (Math.abs(input.nowSeconds - Number(timestamp)) > WEBHOOK_TOLERANCE_SECONDS) return false;
  const expected = Buffer.from(signWebhook(secret, timestamp, rawBody), "utf8");
  const given = Buffer.from(signature, "utf8");
  return expected.length === given.length && timingSafeEqual(expected, given);
}
