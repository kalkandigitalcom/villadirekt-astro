import { dealDates } from "../src/lib/i18n.ts";
import { describe, expect, it } from "vitest";
import { calendarDate as d } from "@villa/domain";
import type { Availability } from "../src/lib/api.ts";
import {
  initialSelection,
  monthGrid,
  monthStates,
  selectDay,
  toStayCalendar,
  type Selection,
} from "../src/islands/booking/model.ts";

/** Takvim adasının görünüm mantığı: kurallar domain'den; burada gün durumları ve seçim akışı test edilir. */
const availability: Availability = {
  villaId: "v",
  from: "2027-06-01",
  to: "2028-06-01",
  today: "2027-06-01",
  busy: [{ checkIn: "2027-06-10", checkOut: "2027-06-15" }],
  unpriced: [{ checkIn: "2027-08-01", checkOut: "2028-06-01" }],
  rules: { minNights: 3, orphanRuleEnabled: true, maxNights: 30 },
};
const cal = toStayCalendar(availability);
const none: Selection = { checkIn: null, checkOut: null };
const state = (month: string, day: string, sel: Selection = none) =>
  monthStates(d(month), cal, sel).find((s) => s.date === day);

describe("takvim gün durumları", () => {
  it("dolu gece ve fiyatsız gece kapalı; dolu bloğun çıkış günü giriş olabilir", () => {
    expect(state("2027-06-01", "2027-06-12")).toMatchObject({
      kind: "closed",
      selectable: false,
      closedNight: true,
    });
    expect(state("2027-06-01", "2027-06-15")).toMatchObject({
      kind: "available",
      selectable: true,
    });
    expect(state("2027-08-01", "2027-08-02")).toMatchObject({ kind: "closed", selectable: false });
  });

  it("çapraz günler: çıkış günü (sol üst dolu, giriş yapılabilir) ve giriş günü (sağ alt dolu); diğerleri bölünmez", () => {
    expect(state("2027-06-01", "2027-06-15")).toMatchObject({
      kind: "available",
      selectable: true,
      split: "out",
      closedNight: false,
    });
    expect(state("2027-06-01", "2027-06-10")).toMatchObject({
      kind: "closed",
      selectable: false,
      split: "in",
    });
    expect(state("2027-06-01", "2027-06-14")).toMatchObject({ kind: "closed", split: null });
    expect(state("2027-06-01", "2027-06-20")).toMatchObject({ kind: "available", split: null });
    // fiyatsız gece dolu sayılmaz: fiyatsız dönem sınırı bölünmez
    expect(state("2027-08-01", "2027-08-01")).toMatchObject({ split: null });
    // Giriş 15 (çıkış günü) seçilebilir: konaklama [15, 18)
    const r = selectDay(d("2027-06-15"), cal, none);
    expect(r).toMatchObject({
      problem: null,
      selection: { checkIn: "2027-06-15", checkOut: null },
    });
    expect(selectDay(d("2027-06-18"), cal, r.selection)).toMatchObject({
      problem: null,
      selection: { checkIn: "2027-06-15", checkOut: "2027-06-18" },
    });
  });

  it("ayrı gelen bitişik dönemlerde devir günü iki yarısı dolu çapraz ('both'); birleşik dönemde tam dolu", () => {
    const sep = toStayCalendar({
      ...availability,
      busy: [
        { checkIn: "2027-06-10", checkOut: "2027-06-15" },
        { checkIn: "2027-06-15", checkOut: "2027-06-20" },
      ],
    });
    expect(
      monthStates(d("2027-06-01"), sep, none).find((x) => x.date === "2027-06-15"),
    ).toMatchObject({
      kind: "closed",
      split: "both",
    });
  });

  it("bitişik iki konaklamanın devir günü gecesi dolu olduğundan giriş olamaz (dolu görünür)", () => {
    const c2 = toStayCalendar({
      ...availability,
      busy: [{ checkIn: "2027-06-10", checkOut: "2027-06-20" }], // sunucu uç uca 10–15 + 15–20'yi birleştirir
    });
    const s = monthStates(d("2027-06-01"), c2, none);
    expect(s.find((x) => x.date === "2027-06-15")).toMatchObject({
      kind: "closed",
      split: null,
    });
    expect(s.find((x) => x.date === "2027-06-20")).toMatchObject({
      split: "out",
      selectable: true,
    });
    // Çıkış seçerken: bir sonraki konaklamanın giriş günü (10) geçerli çıkış
    const out = monthStates(d("2027-06-01"), c2, { checkIn: d("2027-06-06"), checkOut: null });
    expect(out.find((x) => x.date === "2027-06-10")).toMatchObject({
      kind: "available",
      selectable: true,
    });
  });

  it("dolu gece ile fiyatı tanımlanmamış gece ayrı durumdur", () => {
    expect(state("2027-06-01", "2027-06-12")).toMatchObject({
      night: "booked",
      problem: "UNAVAILABLE",
    });
    expect(state("2027-08-01", "2027-08-02")).toMatchObject({
      night: "unpriced",
      problem: "UNPRICED",
    });
    expect(state("2027-06-01", "2027-06-20")).toMatchObject({ night: null });
  });

  it("minimum konaklama ve boş gün kuralı nedeniyle giriş olamayan gün", () => {
    expect(state("2027-06-01", "2027-06-09")).toMatchObject({
      kind: "unavailable",
      selectable: false,
    }); // 1 gece kalıyor
    expect(state("2027-06-01", "2027-06-16")).toMatchObject({
      kind: "unavailable",
      selectable: false,
    }); // önünde 1 gece boşluk
  });

  it("giriş seçilince çıkış adayları: minimumun altı ve boşluk bırakan çıkış seçilemez", () => {
    const sel = { checkIn: d("2027-06-05"), checkOut: null };
    expect(state("2027-06-01", "2027-06-05", sel)?.kind).toBe("check-in");
    expect(state("2027-06-01", "2027-06-07", sel)).toMatchObject({
      selectable: false,
      problem: "MIN_STAY",
    });
    expect(state("2027-06-01", "2027-06-08", sel)).toMatchObject({
      selectable: false,
      problem: "ORPHAN_GAP_AFTER",
    });
    expect(state("2027-06-01", "2027-06-10", sel)).toMatchObject({
      kind: "available",
      selectable: true,
    });
  });

  it("seçili aralık işaretlenir; geçmiş günler seçilemez", () => {
    const sel = { checkIn: d("2027-06-20"), checkOut: d("2027-06-24") };
    expect(state("2027-06-01", "2027-06-22", sel)?.kind).toBe("in-range");
    expect(state("2027-06-01", "2027-06-24", sel)?.kind).toBe("check-out");
    expect(toStayCalendar({ ...availability, today: "2027-06-03" }).today).toBe("2027-06-03");
    expect(
      monthStates(
        d("2027-06-01"),
        toStayCalendar({ ...availability, today: "2027-06-03" }),
        none,
      )[0],
    ).toMatchObject({
      kind: "past",
      selectable: false,
    });
  });
});

