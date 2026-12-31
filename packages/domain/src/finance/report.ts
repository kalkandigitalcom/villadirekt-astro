import { BUSINESS_TIME_ZONE, todayIn } from "../calendar/calendar-date.ts";

/**
 * FİNANS GÖSTERGELERİ — eski sistemdeki "Maki Finans" ile aynı sade yapı.
 *
 * - Yalnız `pending` ve `confirmed` rezervasyonlar okunur (reddedilen/iptal edilen finansa girmez).
 * - FİNANSAL toplamlar YALNIZ onaylılardan: satış = Σ toplam tutar, komisyon = Σ komisyon (rezervasyondaki
 *   snapshot: toplam × villa komisyon oranı, varsayılan %20).
 * - OPERASYONEL sayımlar: onaylı sayısı, bekleyen sayısı.
 * - Tarih filtresi rezervasyonun OLUŞTURULMA zamanına göre: 7 gün / 30 gün / 1 yıl / tümü.
 * Tutarlar kuruş (tam sayı).
 */
export const FINANCE_RANGES = ["7d", "30d", "1y", "all"] as const;
export type FinanceRange = (typeof FINANCE_RANGES)[number];
export const DEFAULT_FINANCE_RANGE: FinanceRange = "30d";

export const FINANCE_STATUSES = ["pending", "confirmed"] as const;

export interface FinanceRow {
  readonly status: string;
  readonly totalMinor: number;
  readonly commissionMinor: number | null;
}

export interface FinanceKpis {
  totalSalesMinor: number;
  totalCommissionMinor: number;
  confirmedCount: number;
  pendingCount: number;
}

/** Aralığın başlangıcı (dahil); "all" → sınırsız. */
export function financeRangeStart(range: FinanceRange, now: Date): Date | null {
  if (range === "all") return null;
  const days = range === "7d" ? 7 : range === "1y" ? 365 : 30;
  return new Date(now.getTime() - days * 86_400_000);
}

export function financeKpis(rows: readonly FinanceRow[]): FinanceKpis {
  const k: FinanceKpis = {
    totalSalesMinor: 0,
    totalCommissionMinor: 0,
    confirmedCount: 0,
    pendingCount: 0,
  };
  for (const r of rows) {
    if (r.status === "confirmed") {
      k.confirmedCount += 1;
      k.totalSalesMinor += r.totalMinor;
      k.totalCommissionMinor += r.commissionMinor ?? 0;
    } else if (r.status === "pending") k.pendingCount += 1;
  }
  return k;
}

/* ───────────── Kırılımlar (panel Finans sayfası) ───────────── */

export interface FinanceDetailRow extends FinanceRow {
  readonly villaId: string;
  readonly createdAt: Date;
}

/** Bir dönemin (gün/ay) ya da villanın onaylı toplamı. */
export interface FinanceSum {
  count: number;
  salesMinor: number;
  commissionMinor: number;
}

const emptySum = (): FinanceSum => ({ count: 0, salesMinor: 0, commissionMinor: 0 });
function addTo(sum: FinanceSum, r: FinanceRow) {
  sum.count += 1;
  sum.salesMinor += r.totalMinor;
  sum.commissionMinor += r.commissionMinor ?? 0;
}

/** Onaylı rezervasyonların villa kırılımı: en çok komisyon getiren üstte. */
export function financeByVilla(rows: readonly FinanceDetailRow[]) {
  const map = new Map<string, FinanceSum>();
  for (const r of rows) {
    if (r.status !== "confirmed") continue;
    const sum = map.get(r.villaId) ?? emptySum();
    addTo(sum, r);
    map.set(r.villaId, sum);
  }
  return [...map]
    .map(([villaId, sum]) => ({ villaId, ...sum }))
    .sort((a, b) => b.commissionMinor - a.commissionMinor || b.salesMinor - a.salesMinor);
}

/**
 * Onaylı rezervasyonların zaman kırılımı (oluşturulma günü, iş saat dilimi). 7 ve 30 günde gün gün (YYYY-MM-DD),
 * 1 yılda ve tümünde ay ay (YYYY-MM). Kayıtsız dönemler sıfırla doldurulur; "tümü" ilk onaylı kayıttan başlar.
 */
export function financeTimeline(
  rows: readonly FinanceDetailRow[],
  range: FinanceRange,
  now: Date,
): ({ key: string } & FinanceSum)[] {
  const confirmed = rows.filter((r) => r.status === "confirmed");
  const daily = range === "7d" || range === "30d";
  const keyOf = (d: Date) => {
    const day: string = todayIn(BUSINESS_TIME_ZONE, d);
    return daily ? day : day.slice(0, 7);
  };
  const last = keyOf(now);
  const since = financeRangeStart(range, now);
  const first = since
    ? keyOf(since)
    : confirmed.reduce((min, r) => (keyOf(r.createdAt) < min ? keyOf(r.createdAt) : min), last);
  const map = new Map<string, FinanceSum>();
  for (let key = first; key <= last;) {
    map.set(key, emptySum());
    const next = new Date(`${daily ? key : `${key}-01`}T00:00:00Z`);
    if (daily) next.setUTCDate(next.getUTCDate() + 1);
    else next.setUTCMonth(next.getUTCMonth() + 1);
    key = next.toISOString().slice(0, daily ? 10 : 7);
  }
  for (const r of confirmed) {
    const sum = map.get(keyOf(r.createdAt));
    if (sum) addTo(sum, r);
  }
  return [...map].map(([key, sum]) => ({ key, ...sum }));
}
