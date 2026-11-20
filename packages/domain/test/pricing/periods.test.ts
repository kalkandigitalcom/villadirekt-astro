import { describe, expect, it } from "vitest";
import {
  calendarDate as d,
  dateRange,
  findOverlap,
  money,
  overwritePeriod,
  unpricedRanges,
  type DateRange,
  type PeriodRecord,
  type PriceRule,
} from "../../src/index.ts";

const r = (a: string, b: string): DateRange => dateRange(d(a), d(b));
const rec = (id: string, a: string, b: string, value = id): PeriodRecord<string> => ({
  id,
  period: r(a, b),
  value,
});

/** Planı uygulayıp sonucu (dönem, değer) listesi olarak döner — sonucun doğruluğunu kontrol etmek için. */
function apply(existing: PeriodRecord<string>[], range: DateRange, value: string | null) {
  const plan = overwritePeriod(existing, range, value);
  const kept = existing
    .filter((e) => !plan.remove.includes(e.id))
    .map((e) => ({
      period: plan.update.find((u) => u.id === e.id)?.period ?? e.period,
      value: e.value,
    }));
  const all = [...kept, ...plan.insert].sort((x, y) => (x.period.start < y.period.start ? -1 : 1));
  expect(findOverlap(all)).toBeNull();
  return all.map((x) => `${x.period.start}..${x.period.end}=${x.value}`);
}

describe("dönem üzerine yazma", () => {
  const base = [rec("A", "2027-06-01", "2027-07-01"), rec("B", "2027-07-01", "2027-08-01")];

  it("çakışma yoksa yalnız ekler", () => {
    expect(apply(base, r("2027-08-01", "2027-08-10"), "N")).toEqual([
      "2027-06-01..2027-07-01=A",
      "2027-07-01..2027-08-01=B",
      "2027-08-01..2027-08-10=N",
    ]);
  });

  it("tamamen kapsanan dönemi siler", () => {
    const plan = overwritePeriod(base, r("2027-05-01", "2027-07-15"), "N");
    expect(plan.remove).toEqual(["A"]);
    expect(apply(base, r("2027-05-01", "2027-07-15"), "N")).toEqual([
      "2027-05-01..2027-07-15=N",
      "2027-07-15..2027-08-01=B",
    ]);
  });

  it("ortasına yazılan dönemi ikiye böler; dışarıdaki gecelerin değeri değişmez", () => {
    expect(apply(base, r("2027-06-10", "2027-06-20"), "N")).toEqual([
      "2027-06-01..2027-06-10=A",
      "2027-06-10..2027-06-20=N",
      "2027-06-20..2027-07-01=A",
      "2027-07-01..2027-08-01=B",
    ]);
  });

  it("iki dönemin sınırına yazınca ikisini de kırpar", () => {
    expect(apply(base, r("2027-06-25", "2027-07-05"), "N")).toEqual([
      "2027-06-01..2027-06-25=A",
      "2027-06-25..2027-07-05=N",
      "2027-07-05..2027-08-01=B",
    ]);
  });

  it("değer null ise aralığı temizler", () => {
    expect(apply(base, r("2027-06-25", "2027-07-05"), null)).toEqual([
      "2027-06-01..2027-06-25=A",
      "2027-07-05..2027-08-01=B",
    ]);
  });

  it("aynı aralığın üzerine yazmak eskiyi siler", () => {
    expect(overwritePeriod(base, r("2027-06-01", "2027-07-01"), "N").remove).toEqual(["A"]);
  });
});

describe("eksik gece kontrolü", () => {
  const prices: PriceRule[] = [
    { period: r("2027-06-01", "2027-06-10"), nightly: money(500_000, "TRY") },
    { period: r("2027-06-12", "2027-06-15"), nightly: money(0, "TRY") },
    { period: r("2027-06-15", "2027-06-20"), nightly: money(600_000, "TRY") },
  ];

  it("fiyatsız ve 0 tutarlı geceleri ardışık aralıklar halinde verir", () => {
    expect(unpricedRanges(r("2027-05-30", "2027-06-22"), prices)).toEqual([
      r("2027-05-30", "2027-06-01"),
      r("2027-06-10", "2027-06-15"),
      r("2027-06-20", "2027-06-22"),
    ]);
  });

  it("tamamı fiyatlıysa boş liste", () => {
    expect(unpricedRanges(r("2027-06-01", "2027-06-10"), prices)).toEqual([]);
  });
});
