import { convert, hasRate, type ExchangeRates } from "../money/exchange.ts";
import type { Money } from "../money/money.ts";

export interface DepositSnapshot {
  /** Villanın kendi para birimindeki depozito. */
  readonly original: Money;
  /** Rezervasyon anındaki TRY karşılığı; kur yoksa null (gösterilmez, sessizce 0 yazılmaz). */
  readonly inTry: Money | null;
}

/**
 * Hasar depozitosu rezervasyon anında dondurulur. Toplama dahil DEĞİLDİR;
 * girişte ayrıca alınır ve hasar yoksa iade edilir. Depozito yoksa null.
 */
export function depositSnapshot(
  deposit: Money | null,
  rates: ExchangeRates,
): DepositSnapshot | null {
  if (!deposit || deposit.amount <= 0) return null;
  if (deposit.currency === "TRY") return { original: deposit, inTry: deposit };
  return {
    original: deposit,
    inTry: hasRate(rates, deposit.currency) ? convert(deposit, "TRY", rates) : null,
  };
}