describe("takvim seçim akışı", () => {
  it("giriş → geçerli çıkış → yeni tıklama baştan başlar", () => {
    let r = selectDay(d("2027-06-20"), cal, none);
    expect(r).toEqual({ selection: { checkIn: "2027-06-20", checkOut: null }, problem: null });
    r = selectDay(d("2027-06-24"), cal, r.selection);
    expect(r).toEqual({
      selection: { checkIn: "2027-06-20", checkOut: "2027-06-24" },
      problem: null,
    });
    r = selectDay(d("2027-06-01"), cal, r.selection);
    expect(r.selection).toEqual({ checkIn: "2027-06-01", checkOut: null });
  });

  it("geçersiz çıkış: seçim değişmez, neden döner; girişten önceki gün ve dolu gecenin ötesi yeni giriş olur", () => {
    const sel = { checkIn: d("2027-06-20"), checkOut: null };
    expect(selectDay(d("2027-06-21"), cal, sel)).toEqual({ selection: sel, problem: "MIN_STAY" });
    const beforeBlock = { checkIn: d("2027-06-05"), checkOut: null };
    expect(selectDay(d("2027-06-08"), cal, beforeBlock)).toEqual({
      selection: beforeBlock,
      problem: "ORPHAN_GAP_AFTER",
    });
    expect(selectDay(d("2027-06-20"), cal, beforeBlock).selection).toEqual({
      checkIn: "2027-06-20",
      checkOut: null,
    });
    expect(selectDay(d("2027-06-18"), cal, sel).selection).toEqual({
      checkIn: "2027-06-18",
      checkOut: null,
    });
    expect(selectDay(d("2027-06-12"), cal, none)).toEqual({
      selection: none,
      problem: "UNAVAILABLE",
    });
    // fiyatsız gece "dolu" değildir: ayrı neden
    expect(selectDay(d("2027-08-03"), cal, none)).toEqual({
      selection: none,
      problem: "UNPRICED",
    });
  });

  it("ay ızgarası pazartesiden başlar; adresten gelen geçersiz seçim yok sayılır", () => {
    const feb = monthGrid(d("2027-02-01"));
    expect(feb[0]?.slice(0, 1)).toEqual(["2027-02-01"]); // 1 Şubat 2027 pazartesi
    expect(feb).toHaveLength(4);
    expect(initialSelection("2027-06-10", "2027-06-15")).toEqual({
      checkIn: "2027-06-10",
      checkOut: "2027-06-15",
    });
    expect(initialSelection("2027-06-15", "2027-06-10")).toEqual(none);
    expect(initialSelection("2027-02-30", "2027-03-02")).toEqual(none);
  });
});

