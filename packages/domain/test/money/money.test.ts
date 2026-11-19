import { describe, expect, it } from "vitest";
import {
  add,
  equals,
  isPositive,
  clampToZero,
  divRound,
  fromDecimal,
  fromMajor,
  money,
  multiply,
  percentOf,
  percentToBasisPoints,
  roundToMajorUnit,
  subtract,
  sum,
  toDecimalString,
  zero,
} from "../../src/money/index.ts";
import { DomainError } from "../../src/errors.ts";
import { m } from "../helpers.ts";

describe("Money — kuruş cinsinden tam sayı", () => {
  it("yalnız güvenli tam sayı kabul eder", () => {
    expect(money(1050, "TRY")).toEqual({ amount: 1050, currency: "TRY" });
    expect(() => money(10.5, "TRY")).toThrow(DomainError);
    expect(() => money(Number.MAX_SAFE_INTEGER + 1, "TRY")).toThrow(DomainError);
    expect(() => money(1, "JPY" as never)).toThrow(DomainError);
  });

  it("ondalık metinden kesin dönüşüm (float hatası yok)", () => {
    expect(fromDecimal("0.1", "TRY").amount).toBe(10);
    expect(fromDecimal("1234.5", "TRY").amount).toBe(123450);
    expect(fromDecimal("1234.565", "TRY").amount).toBe(123457);
    expect(fromDecimal("1234.564", "TRY").amount).toBe(123456);
    expect(fromDecimal("-10.005", "TRY").amount).toBe(-1001);
    expect(fromDecimal(0.1 + 0.2, "TRY").amount).toBe(30);
    expect(fromDecimal("15000", "EUR")).toEqual({ amount: 1_500_000, currency: "EUR" });
    expect(() => fromDecimal("12,50", "TRY")).toThrow(DomainError);
    expect(() => fromDecimal("abc", "TRY")).toThrow(DomainError);
    expect(() => fromDecimal(Number.NaN, "TRY")).toThrow(DomainError);
  });

  it("tam birimden ve metne", () => {
    expect(fromMajor(1500, "TRY").amount).toBe(150_000);
    expect(() => fromMajor(1.5, "TRY")).toThrow(DomainError);
    expect(toDecimalString(money(123405, "TRY"))).toBe("1234.05");
    expect(toDecimalString(money(-5, "TRY"))).toBe("-0.05");
  });

  it("toplama/çıkarma aynı para birimi ister", () => {
    expect(add(m(10), m(5)).amount).toBe(1500);
    expect(subtract(m(10), m(15)).amount).toBe(-500);
    expect(() => add(m(10), m(5, "EUR"))).toThrow(/Farklı para birimleri/);
    expect(sum([m(1), m(2), m(3)], "TRY").amount).toBe(600);
    expect(sum([], "USD")).toEqual(zero("USD"));
  });

  it("çarpma yalnız tam sayı çarpan alır", () => {
    expect(multiply(m(1000), 5).amount).toBe(500_000);
    expect(() => multiply(m(1000), 0.2)).toThrow(DomainError);
  });

  it("eşitlik ve pozitiflik para birimini dikkate alır", () => {
    expect(equals(m(10), m(10))).toBe(true);
    expect(equals(m(10), m(10, "EUR"))).toBe(false);
    expect(isPositive(m("0.01"))).toBe(true);
    expect(isPositive(m(0))).toBe(false);
  });

  it("negatifi sıfıra sabitler", () => {
    expect(clampToZero(m(-1)).amount).toBe(0);
    expect(clampToZero(m(1)).amount).toBe(100);
  });
});

describe("yüzde ve yuvarlama", () => {
  it("yüzde → baz puan", () => {
    expect(percentToBasisPoints(20)).toBe(2000);
    expect(percentToBasisPoints(12.5)).toBe(1250);
    expect(() => percentToBasisPoints(101)).toThrow(DomainError);
    expect(() => percentToBasisPoints(-1)).toThrow(DomainError);
    expect(() => percentToBasisPoints(Number.NaN)).toThrow(DomainError);
  });

  it("yüzde hesabı kuruşa yarım-yukarı yuvarlanır", () => {
    expect(percentOf(m(10000), 2000).amount).toBe(200_000);
    expect(percentOf(money(5, "TRY"), 5000).amount).toBe(3); // 2,5 → 3
    expect(percentOf(money(-5, "TRY"), 5000).amount).toBe(-3);
    expect(() => percentOf(m(1), 10_001)).toThrow(DomainError);
  });

  it("tam birime yuvarlama (ön ödeme kuralı): 12.345,60 → 12.346; 12.345,49 → 12.345", () => {
    expect(roundToMajorUnit(m("12345.60")).amount).toBe(1_234_600);
    expect(roundToMajorUnit(m("12345.50")).amount).toBe(1_234_600);
    expect(roundToMajorUnit(m("12345.49")).amount).toBe(1_234_500);
  });

  it("divRound: yarım değer sıfırdan uzağa", () => {
    expect(divRound(5n, 2n)).toBe(3n);
    expect(divRound(-5n, 2n)).toBe(-3n);
    expect(divRound(4n, 3n)).toBe(1n);
    expect(divRound(0n, 7n)).toBe(0n);
  });
});
