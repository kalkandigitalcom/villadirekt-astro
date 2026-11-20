import { createHmac } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import type { Page } from "@playwright/test";

/** Tohum betiğinin yazdığı test durumu (tek kullanımlık E2E veritabanına ait; depoda değil). */
export interface E2EUser {
  email: string;
  secret: string;
  lastStep: number;
}
export interface E2EState {
  password: string;
  superAdmin: E2EUser;
  viewer: E2EUser;
  reservationManager: E2EUser;
  villaId: string;
  reservationId: string;
}
const STATE = process.env["E2E_STATE"] ?? "/tmp/villa-e2e/state.json";
export const state = (): E2EState => JSON.parse(readFileSync(STATE, "utf8")) as E2EState;
export const authFile = (who: string) => `/tmp/villa-e2e/auth-${who}.json`;

function base32Decode(text: string): Buffer {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0,
    value = 0;
  const out: number[] = [];
  for (const c of text.replace(/[\s=-]/g, "").toUpperCase()) {
    value = (value << 5) | A.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}
function hotp(secret: Buffer, counter: number) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const d = createHmac("sha1", secret).update(msg).digest();
  const o = (d.at(-1) ?? 0) & 0x0f;
  return ((d.readUInt32BE(o) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0");
}

/** Gerçek arayüzle giriş: şifre → TOTP. Tekrar oynatma koruması için daha önce kullanılmamış adım seçilir. */
export async function uiLogin(page: Page, who: "superAdmin" | "viewer" | "reservationManager") {
  const s = state();
  const u = s[who];
  const step = Math.max(Math.floor(Date.now() / 30_000), u.lastStep + 1);
  await page.goto("/giris");
  await page.getByLabel(/^E-posta/).fill(u.email);
  await page.getByLabel(/^Şifre/).fill(s.password);
  await page.getByRole("button", { name: "Devam" }).click();
  await page.getByLabel(/^Doğrulama kodu/).fill(hotp(base32Decode(u.secret), step));
  await page.getByRole("button", { name: "Giriş yap" }).click();
  await page.getByRole("navigation", { name: "Ana menü" }).waitFor();
  writeFileSync(STATE, JSON.stringify({ ...s, [who]: { ...u, lastStep: step } }, null, 2), {
    mode: 0o600,
  });
}