/* Kullanıcı senaryoları: giriş ve çıkış seçilebilirliği bağımsız (public takvim, kurallar domain'den). */
describe("aynı gün devir — seçim senaryoları", () => {
  const base: Availability = {
    villaId: "v",
    from: "2027-03-01",
    to: "2028-03-01",
    today: "2027-03-01",
    busy: [],
    unpriced: [],
    rules: { minNights: 3, orphanRuleEnabled: true, maxNights: 30 },
  };
  const cal = (busy: Availability["busy"]) => toStayCalendar({ ...base, busy });
  const at = (c: ReturnType<typeof cal>, sel: Selection, day: string) =>
    monthStates(d("2027-04-01"), c, sel).find((s) => s.date === day);

  it("B 9–15 varken yeni 1–9: 9 çıkış olarak seçilir, giriş olarak seçilemez", () => {
    const c = cal([{ checkIn: "2027-04-09", checkOut: "2027-04-15" }]);
    expect(at(c, none, "2027-04-09")).toMatchObject({ selectable: false, split: "in" });
    const start = selectDay(d("2027-04-01"), c, none);
    expect(start.problem).toBeNull();
    expect(at(c, start.selection, "2027-04-09")).toMatchObject({
      kind: "available",
      selectable: true,
    });
    expect(selectDay(d("2027-04-09"), c, start.selection)).toMatchObject({
      problem: null,
      selection: { checkIn: "2027-04-01", checkOut: "2027-04-09" },
    });
    expect(at(c, start.selection, "2027-04-10")).toMatchObject({ selectable: false });
  });

  it("A 1–9: yeni rezervasyon 9'da başlayabilir", () => {
    const c = cal([{ checkIn: "2027-04-01", checkOut: "2027-04-09" }]);
    expect(at(c, none, "2027-04-09")).toMatchObject({
      kind: "available",
      selectable: true,
      split: "out",
    });
    const r = selectDay(d("2027-04-09"), c, none);
    expect(r).toMatchObject({ problem: null, selection: { checkIn: "2027-04-09" } });
    expect(selectDay(d("2027-04-12"), c, r.selection)).toMatchObject({
      problem: null,
      selection: { checkIn: "2027-04-09", checkOut: "2027-04-12" },
    });
  });

  it("A 1–9 + B 9–15 (sunucu birleştirir): 9 giriş olarak seçilemez; neden 'dolu'", () => {
    const c = cal([{ checkIn: "2027-04-01", checkOut: "2027-04-15" }]);
    expect(at(c, none, "2027-04-09")).toMatchObject({ kind: "closed", selectable: false });
    expect(selectDay(d("2027-04-09"), c, none)).toMatchObject({ problem: "UNAVAILABLE" });
    // ayrı gelirse de aynı karar (devir günü iki yarı dolu)
    const sep = cal([
      { checkIn: "2027-04-01", checkOut: "2027-04-09" },
      { checkIn: "2027-04-09", checkOut: "2027-04-15" },
    ]);
    expect(at(sep, none, "2027-04-09")).toMatchObject({ selectable: false, split: "both" });
    expect(selectDay(d("2027-04-09"), sep, none).problem).toBe("UNAVAILABLE");
  });
});

