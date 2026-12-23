import { describe, expect, it } from "vitest";
import {
  calendarDate,
  checkOutOptions,
  checkStay,
  dateRange,
  evaluateStayRules,
  isCheckInDay,
  isNightClosed,
  type Block,
  type StayCalendar,
} from "../../src/index.ts";

const d = calendarDate;
const r = (a: string, b: string) => dateRange(d(a), d(b));
const block = (a: string, b: string): Block => ({ id: a, kind: "reservation", period: r(a, b) });
const cal = (over: Partial<StayCalendar> = {}): StayCalendar => ({
  today: d("2027-06-01"),
  maxNights: 30,
  minNights: 3,
  orphanRuleEnabled: true,
  blocks: [block("2027-06-10", "2027-06-15")],
  unpriced: [],
  ...over,
});

describe("takvim seçimi — sunucu kurallarıyla aynı karar", () => {
  it("dolu gece, geçmiş giriş ve azami gece", () => {
    expect(checkStay(r("2027-06-08", "2027-06-11"), cal())).toMatchObject({
      ok: false,
      problems: ["UNAVAILABLE"],
    });
    expect(checkStay(r("2027-05-30", "2027-06-05"), cal())).toMatchObject({
      ok: false,
      problems: ["IN_PAST"],
    });
    expect(checkStay(r("2027-07-01", "2027-08-05"), cal())).toMatchObject({
      ok: false,
      problems: ["TOO_LONG"],
    });
    // Çıkış günü dolu bloğun girişi olabilir (uç uca)
    expect(checkStay(r("2027-06-05", "2027-06-10"), cal())).toEqual({
      ok: true,
      nights: 5,
      gapFill: false,
    });
  });

  it("minimum konaklama; boşluğu tam dolduran kısa konaklamaya istisna (domain kuralı)", () => {
    expect(checkStay(r("2027-06-20", "2027-06-22"), cal())).toMatchObject({
      ok: false,
      problems: ["MIN_STAY"],
      minNights: 3,
    });
    const gap = cal({
      blocks: [block("2027-06-10", "2027-06-15"), block("2027-06-17", "2027-06-25")],
    });
    expect(checkStay(r("2027-06-15", "2027-06-17"), gap)).toEqual({
      ok: true,
      nights: 2,
      gapFill: true,
    });
  });

  it("boş gün kuralı: kiralanamayacak kısa boşluk bırakan seçim reddedilir", () => {
    // 15'ten sonra 16'da giriş: önünde 1 gecelik boşluk (minimum 3)
    expect(checkStay(r("2027-06-16", "2027-06-20"), cal())).toMatchObject({
      ok: false,
      problems: ["ORPHAN_GAP_BEFORE"],
    });
    expect(checkStay(r("2027-06-05", "2027-06-09"), cal())).toMatchObject({
      ok: false,
      problems: ["ORPHAN_GAP_AFTER"],
    });
    expect(checkStay(r("2027-06-16", "2027-06-20"), cal({ orphanRuleEnabled: false })).ok).toBe(
      true,
    );
  });

  it("fiyatı olmayan gece satılamaz", () => {
    expect(
      checkStay(r("2027-07-01", "2027-07-05"), cal({ unpriced: [r("2027-07-03", "2027-07-04")] })),
    ).toMatchObject({
      ok: false,
      problems: ["UNPRICED"],
    });
  });

  it("checkStay, domain'in evaluateStayRules sonucuyla tutarlı (aynı kural, ikinci uygulama yok)", () => {
    const c = cal();
    for (const [a, b] of [
      ["2027-06-16", "2027-06-20"],
      ["2027-06-20", "2027-06-22"],
      ["2027-06-15", "2027-06-18"],
    ] as const) {
      const rules = evaluateStayRules({
        stay: r(a, b),
        blocks: c.blocks,
        minNights: 3,
        today: c.today,
        orphanRuleEnabled: true,
      });
      const check = checkStay(r(a, b), c);
      expect(check.ok).toBe(rules.ok);
      if (!check.ok) expect(check.problems).toEqual(rules.violations);
    }
  });
});

describe("takvim seçimi — gün durumları", () => {
  it("çıkış seçenekleri ilk dolu geceye kadar; minimum altı ve boşluk bırakan çıkışlar işaretli", () => {
    const opts = checkOutOptions(d("2027-06-05"), cal());
    expect([...opts.keys()]).toEqual([
      "2027-06-06",
      "2027-06-07",
      "2027-06-08",
      "2027-06-09",
      "2027-06-10",
    ]);
    expect(opts.get(d("2027-06-10"))).toMatchObject({ ok: true, nights: 5 });
    expect(opts.get(d("2027-06-07"))).toMatchObject({ ok: false, problems: ["MIN_STAY"] });
    // 3 gece ama arkada 2 gecelik kiralanamaz boşluk bırakıyor
    expect(opts.get(d("2027-06-08"))).toMatchObject({ ok: false, problems: ["ORPHAN_GAP_AFTER"] });
    expect(checkOutOptions(d("2027-05-20"), cal()).size).toBe(0); // geçmiş
    expect(checkOutOptions(d("2027-06-12"), cal()).size).toBe(0); // dolu gece
  });

  it("giriş günü: dolu gece, geçmiş ve hiçbir geçerli çıkışı olmayan gün seçilemez; bloğun çıkış günü seçilebilir", () => {
    const c = cal();
    expect(isCheckInDay(d("2027-06-12"), c)).toBe(false);
    expect(isCheckInDay(d("2027-05-31"), c)).toBe(false);
    expect(isCheckInDay(d("2027-06-16"), c)).toBe(false); // önünde 1 gecelik boşluk kalır
    expect(isCheckInDay(d("2027-06-15"), c)).toBe(true);
    expect(isCheckInDay(d("2027-06-09"), c)).toBe(false); // 1 gece kalıyor, minimum 3
    expect(isNightClosed(d("2027-06-14"), c)).toBe(true);
    expect(isNightClosed(d("2027-06-15"), c)).toBe(false);
  });

  it("minimum yoksa her boş gece giriş olabilir; azami gece seçenekleri sınırlar", () => {
    const c = cal({ minNights: null, blocks: [], maxNights: 3 });
    expect([...checkOutOptions(d("2027-06-02"), c).keys()]).toEqual([
      "2027-06-03",
      "2027-06-04",
      "2027-06-05",
    ]);
    expect(isCheckInDay(d("2027-06-02"), c)).toBe(true);
  });
});
