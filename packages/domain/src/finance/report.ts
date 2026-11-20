/**
 * FİNANS / KOMİSYON RAPORU — saf hesap (kuruş, tam sayı; kayan nokta yok).
 *
 * Tanımlar (rapor dönemi = GİRİŞ tarihine göre):
 * - Brüt ciro: onaylı rezervasyonların toplam tutarı (snapshot).
 * - Komisyon: onaylı rezervasyonların snapshot komisyonu; sahip payı = brüt − komisyon.
 * - Tahsil edilen: defterden net alınan (tahsilat − iade); onaylı + iptal/ret sonrası elde kalan.
 * - Açık bakiye: onaylı rezervasyonda toplam − alınan (negatifse 0; fazla ödeme ayrıca gösterilir).
 * - İptalde elde kalan: iptal/reddedilmiş rezervasyonda iade edilmemiş tutar (ciro ve komisyona girmez).
 * - Elde tutulan depozito: alınan − iade − kesinti (iade edilmesi/kesilmesi gereken).
 * Bekleyen (pending) talepler rapora girmez.
 */
export interface FinanceRow {
  readonly villaId: string;
  readonly checkIn: string;
  readonly status: "pending" | "confirmed" | "rejected" | "cancelled";
  readonly totalMinor: number;
  readonly paidMinor: number;
  readonly commissionMinor: number | null;
  readonly depositReceivedMinor: number;
  readonly depositReturnedMinor: number;
  readonly depositWithheldMinor: number;
  readonly nights: number;
}

export interface FinanceTotals {
  reservations: number;
  nights: number;
  grossMinor: number;
  commissionMinor: number;
  ownerShareMinor: number;
  collectedMinor: number;
  outstandingMinor: number;
  overpaidMinor: number;
  cancelledRetainedMinor: number;
  depositHeldMinor: number;
}

export const emptyTotals = (): FinanceTotals => ({
  reservations: 0,
  nights: 0,
  grossMinor: 0,
  commissionMinor: 0,
  ownerShareMinor: 0,
  collectedMinor: 0,
  outstandingMinor: 0,
  overpaidMinor: 0,
  cancelledRetainedMinor: 0,
  depositHeldMinor: 0,
});

export function includeInFinance(row: Pick<FinanceRow, "status" | "paidMinor">): boolean {
  return (
    row.status === "confirmed" ||
    ((row.status === "cancelled" || row.status === "rejected") && row.paidMinor !== 0)
  );
}

export function addToTotals(t: FinanceTotals, r: FinanceRow): FinanceTotals {
  if (!includeInFinance(r)) return t;
  const held = r.depositReceivedMinor - r.depositReturnedMinor - r.depositWithheldMinor;
  if (r.status === "confirmed") {
    const commission = r.commissionMinor ?? 0;
    const balance = r.totalMinor - r.paidMinor;
    return {
      reservations: t.reservations + 1,
      nights: t.nights + r.nights,
      grossMinor: t.grossMinor + r.totalMinor,
      commissionMinor: t.commissionMinor + commission,
      ownerShareMinor: t.ownerShareMinor + r.totalMinor - commission,
      collectedMinor: t.collectedMinor + r.paidMinor,
      outstandingMinor: t.outstandingMinor + Math.max(balance, 0),
      overpaidMinor: t.overpaidMinor + Math.max(-balance, 0),
      cancelledRetainedMinor: t.cancelledRetainedMinor,
      depositHeldMinor: t.depositHeldMinor + held,
    };
  }
  return {
    ...t,
    collectedMinor: t.collectedMinor + r.paidMinor,
    cancelledRetainedMinor: t.cancelledRetainedMinor + r.paidMinor,
    depositHeldMinor: t.depositHeldMinor + held,
  };
}

export interface FinanceReport {
  totals: FinanceTotals;
  byVilla: Record<string, FinanceTotals>;
  /** Anahtar: giriş ayı "YYYY-MM". */
  byMonth: Record<string, FinanceTotals>;
}

export function financeReport(rows: readonly FinanceRow[]): FinanceReport {
  const report: FinanceReport = { totals: emptyTotals(), byVilla: {}, byMonth: {} };
  for (const r of rows) {
    if (!includeInFinance(r)) continue;
    const month = r.checkIn.slice(0, 7);
    report.totals = addToTotals(report.totals, r);
    report.byVilla[r.villaId] = addToTotals(report.byVilla[r.villaId] ?? emptyTotals(), r);
    report.byMonth[month] = addToTotals(report.byMonth[month] ?? emptyTotals(), r);
  }
  return report;
}
