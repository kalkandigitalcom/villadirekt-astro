import { describe, expect, it } from "vitest";
import {
  DataCipher,
  generateRecoveryCode,
  normalizeRecoveryCode,
  randomToken,
  sha256Hex,
} from "../src/security/crypto.ts";
import {
  checkPasswordPolicy,
  hashPassword,
  needsRehash,
  verifyPassword,
} from "../src/security/password.ts";
import {
  base32Decode,
  base32Encode,
  hotp,
  otpauthUri,
  totpStep,
  verifyTotp,
} from "../src/security/totp.ts";

describe("şifre saklama (scrypt)", () => {
  it("doğru şifreyi kabul eder, yanlışı reddeder; her hash farklı tuzla", async () => {
    const a = await hashPassword("doğru-at-pil-zımba");
    const b = await hashPassword("doğru-at-pil-zımba");
    expect(a).not.toBe(b);
    expect(a).toMatch(/^\$scrypt\$ln=15,r=8,p=3\$/);
    expect(await verifyPassword("doğru-at-pil-zımba", a)).toBe(true);
    expect(await verifyPassword("dogru-at-pil-zimba", a)).toBe(false);
    expect(needsRehash(a)).toBe(false);
  });

  it("Unicode normalizasyonu: aynı şifrenin farklı kodlamaları eşittir", async () => {
    const hash = await hashPassword("şifre-çok-uzun");
    expect(await verifyPassword("şifre-çok-uzun", hash)).toBe(true);
  });

  it("bozuk veya eski biçimli hash her zaman reddedilir ve yükseltme ister", async () => {
    expect(await verifyPassword("x", "plain-text")).toBe(false);
    expect(await verifyPassword("x", "$scrypt$ln=99,r=8,p=1$AA$AA")).toBe(false);
    expect(needsRehash("$2b$10$abcdefghijklmnopqrstuv")).toBe(true);
  });

  it("şifre politikası: uzunluk, yaygın şifre, tekrar, e-posta", () => {
    const ctx = { email: "ayse.yilmaz@example.com" };
    expect(checkPasswordPolicy("kısa", ctx)).toContain("TOO_SHORT");
    expect(checkPasswordPolicy("Password1234", ctx)).toContain("COMMON");
    expect(checkPasswordPolicy("aaaaaaaaaaaaaaa", ctx)).toContain("REPETITIVE");
    expect(checkPasswordPolicy("ayse.yilmaz-2026!", ctx)).toContain("CONTAINS_EMAIL");
    expect(checkPasswordPolicy("x".repeat(129), ctx)).toContain("TOO_LONG");
    expect(checkPasswordPolicy("mavi deniz kalkan 2026", ctx)).toEqual([]);
  });
});

describe("TOTP (RFC 6238)", () => {
  // RFC 6238 Ek B test vektörleri (SHA-1, anahtar "12345678901234567890"), 6 haneye kısaltılmış.
  const secret = Buffer.from("12345678901234567890");
  it.each([
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
  ])("t=%i → %s", (seconds, code) => {
    expect(hotp(secret, totpStep(seconds * 1000))).toBe(code);
  });

  it("±1 adım saat kaymasını kabul eder, daha fazlasını reddeder", () => {
    const now = 1_800_000_000_000;
    const step = totpStep(now);
    expect(verifyTotp(secret, hotp(secret, step - 1), now, null)).toBe(step - 1);
    expect(verifyTotp(secret, hotp(secret, step + 1), now, null)).toBe(step + 1);
    expect(verifyTotp(secret, hotp(secret, step + 2), now, null)).toBeNull();
    expect(verifyTotp(secret, "12345", now, null)).toBeNull();
    expect(verifyTotp(secret, "abcdef", now, null)).toBeNull();
  });

  it("aynı veya daha eski adımdaki kod tekrar kabul edilmez (tekrar oynatma)", () => {
    const now = 1_800_000_000_000;
    const step = totpStep(now);
    const code = hotp(secret, step);
    expect(verifyTotp(secret, code, now, step)).toBeNull();
    expect(verifyTotp(secret, code, now, step - 1)).toBe(step);
  });

  it("base32 gidiş-dönüş ve otpauth adresi", () => {
    const data = Buffer.from("merhaba dünya");
    expect(base32Decode(base32Encode(data))).toEqual(data);
    expect(base32Encode(Buffer.from("foobar"))).toBe("MZXW6YTBOI");
    const uri = otpauthUri(secret, "a@b.com", "Villa Yönetim");
    expect(uri).toMatch(/^otpauth:\/\/totp\/Villa%20Y%C3%B6netim%3Aa%40b\.com\?secret=/);
    expect(uri).toContain("period=30");
  });
});

