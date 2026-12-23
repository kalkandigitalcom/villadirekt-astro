/** GET /reports/finance ve panel finans bölümü (eski sistemle aynı 4 gösterge). */
export type FinanceRange = "7d" | "30d" | "1y" | "all";

export interface FinanceKpis {
  range: FinanceRange;
  /** Onaylı rezervasyonların toplam satışı (TL kuruş). */
  totalSalesMinor: number;
  /** Onaylı rezervasyonların toplam komisyonu (TL kuruş). */
  totalCommissionMinor: number;
  confirmedCount: number;
  pendingCount: number;
}

export const FINANCE_RANGES: { value: FinanceRange; label: string; long: string }[] = [
  { value: "7d", label: "7 gün", long: "Son 7 gün" },
  { value: "30d", label: "30 gün", long: "Son 30 gün" },
  { value: "1y", label: "1 yıl", long: "Son 1 yıl" },
  { value: "all", label: "Tümü", long: "Tüm zamanlar" },
];

export const rangeLabel = (r: FinanceRange) =>
  FINANCE_RANGES.find((x) => x.value === r)?.long ?? "";
