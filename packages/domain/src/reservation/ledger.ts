/**
 * ÖDEME DEFTERİ (ekleme-yalnız). Alınan tutar ve depozito bakiyesi bu kayıtlardan hesaplanır;
 * hiçbir tutar doğrudan değiştirilmez. Hatalı kayıt silinmez, gerekçeyle iptal (void) edilir.
 *
 *   payment          → misafirden tahsilat            (alınan +)
 *   refund           → misafire iade                  (alınan −)
 *   deposit_received → hasar depozitosu alındı        (depozito +)
 *   deposit_returned → depozito iade edildi           (depozito −)
 *   deposit_withheld → depozitodan hasar kesildi      (depozito −)
 *
 * Kurallar (veritabanı da zorlar): alınan tutar negatif olamaz (iade ≤ alınan);
 * iade + kesinti ≤ alınan depozito; onaylı rezervasyonda alınan tutar sıfıra düşemez.
 */
export const LEDGER_KINDS = [
  "payment",
  "refund",
  "deposit_received",
  "deposit_returned",
  "deposit_withheld",
] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

export interface LedgerEntry {
  readonly kind: LedgerKind;
  readonly amountMinor: number;
  readonly voided: boolean;
}

export interface LedgerBalance {
  readonly paidMinor: number;
  readonly depositReceivedMinor: number;
  readonly depositReturnedMinor: number;
  readonly depositWithheldMinor: number;
  /** Elde tutulan depozito (iade edilmesi veya kesilmesi gereken). */
  readonly depositHeldMinor: number;
}

export function ledgerBalance(entries: readonly LedgerEntry[]): LedgerBalance {
  const sum = (kind: LedgerKind) =>
    entries.filter((e) => e.kind === kind && !e.voided).reduce((s, e) => s + e.amountMinor, 0);
  const received = sum("deposit_received");
  const returned = sum("deposit_returned");
  const withheld = sum("deposit_withheld");
  return {
    paidMinor: sum("payment") - sum("refund"),
    depositReceivedMinor: received,
    depositReturnedMinor: returned,
    depositWithheldMinor: withheld,
    depositHeldMinor: received - returned - withheld,
  };
}

export type LedgerRejection =
  "INVALID_AMOUNT" | "REFUND_EXCEEDS_PAID" | "DEPOSIT_EXCEEDS_HELD" | "CONFIRMED_REQUIRES_PAYMENT";

/** Yeni kayıt (veya mevcut bir kaydın iptali) sonrası defter geçerli mi? */
export function validateLedger(
  entries: readonly LedgerEntry[],
  context: { readonly status: string },
): { ok: true; balance: LedgerBalance } | { ok: false; reason: LedgerRejection } {
  if (entries.some((e) => !Number.isSafeInteger(e.amountMinor) || e.amountMinor <= 0))
    return { ok: false, reason: "INVALID_AMOUNT" };
  const balance = ledgerBalance(entries);
  if (balance.paidMinor < 0) return { ok: false, reason: "REFUND_EXCEEDS_PAID" };
  if (balance.depositHeldMinor < 0) return { ok: false, reason: "DEPOSIT_EXCEEDS_HELD" };
  if (context.status === "confirmed" && balance.paidMinor <= 0)
    return { ok: false, reason: "CONFIRMED_REQUIRES_PAYMENT" };
  return { ok: true, balance };
}
