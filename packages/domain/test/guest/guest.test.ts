import { describe, expect, it } from "vitest";
import {
  isValidEmail,
  isValidGuestCount,
  isValidIdentityOrPassport,
  isValidPhone,
  normalizePhone,
} from "../../src/guest/index.ts";

describe("TC kimlik veya pasaport", () => {
  it.each([
    "12345678901",
    "A12345678",
    "P1234567",
    "X12345678",
    "AB1234C5",
    "a1234567",
    "U 1234-567",
    "533401372",
    "12AB34567",
  ])("geçerli: %s", (v) => {
    expect(isValidIdentityOrPassport(v)).toBe(true);
  });

  it.each([
    "",
    "   ",
    null,
    undefined,
    "1234567890",
    "123456789012",
    "12345ABCDEF",
    "ABCDEFGH",
    "!!!!!!",
    "A1234",
    "A".repeat(29) + "1",
  ])("geçersiz: %s", (v) => {
    expect(isValidIdentityOrPassport(v)).toBe(false);
  });
});

describe("uluslararası telefon (E.164)", () => {
  it.each([
    ["+90 532 123 45 67", "+905321234567"],
    ["+49 (30) 123-4567", "+49301234567"],
    ["0044 20 7946 0958", "+442079460958"],
    ["+1 212.555.0199", "+12125550199"],
    ["+90 532/123 45 67", "+905321234567"],
  ])("%s → %s", (raw, expected) => {
    expect(normalizePhone(raw)).toBe(expected);
    expect(isValidPhone(raw)).toBe(true);
  });

  it.each([
    "0532 123 45 67",
    "+90abc1112233",
    "+0123456789",
    "+12345",
    "+1234567890123456",
    "",
    null,
  ])("geçersiz: %s", (raw) => {
    expect(normalizePhone(raw)).toBeNull();
  });
});

describe("e-posta ve kişi sayısı", () => {
  it("e-posta", () => {
    expect(isValidEmail("misafir@example.com")).toBe(true);
    expect(isValidEmail(" misafir@example.com ")).toBe(true);
    expect(isValidEmail("misafir@example")).toBe(false);
    expect(isValidEmail("mis afir@example.com")).toBe(false);
    expect(isValidEmail(`${"a".repeat(250)}@x.com`)).toBe(false);
  });

  it("kişi sayısı ≥ 1 ve kapasiteyi aşamaz", () => {
    expect(isValidGuestCount(6, 6)).toBe(true);
    expect(isValidGuestCount(7, 6)).toBe(false);
    expect(isValidGuestCount(0, 6)).toBe(false);
    expect(isValidGuestCount(2.5, 6)).toBe(false);
    expect(isValidGuestCount(12, null)).toBe(true);
  });
});
