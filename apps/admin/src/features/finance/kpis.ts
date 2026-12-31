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

export interface FinanceSum {
  count: number;
  salesMinor: number;
  commissionMinor: number;
}

/** Finans sayfası (GET /reports/finance): göstergeler + kırılımlar. */
export interface FinanceReport extends FinanceKpis {
  /** Bekleyen taleplerin toplam tutarı (onaylanırsa satışa eklenir). */
  pendingSalesMinor: number;
  /** Bir önceki eşit dönem; "tümü"nde null. */
  previous: {
    totalSalesMinor: number;
    totalCommissionMinor: number;
    confirmedCount: number;
  } | null;
  /** Gün (YYYY-MM-DD) ya da ay (YYYY-MM) sırasıyla. */
  timeline: ({ key: string } & FinanceSum)[];
  villas: ({ villaId: string; title: string | null } & FinanceSum)[];
}

/** Uzun geçmişte aylar yıllara toplanır (sütunlar okunur kalsın). */
export function chartBars(timeline: FinanceReport["timeline"]) {
  if (timeline.length <= 31) return timeline;
  const years = new Map<string, FinanceSum>();
  for (const t of timeline) {
    const y = years.get(t.key.slice(0, 4)) ?? { count: 0, salesMinor: 0, commissionMinor: 0 };
    y.count += t.count;
    y.salesMinor += t.salesMinor;
    y.commissionMinor += t.commissionMinor;
    years.set(t.key.slice(0, 4), y);
  }
  return [...years].map(([key, y]) => ({ key, ...y }));
}

/** Eksen üst sınırı: 1, 2, 2,5 ya da 5'in katı (tam bölünen çizgiler). */
export function niceMax(max: number) {
  if (max <= 0) return 0;
  const p = 10 ** Math.floor(Math.log10(max));
  return ([1, 2, 2.5, 5, 10].find((k) => k * p >= max) ?? 10) * p;
}

export const FINANCE_RANGES: { value: FinanceRange; label: string; long: string }[] = [
  { value: "7d", label: "7 gün", long: "Son 7 gün" },
  { value: "30d", label: "30 gün", long: "Son 30 gün" },
  { value: "1y", label: "1 yıl", long: "Son 1 yıl" },
  { value: "all", label: "Tümü", long: "Tüm zamanlar" },
];

export const rangeLabel = (r: FinanceRange) =>
  FINANCE_RANGES.find((x) => x.value === r)?.long ?? "";
