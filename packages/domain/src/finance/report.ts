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
