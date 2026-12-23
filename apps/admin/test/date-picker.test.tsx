import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DateField,
  DateRangeField,
  DateTimeField,
  MonthPicker,
} from "../src/components/date-picker.tsx";
import {
  PRESETS,
  addMonthsIso,
  diffDays,
  formatTr,
  isIsoDate,
  joinDateTime,
  longTr,
  monthGrid,
  parseTypedDate,
  parseTypedTime,
  shiftMonth,
  splitDateTime,
} from "../src/lib/dates.ts";

/* Ortak tarih seçici: saf hesaplar, klavye, sınırlar, ay/yıl geçişleri, aralık, erişilebilirlik. */

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  // matchMedia taklidi kaldırılır (masaüstü varsayılanı)
  delete (window as { matchMedia?: unknown }).matchMedia;
});

/** "Bugün" sabit: 2026-11-22 (Pazar) 12:00 İstanbul. */
const fixToday = () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-22T09:00:00Z"));
};

describe("lib/dates", () => {
  it("elle yazım: TR biçimleri ve ISO kabul, geçersiz/taşan tarih reddedilir", () => {
    expect(parseTypedDate("22.11.2026")).toBe("2026-11-22");
    expect(parseTypedDate("2.1.2027")).toBe("2027-01-02");
    expect(parseTypedDate("22/11/2026")).toBe("2026-11-22");
    expect(parseTypedDate("22112026")).toBe("2026-11-22");
    expect(parseTypedDate("2026-11-22")).toBe("2026-11-22");
    expect(parseTypedDate("31.02.2026")).toBeNull();
    expect(parseTypedDate("29.02.2027")).toBeNull();
    expect(parseTypedDate("29.02.2028")).toBe("2028-02-29");
    expect(parseTypedDate("2026-13-01")).toBeNull();
    expect(parseTypedDate("abc")).toBeNull();
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(formatTr("2026-11-22")).toBe("22.11.2026");
  });

  it("ay ızgarası Pazartesi başlar, önceki/sonraki ay günlerini içerir (42 gün)", () => {
    const g = monthGrid("2026-11"); // 1 Kasım 2026 Pazar
    expect(g).toHaveLength(42);
    expect(g[0]).toBe("2026-10-26"); // Pazartesi
    expect(g[6]).toBe("2026-11-01");
    expect(g[41]).toBe("2026-12-06");
    expect(monthGrid("2027-02")[0]).toBe("2027-02-01"); // 1 Şubat 2027 Pazartesi
  });

  it("ay/yıl geçişleri ve ay sonu kırpma", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(shiftMonth("2026-05", -17)).toBe("2024-12");
    expect(addMonthsIso("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonthsIso("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonthsIso("2026-12-15", 12)).toBe("2027-12-15");
    expect(diffDays("2026-12-30", "2027-01-02")).toBe(3);
  });

  it("Türkçe ad ve hızlı seçimler (bugün sabit)", () => {
    expect(longTr("2026-11-22")).toBe("22 Kasım 2026 Pazar");
    const t = "2026-11-22";
    expect(PRESETS.today.range(t)).toEqual({ from: t, to: t });
    expect(PRESETS.thisWeek.range(t)).toEqual({ from: "2026-11-16", to: "2026-11-22" });
    expect(PRESETS.thisMonth.range(t)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(PRESETS.last7.range(t)).toEqual({ from: "2026-11-16", to: "2026-11-22" });
    expect(PRESETS.last30.range(t)).toEqual({ from: "2026-10-24", to: "2026-11-22" });
    expect(PRESETS.nextMonth.range(t)).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(PRESETS.last12m.range(t)).toEqual({ from: "2025-12-01", to: "2026-11-30" });
  });

  it("tarih+saat biçimi datetime-local ile aynı", () => {
    expect(splitDateTime("2026-11-22T14:05")).toEqual({ date: "2026-11-22", time: "14:05" });
    expect(joinDateTime("2026-11-22", "09:30")).toBe("2026-11-22T09:30");
    expect(joinDateTime("2026-11-22", "")).toBe(""); // saat yoksa değer yok (varsayılan 00:00 yok)
    expect(joinDateTime("", "09:30")).toBe("");
    expect(parseTypedTime("9.30")).toBe("09:30");
    expect(parseTypedTime("24:00")).toBeNull();
  });
});

function Single(props: {
  initial?: string;
  min?: string;
  max?: string;
  onChange?: (v: string) => void;
}) {
  const [v, setV] = useState(props.initial ?? "");
  return (
    <DateField
      label="Tarih"
      value={v}
      min={props.min}
      max={props.max}
      onChange={(x) => (setV(x), props.onChange?.(x))}
    />
  );
}

const openPicker = (name = /Takvimi aç — Tarih/) =>
  fireEvent.click(screen.getByRole("button", { name }));
const day = (iso: string) => screen.getByRole("button", { name: new RegExp(`^${longTr(iso)}`) });

describe("DateField", () => {
  beforeEach(fixToday);

  it("yazılan TR tarihi ISO olarak iletir; geçersizde iletmez ve odaktan çıkınca geri alır", () => {
    const spy = vi.fn();
    render(<Single initial="2026-11-10" onChange={spy} />);
    const input = screen.getByLabelText("Tarih") as HTMLInputElement;
    expect(input.value).toBe("10.11.2026");
    fireEvent.change(input, { target: { value: "05.12.2026" } });
    expect(spy).toHaveBeenLastCalledWith("2026-12-05");
    fireEvent.change(input, { target: { value: "31.02.2026" } });
    expect(spy).toHaveBeenCalledTimes(1);
    fireEvent.blur(input);
    expect(input.value).toBe("05.12.2026");
    fireEvent.change(input, { target: { value: "" } });
    expect(spy).toHaveBeenLastCalledWith("");
  });

  it("panel: Türkçe başlık, Pazartesi başlangıç, bugün işaretli, seçili gün aria-pressed", () => {
    render(<Single initial="2026-11-10" />);
    openPicker();
    const dlg = screen.getByRole("dialog", { name: "Tarih — tarih seç" });
    expect(within(dlg).getByRole("button", { name: /Kasım 2026 — ay ve yıl seç/ })).toBeTruthy();
    const heads = within(dlg)
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(heads).toEqual(["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"]);
    expect(day("2026-11-22").getAttribute("aria-current")).toBe("date");
    expect(day("2026-11-10").getAttribute("aria-pressed")).toBe("true");
    // önceki/sonraki ay günleri görünür
    expect(day("2026-10-26")).toBeTruthy();
    expect(day("2026-12-06")).toBeTruthy();
    // açılışta odak seçili günde
    expect(document.activeElement).toBe(day("2026-11-10"));
  });

  it("klavye: oklar, PageDown/Shift+PageDown, Home/End; Enter seçer ve kapatır; odak girişe döner (panel yeniden açılmaz)", () => {
    const spy = vi.fn();
    render(<Single initial="2026-11-10" onChange={spy} />);
    openPicker();
    const grid = screen.getAllByRole("grid")[0] as HTMLElement;
    expect(document.activeElement).toBe(day("2026-11-10"));
    fireEvent.keyDown(grid, { key: "ArrowRight" });
    expect(document.activeElement).toBe(day("2026-11-11"));
    fireEvent.keyDown(grid, { key: "ArrowDown" });
    expect(document.activeElement).toBe(day("2026-11-18"));
    fireEvent.keyDown(grid, { key: "Home" });
    expect(document.activeElement).toBe(day("2026-11-16"));
    fireEvent.keyDown(grid, { key: "End" });
    expect(document.activeElement).toBe(day("2026-11-22"));
    fireEvent.keyDown(grid, { key: "PageDown" });
    expect(screen.getByRole("button", { name: /Aralık 2026 — ay ve yıl seç/ })).toBeTruthy();
    expect(document.activeElement).toBe(day("2026-12-22"));
    fireEvent.keyDown(screen.getAllByRole("grid")[0] as HTMLElement, {
      key: "PageDown",
      shiftKey: true,
    });
    expect(screen.getByRole("button", { name: /Aralık 2027 — ay ve yıl seç/ })).toBeTruthy();
    fireEvent.keyDown(screen.getAllByRole("grid")[0] as HTMLElement, { key: "Enter" });
    expect(spy).toHaveBeenLastCalledWith("2027-12-22");
    expect(
      screen.getByRole("button", { name: /Takvimi aç — Tarih/ }).getAttribute("aria-expanded"),
    ).toBe("false");
    expect(document.activeElement).toBe(screen.getByLabelText("Tarih"));
    expect(screen.getByLabelText("Tarih").getAttribute("aria-expanded")).toBe("false");
  });

  it("fareyle: gün seç → Onayla; Bugün; Temizle; Vazgeç değer değiştirmez", () => {
    const spy = vi.fn();
    render(<Single initial="2026-11-10" onChange={spy} />);
    openPicker();
    fireEvent.click(day("2026-11-25"));
    expect(spy).not.toHaveBeenCalled(); // onay bekler
    fireEvent.click(screen.getByRole("button", { name: "Onayla" }));
    expect(spy).toHaveBeenLastCalledWith("2026-11-25");
    openPicker();
    fireEvent.click(screen.getByRole("button", { name: "Bugün" }));
    fireEvent.click(screen.getByRole("button", { name: "Onayla" }));
    expect(spy).toHaveBeenLastCalledWith("2026-11-22");
    openPicker();
    fireEvent.click(day("2026-11-03"));
    fireEvent.click(screen.getByRole("button", { name: "Vazgeç" }));
    expect(spy).toHaveBeenCalledTimes(2);
    openPicker();
    fireEvent.click(screen.getByRole("button", { name: "Temizle" }));
    expect(spy).toHaveBeenLastCalledWith("");
  });

  it("Esc ve dışarı tıklama kapatır", () => {
    render(
      <>
        <Single />
        <button type="button">dış</button>
      </>,
    );
    openPicker();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    act(() => void vi.advanceTimersByTime?.(0));
    expect(screen.getByRole("button", { name: /Takvimi aç/ }).getAttribute("aria-expanded")).toBe(
      "false",
    );
    openPicker();
    fireEvent.pointerDown(screen.getByRole("button", { name: "dış" }));
    expect(screen.getByRole("button", { name: /Takvimi aç/ }).getAttribute("aria-expanded")).toBe(
      "false",
    );
  });

  it("min/max dışındaki günler devre dışı ve seçilemez; Bugün sınır dışıysa kapalı", () => {
    const spy = vi.fn();
    render(<Single initial="2026-12-10" min="2026-12-05" max="2026-12-20" onChange={spy} />);
    openPicker();
    expect(day("2026-12-04").getAttribute("aria-disabled")).toBe("true");
    expect(day("2026-12-21").getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(day("2026-12-04"));
    // sınır dışı gün seçilmedi; önceki seçim duruyor → değer değişmez
    expect(day("2026-12-10").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Onayla" }));
    expect(spy).not.toHaveBeenCalled();
    openPicker();
    expect((screen.getByRole("button", { name: "Bugün" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("başlığa tıklayınca ay ve yıl hızlı seçimi", () => {
    const spy = vi.fn();
    render(<Single initial="2026-11-10" onChange={spy} />);
    openPicker();
    fireEvent.click(screen.getByRole("button", { name: /Kasım 2026 — ay ve yıl seç/ }));
    fireEvent.click(screen.getByRole("button", { name: "2026 — yıl seç" }));
    fireEvent.click(screen.getByRole("button", { name: "Sonraki 12 yıl" }));
    fireEvent.click(screen.getByRole("button", { name: "2030" }));
    fireEvent.click(screen.getByRole("button", { name: "Mart 2030" }));
    expect(screen.getByRole("button", { name: /Mart 2030 — ay ve yıl seç/ })).toBeTruthy();
    fireEvent.click(day("2030-03-15"));
    fireEvent.click(screen.getByRole("button", { name: "Onayla" }));
    expect(spy).toHaveBeenLastCalledWith("2030-03-15");
  });
});

function Range(props: {
  minSpan?: number;
  onChange?: (r: { from: string; to: string }) => void;
  initial?: { from: string; to: string };
}) {
  const [r, setR] = useState(props.initial ?? { from: "", to: "" });
  return (
    <DateRangeField
      fromLabel="Giriş"
      toLabel="Çıkış"
      from={r.from}
      to={r.to}
      minSpan={props.minSpan ?? 0}
      unit={props.minSpan ? "checkout" : "days"}
      onChange={(x) => (setR(x), props.onChange?.(x))}
    />
  );
}

describe("DateRangeField", () => {
  beforeEach(fixToday);

  it("masaüstünde iki ay yan yana; başlangıç→bitiş seçimi, aralık vurgusu, Onayla iki değeri iletir", () => {
    const spy = vi.fn();
    render(<Range onChange={spy} />);
    fireEvent.click(screen.getByRole("button", { name: /Takvimi aç — Giriş ve Çıkış/ }));
    expect(screen.getAllByRole("grid")).toHaveLength(2);
    expect(screen.getByText("Aralık 2026")).toBeTruthy();
    fireEvent.click(day("2026-11-28"));
    fireEvent.click(day("2026-12-03"));
    expect(day("2026-11-30").className).toContain("is-in");
    expect(day("2026-11-28").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(/28 Kas – 3 Ara 2026 · 6 gün/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Onayla" }));
    expect(spy).toHaveBeenLastCalledWith({ from: "2026-11-28", to: "2026-12-03" });
    expect((screen.getByLabelText("Giriş") as HTMLInputElement).value).toBe("28.11.2026");
    expect((screen.getByLabelText("Çıkış") as HTMLInputElement).value).toBe("03.12.2026");
  });

  it("başlangıçtan önceki gün tıklanırsa yeni başlangıç olur (başlangıç bitişten sonra olamaz)", () => {
    render(<Range />);
    fireEvent.click(screen.getByRole("button", { name: /Takvimi aç/ }));
    fireEvent.click(day("2026-11-20"));
    fireEvent.click(day("2026-11-15"));
    expect(day("2026-11-15").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Bitiş tarihini seçin")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Onayla" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("en az 1 gece (giriş/çıkış): aynı gün bitiş olarak seçilemez; gece sayısı gösterilir", () => {
    const spy = vi.fn();
    render(<Range minSpan={1} onChange={spy} />);
    fireEvent.click(screen.getByRole("button", { name: /Takvimi aç/ }));
    fireEvent.click(day("2026-11-25"));
    expect(day("2026-11-25").getAttribute("aria-disabled")).toBeNull(); // başlangıç seçili
    fireEvent.click(day("2026-11-25"));
    expect(screen.getByText("Bitiş tarihini seçin")).toBeTruthy();
    fireEvent.click(day("2026-11-29"));
    expect(screen.getByText(/· 4 gece/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Onayla" }));
    expect(spy).toHaveBeenLastCalledWith({ from: "2026-11-25", to: "2026-11-29" });
  });

  it("hızlı seçim (Bu ay) aralığı doldurur", () => {
    const spy = vi.fn();
    render(<Range onChange={spy} />);
    fireEvent.click(screen.getByRole("button", { name: /Takvimi aç/ }));
    fireEvent.click(screen.getByRole("button", { name: "Bu ay" }));
    fireEvent.click(screen.getByRole("button", { name: "Onayla" }));
    expect(spy).toHaveBeenLastCalledWith({ from: "2026-11-01", to: "2026-11-30" });
  });

  it("elle ters sıra yazılırsa uyarı gösterir; değerler yine olduğu gibi iletilir", () => {
    const spy = vi.fn();
    render(<Range initial={{ from: "2026-11-10", to: "2026-11-12" }} onChange={spy} />);
    fireEvent.change(screen.getByLabelText("Giriş"), { target: { value: "20.11.2026" } });
    expect(spy).toHaveBeenLastCalledWith({ from: "2026-11-20", to: "2026-11-12" });
    expect(screen.getByRole("alert").textContent).toMatch(/sonra olamaz/);
  });

  it("mobilde tek ay görünümü (ve alt panel)", () => {
    (window as { matchMedia?: unknown }).matchMedia = (q: string) => ({
      matches: q.includes("max-width"),
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    render(<Range />);
    fireEvent.click(screen.getByRole("button", { name: /Takvimi aç/ }));
    expect(screen.getAllByRole("grid")).toHaveLength(1);
    expect(screen.getByRole("dialog").className).toContain("dp-sheet");
    expect(screen.getByRole("button", { name: "Tarih seçimini kapat" })).toBeTruthy();
  });

  it("iki ay görünümünde klavye ay sınırını geçer", () => {
    render(<Range initial={{ from: "2026-11-30", to: "" }} />);
    fireEvent.click(screen.getByRole("button", { name: /Takvimi aç/ }));
    expect(document.activeElement).toBe(day("2026-11-30"));
    fireEvent.keyDown(screen.getAllByRole("grid")[0] as HTMLElement, { key: "ArrowRight" });
    expect(document.activeElement).toBe(day("2026-12-01"));
  });
});

describe("DateTimeField ve MonthPicker", () => {
  beforeEach(fixToday);

  it("tarih+saat değeri 'YYYY-MM-DDTHH:mm' olarak iletilir", () => {
    const spy = vi.fn();
    function T() {
      const [v, setV] = useState("2026-11-22T14:05");
      return <DateTimeField label="Yeni son tarih" value={v} onChange={(x) => (setV(x), spy(x))} />;
    }
    render(<T />);
    expect((screen.getByLabelText("Yeni son tarih") as HTMLInputElement).value).toBe("22.11.2026");
    fireEvent.change(screen.getByLabelText("Yeni son tarih — saat"), {
      target: { value: "18:30" },
    });
    expect(spy).toHaveBeenLastCalledWith("2026-11-22T18:30");
    fireEvent.change(screen.getByLabelText("Yeni son tarih"), { target: { value: "01.12.2026" } });
    expect(spy).toHaveBeenLastCalledWith("2026-12-01T18:30");
  });

  it("ay seçici: ay ve yıl hızlı seçimi 'YYYY-MM' iletir", () => {
    const spy = vi.fn();
    render(<MonthPicker month="2026-11" onChange={spy} />);
    fireEvent.click(screen.getByRole("button", { name: /Kasım 2026 — ay ve yıl seç/ }));
    fireEvent.click(screen.getByRole("button", { name: "Sonraki yıl" }));
    fireEvent.click(screen.getByRole("button", { name: "Şubat 2027" }));
    expect(spy).toHaveBeenLastCalledWith("2027-02");
  });
});