describe("şifreleme ve token'lar", () => {
  const cipher = new DataCipher(Buffer.alloc(32, 1));

  it("AES-256-GCM: gidiş-dönüş; her şifreleme farklı; bozulan veri reddedilir", () => {
    const a = cipher.encrypt(Buffer.from("gizli"));
    const b = cipher.encrypt(Buffer.from("gizli"));
    expect(a.equals(b)).toBe(false);
    expect(cipher.decrypt(a).toString()).toBe("gizli");
    const tampered = Buffer.from(a);
    tampered[tampered.length - 1]! ^= 1;
    expect(() => cipher.decrypt(tampered)).toThrow();
    expect(() => new DataCipher(Buffer.alloc(32, 2)).decrypt(a)).toThrow();
  });

  it("anahtar 32 bayt olmalı; kimlik 1–255 ve tekrarsız", () => {
    expect(() => new DataCipher(Buffer.alloc(16))).toThrow();
    expect(() => new DataCipher(Buffer.alloc(32), { keyId: 0 })).toThrow();
    expect(
      () =>
        new DataCipher(Buffer.alloc(32), {
          keyId: 2,
          previous: [{ id: 2, key: Buffer.alloc(32, 1) }],
        }),
    ).toThrow();
  });

  it("anahtar değişimi: eski anahtarla şifrelenen veri okunur, yeni yazımlar yeni anahtarla", () => {
    const oldKey = Buffer.alloc(32, 1);
    const old = new DataCipher(oldKey, { keyId: 1 });
    const legacy = old.encrypt(Buffer.from("eski"));
    const rotated = new DataCipher(Buffer.alloc(32, 7), {
      keyId: 2,
      previous: [{ id: 1, key: oldKey }],
    });
    expect(rotated.decrypt(legacy).toString()).toBe("eski");
    expect(rotated.isCurrent(legacy)).toBe(false);
    const fresh = rotated.encrypt(Buffer.from("yeni"));
    expect(DataCipher.keyIdOf(fresh)).toBe(2);
    expect(rotated.isCurrent(fresh)).toBe(true);
    expect(() => old.decrypt(fresh)).toThrow(/anahtar yok/);
  });

  it("parmak izi anahtarı açığa çıkarmaz ve anahtara özgüdür", () => {
    const a = new DataCipher(Buffer.alloc(32, 1));
    const b = new DataCipher(Buffer.alloc(32, 2));
    expect(a.fingerprint(1)).toMatch(/^[0-9a-f]{64}$/);
    expect(a.fingerprint(1)).not.toBe(b.fingerprint(1));
    expect(a.fingerprint(1)).not.toContain(Buffer.alloc(32, 1).toString("hex"));
  });

  it("token 256 bit, hash'i sabit uzunluklu; kurtarma kodu biçimi", () => {
    const t = randomToken();
    expect(Buffer.from(t, "base64url")).toHaveLength(32);
    expect(sha256Hex(t)).toMatch(/^[0-9a-f]{64}$/);
    const code = generateRecoveryCode();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
    expect(normalizeRecoveryCode(` ${code.toLowerCase()} `)).toBe(code.replace("-", ""));
  });
});