describe("onay bekleyen talep (sarı) takvimi kapatmaz", () => {
  // Dolu 10–15 (onaylı); bekleyen 15–18 (dolu çıkışıyla uç uca) ve 20–24.
  const pc = toStayCalendar({
    ...availability,
    pending: [
      { checkIn: "2027-06-15", checkOut: "2027-06-18" },
      { checkIn: "2027-06-20", checkOut: "2027-06-24" },
    ],
  });
  const st = (day: string, sel: Selection = none) =>
    monthStates(d("2027-06-01"), pc, sel).find((s) => s.date === day);

  it("bekleyen gece seçilebilir, dolu değildir; sarı işaret", () => {
    expect(st("2027-06-21")).toMatchObject({
      kind: "available",
      selectable: true,
      night: null,
      pending: true,
      split: null,
    });
    expect(selectDay(d("2027-06-21"), pc, none).problem).toBeNull();
  });

  it("çapraz günler: dolu→bekleyen devri ikiye bölünür; bekleyen sınırı sarı yarı", () => {
    expect(st("2027-06-15")).toMatchObject({ split: "both", am: "booked", pm: "pending" });
    expect(st("2027-06-18")).toMatchObject({ split: "out", am: "pending", pm: null });
    expect(st("2027-06-20")).toMatchObject({ split: "in", am: null, pm: "pending" });
    expect(st("2027-06-24")).toMatchObject({ split: "out", am: "pending", pm: null });
    // Bekleyen giriş günü (20) yine giriş olarak seçilebilir.
    expect(st("2027-06-20")?.selectable).toBe(true);
  });

  it("bekleyen talebin üzerinden konaklama seçilebilir", () => {
    const sel = selectDay(d("2027-06-19"), pc, none).selection;
    expect(selectDay(d("2027-06-23"), pc, sel)).toMatchObject({
      problem: null,
      selection: { checkIn: "2027-06-19", checkOut: "2027-06-23" },
    });
  });
});

describe("dealDates (karttaki indirim tarihi)", () => {
  const now = new Date("2026-12-26T00:00:00Z");
  it("bu yıl yılsız, başka yıl yılla; tek gece tek tarih", () => {
    expect(dealDates("2026-12-28", "2026-12-30", "tr", now)).toMatch(/^28.30 Ara$/);
    expect(dealDates("2027-05-01", "2027-05-22", "tr", now)).toMatch(/^1.22 May 2027$/);
    expect(dealDates("2027-05-01", "2027-05-01", "tr", now)).toBe("1 May 2027");
  });
});
