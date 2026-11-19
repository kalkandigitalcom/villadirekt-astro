import { describe, expect, it } from "vitest";
import {
  addDays,
  addMonths,
  calendarDate,
  compareDates,
  daysBetween,
  monthOf,
  parseCalendarDate,
  startOfMonth,
  todayIn,
} from "../../src/calendar/index.ts";
import { DomainError } from "../../src/errors.ts";
import { d } from "../helpers.ts";

describe("parseCalendarDate — sıkı ayrıştırma", () => {
  it.each(["2026-10-05", "2028-02-29", "1999-12-31"])("geçerli: %s", (v) => {
    expect(parseCalendarDate(v)).toBe(v);
  });

  it.each([
    ["taşan gün", "2027-02-30"],
    ["artık yıl olmayan 29 Şubat", "2027-02-29"],
    ["13. ay", "2026-13-01"],
    ["eğik çizgi", "2027/09/27"],
    ["ayraçsız", "20270918"],
    ["saatli", "2027-09-23 00:00"],
    ["ISO saat", "2027-09-23T00:00:00Z"],
    ["boşluklu", " 2027-09-23"],
    ["tek haneli ay", "2027-9-23"],
    ["boş", ""],
  ])("geçersiz (%s): %s", (_, v) => {
    expect(parseCalendarDate(v)).toBeNull();
  });

  it("string olmayan değerleri reddeder", () => {
    expect(parseCalendarDate(null)).toBeNull();
    expect(parseCalendarDate(20261005)).toBeNull();
    expect(parseCalendarDate(new Date())).toBeNull();
  });

  it("calendarDate geçersiz değerde DomainError fırlatır", () => {
    expect(() => calendarDate("2026-02-31")).toThrow(DomainError);
  });
});

describe("takvim aritmetiği", () => {
  it("gün ekler; ay, yıl ve artık yıl sınırlarını doğru geçer", () => {
    expect(addDays(d("2026-10-31"), 1)).toBe("2026-11-01");
    expect(addDays(d("2026-12-31"), 1)).toBe("2027-01-01");
    expect(addDays(d("2028-02-28"), 1)).toBe("2028-02-29");
    expect(addDays(d("2027-02-28"), 1)).toBe("2027-03-01");
    expect(addDays(d("2026-03-01"), -1)).toBe("2026-02-28");
  });

  it("gün farkı: 1 gece, 1 hafta, uzun aralık", () => {
    expect(daysBetween(d("2026-10-05"), d("2026-10-06"))).toBe(1);
    expect(daysBetween(d("2026-10-05"), d("2026-10-12"))).toBe(7);
    expect(daysBetween(d("2026-01-01"), d("2027-01-01"))).toBe(365);
    expect(daysBetween(d("2028-01-01"), d("2029-01-01"))).toBe(366);
    expect(daysBetween(d("2026-10-12"), d("2026-10-05"))).toBe(-7);
  });

  it("Avrupa yaz saati geçişi gün sayısını etkilemez", () => {
    // 29 Mart 2026 ve 25 Ekim 2026: AB saat değişimi geceleri
    expect(daysBetween(d("2026-03-28"), d("2026-03-30"))).toBe(2);
    expect(daysBetween(d("2026-10-24"), d("2026-10-26"))).toBe(2);
  });

  it("karşılaştırma, ay ve ay başı", () => {
    expect(compareDates(d("2026-01-01"), d("2026-01-02"))).toBe(-1);
    expect(compareDates(d("2026-01-02"), d("2026-01-01"))).toBe(1);
    expect(compareDates(d("2026-01-02"), d("2026-01-02"))).toBe(0);
    expect(monthOf(d("2026-12-31"))).toBe(12);
    expect(startOfMonth(d("2026-07-19"))).toBe("2026-07-01");
  });

  it("ay ekleme ay sonuna sabitlenir", () => {
    expect(addMonths(d("2026-05-20"), 6)).toBe("2026-11-20");
    expect(addMonths(d("2026-01-31"), 1)).toBe("2026-02-28");
    expect(addMonths(d("2028-01-31"), 1)).toBe("2028-02-29");
    expect(addMonths(d("2026-08-31"), 6)).toBe("2027-02-28");
    expect(addMonths(d("2026-03-15"), -3)).toBe("2025-12-15");
  });

  it("gün ekleme yalnız tam sayı kabul eder", () => {
    expect(() => addDays(d("2026-01-01"), 1.5)).toThrow(DomainError);
  });
});

describe("todayIn — iş saat dilimi", () => {
  it("UTC 21:30 Istanbul'da ertesi gündür", () => {
    const now = new Date("2026-11-19T21:30:00Z");
    expect(todayIn("Europe/Istanbul", now)).toBe("2026-11-20");
    expect(todayIn("UTC", now)).toBe("2026-11-19");
  });
});
