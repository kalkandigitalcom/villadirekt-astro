import { act, cleanup, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { DateRangeField } from "../src/components/date-picker.tsx";
import { overlapping, priceTone } from "../src/features/villas/price-calendar.tsx";

/* Katman isteğe bağlıdır: verilmeyen kullanımlarda (rezervasyon, finans, takvim kapatma…) çıktı aynı kalır. */
afterEach(() => cleanup());

function Plain() {
  const [r, setR] = useState({ from: "2027-01-05", to: "2027-01-09" });
  return (
    <DateRangeField fromLabel="Giriş" toLabel="Çıkış" from={r.from} to={r.to} onChange={setR} />
  );
}

describe("ortak tarih aralığı — katmansız kullanım değişmez", () => {
  it("katman sınıfı, açıklama, bilgi satırı ve gün dekoru yok; gün adları eskisi gibi", () => {
    render(<Plain />);
    act(() => screen.getByLabelText("Giriş").focus());
    expect(
      document.querySelector(".has-overlay, .dp-legend, .dp-info, .dp-decor, .dp-ovhead"),
    ).toBeNull();
    expect(
      document.querySelector('button[data-day="2027-01-07"]')!.getAttribute("aria-label"),
    ).toBe("7 Ocak 2027 Perşembe");
    expect(
      document.querySelector('button[data-day="2027-01-05"]')!.getAttribute("aria-label"),
    ).toBe("5 Ocak 2027 Salı, başlangıç");
    expect(
      document.querySelector('[data-day="2027-01-07"]')!.closest(".dp-cell")!.className.trim(),
    ).toBe("dp-cell in-band");
  });
});

describe("fiyat takvimi yardımcıları", () => {
  const P = (id: string, a: string, b: string) => ({
    id,
    firstNight: a,
    lastNight: b,
    checkOut: b,
    nights: 1,
  });
  const rows = [P("a", "2027-01-01", "2027-01-10"), P("b", "2027-01-11", "2027-01-31")];
  it("kesişen dönemler (uçlar dahil), düzenlenen hariç; eksik/ters aralıkta boş", () => {
    expect(overlapping(rows, "2027-01-10", "2027-01-11").map((r) => r.id)).toEqual(["a", "b"]);
    expect(overlapping(rows, "2027-01-10", "2027-01-11", "b").map((r) => r.id)).toEqual(["a"]);
    expect(overlapping(rows, "2027-02-01", "2027-02-05")).toEqual([]);
    expect(overlapping(rows, "2027-01-05", "")).toEqual([]);
    expect(overlapping(rows, "2027-01-20", "2027-01-05")).toEqual([]);
  });
  it("bitişik dönemler sırayla iki tonda", () => {
    expect([0, 1, 2, 3].map(priceTone)).toEqual(["pc-t0", "pc-t1", "pc-t0", "pc-t1"]);
  });
});
