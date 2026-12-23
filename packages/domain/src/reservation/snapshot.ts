import type { ExchangeRates } from "../money/exchange.ts";
import { money, percentOf, type BasisPoints, type Currency, type Money } from "../money/money.ts";
import { paymentPlan, type PaymentPreference } from "../pricing/payment.ts";
import type { QuoteAvailable } from "../pricing/quote.ts";
import { depositSnapshot } from "./deposit.ts";

/**
 * REZERVASYON FİNANSAL SNAPSHOT'I — rezervasyon anında dondurulan tüm tutarlar (kuruş, tam sayı).
 * Villa fiyatı, kur veya oranlar sonradan değişse de rezervasyonun tutarları değişmez.
 *
 * Kaynak: `quoteStay(…, currency: "TRY")` sonucu (public talep ve admin kaydı). Ön ödeme, kalan, komisyon ve
 * depozito aynı kurallarla hesaplanır. Rezervasyona özel indirim ayrıca uygulanır (`applySpecialDiscount`).
 */
export interface ReservationSnapshot {
  readonly quoteCurrency: Currency;
  /** 1 birim quoteCurrency = N TRY (8 hane metin); TRY ise null. */
  readonly exchangeRate: string | null;
  readonly accommodationOriginalMinor: number | null;
  readonly accommodationTryMinor: number;
  readonly accommodationBeforeDiscountTryMinor: number | null;
  readonly discountKind: "percent" | "fixed" | null;
  readonly discountPercentBp: number | null;
  readonly discountFixedMinor: number | null;
  readonly discountCurrency: Currency | null;
  readonly discountAmountTryMinor: number | null;
  readonly cleaningOriginalMinor: number | null;
  readonly cleaningCurrency: Currency | null;
  readonly cleaningTryMinor: number;
  readonly poolHeatingRequested: boolean;
  readonly poolHeatingOriginalMinor: number | null;
  readonly poolHeatingCurrency: Currency | null;
  readonly poolHeatingTryMinor: number;
  readonly totalTryMinor: number;
  readonly prepaymentTryMinor: number;
  readonly remainingTryMinor: number;
  readonly depositOriginalMinor: number | null;
  readonly depositCurrency: Currency | null;
  readonly depositTryMinor: number | null;
  readonly commissionRateBp: number;
  readonly commissionTryMinor: number;
}

export interface SnapshotTerms {
  readonly preference: PaymentPreference;
  /** Elle girilen şimdi ödenecek tutar (yalnız ön ödeme tercihinde; boşsa otomatik). */
  readonly manualPrepayment?: Money | null | undefined;
  readonly prepaymentRate: BasisPoints;
  readonly commissionRateBp: BasisPoints;
  readonly deposit: Money | null;
  readonly rates: ExchangeRates;
}

/** Ölçeklenmiş kuru 8 haneli metne çevirir (veritabanı `numeric(18,8)`). */
function rateText(rates: ExchangeRates, currency: Currency): string | null {
  if (currency === "TRY") return null;
  const scaled = rates.scaled[currency];
  if (scaled === undefined) return null;
  const whole = scaled / 100_000_000n;
  const fraction = (scaled % 100_000_000n).toString().padStart(8, "0");
  return `${whole}.${fraction}`;
}

function common(total: Money, accommodation: Money, terms: SnapshotTerms) {
  const plan = paymentPlan({
    accommodation,
    total,
    prepaymentRate: terms.prepaymentRate,
    preference: terms.preference,
    manualPrepayment: terms.manualPrepayment ?? null,
  });
  const deposit = depositSnapshot(terms.deposit, terms.rates);
  return {
    totalTryMinor: total.amount,
    // Eski sistemle aynı: kayıtlı "ön ödeme" = şimdi ödenecek tutar (tam ödemede toplam); kalan = toplam − bu.
    prepaymentTryMinor: plan.payNow.amount,
    remainingTryMinor: plan.remainingOnArrival.amount,
    depositOriginalMinor: deposit?.original.amount ?? null,
    depositCurrency: deposit?.original.currency ?? null,
    depositTryMinor: deposit?.inTry?.amount ?? null,
    commissionRateBp: terms.commissionRateBp,
    commissionTryMinor: total.amount > 0 ? percentOf(total, terms.commissionRateBp).amount : 0,
  };
}

export function snapshotFromQuote(
  quote: QuoteAvailable,
  terms: SnapshotTerms,
): ReservationSnapshot {
  if (quote.currency !== "TRY") throw new Error("Snapshot TRY teklifinden üretilir");
  const [onlyOriginal, ...more] = quote.accommodationOriginal;
  const rule = quote.discount?.rule ?? null;
  /* Para birimi ve kur, gecelik fiyatların GERÇEK para biriminden alınır (eski sistemle aynı: original_currency
     = fiyatın para birimi). Konaklama farklı para birimli dönemlere yayılıyorsa tek bir "orijinal" para birimi
     yoktur: TRY yazılır (tutarlar zaten TRY'ye çevrilmiş; kur yok). */
  const stayCurrency: Currency = onlyOriginal && more.length === 0 ? onlyOriginal.currency : "TRY";
  return {
    quoteCurrency: stayCurrency,
    exchangeRate: rateText(terms.rates, stayCurrency),
    accommodationOriginalMinor: onlyOriginal && more.length === 0 ? onlyOriginal.amount : null,
    accommodationTryMinor: quote.accommodation.amount,
    accommodationBeforeDiscountTryMinor: quote.accommodationBeforeDiscount.amount,
    discountKind: rule?.kind ?? null,
    discountPercentBp: rule?.kind === "percent" ? rule.basisPoints : null,
    discountFixedMinor: rule?.kind === "fixed" ? rule.nightly.amount : null,
    discountCurrency: rule?.kind === "fixed" ? rule.nightly.currency : null,
    discountAmountTryMinor: quote.discount ? quote.discount.amount.amount : null,
    cleaningOriginalMinor: quote.cleaningOriginal?.amount ?? null,
    cleaningCurrency: quote.cleaningOriginal?.currency ?? null,
    cleaningTryMinor: quote.cleaning.amount,
    poolHeatingRequested: quote.poolHeating.requested,
    poolHeatingOriginalMinor: quote.poolHeating.original?.amount ?? null,
    poolHeatingCurrency: quote.poolHeating.original?.currency ?? null,
    poolHeatingTryMinor: quote.poolHeating.total.amount,
    ...common(quote.total, quote.accommodation, terms),
  };
}

/**
 * Kayıtlı tutarlardan ödeme bölümü (yeniden fiyatlama YOK — kur ve tutarlar korunur). Ödeme tercihi veya elle
 * ön ödeme değişince yalnız şimdi ödenecek / girişte ödenecek yeniden hesaplanır (eski sistemde
 * `getPaymentDisplayValues` + `accommodationBase`).
 */
export function paymentSplit(input: {
  readonly totalTryMinor: number;
  readonly cleaningTryMinor: number;
  readonly poolHeatingTryMinor: number;
  readonly prepaymentRate: BasisPoints;
  readonly preference: PaymentPreference;
  readonly manualPrepaymentTryMinor?: number | null | undefined;
}): { prepaymentTryMinor: number; remainingTryMinor: number; autoPrepaymentTryMinor: number } {
  const total = money(input.totalTryMinor, "TRY");
  const base = money(
    Math.max(input.totalTryMinor - input.cleaningTryMinor - input.poolHeatingTryMinor, 0),
    "TRY",
  );
  const plan = paymentPlan({
    accommodation: base,
    total,
    prepaymentRate: input.prepaymentRate,
    preference: input.preference,
    manualPrepayment:
      input.manualPrepaymentTryMinor === null || input.manualPrepaymentTryMinor === undefined
        ? null
        : money(input.manualPrepaymentTryMinor, "TRY"),
  });
  return {
    prepaymentTryMinor: plan.payNow.amount,
    remainingTryMinor: plan.remainingOnArrival.amount,
    autoPrepaymentTryMinor: plan.autoPrepayment.amount,
  };
}

/** Ödeme durumu (eski sistemle aynı): 0 → ödenmedi; toplamdan az → kısmi; toplam veya üzeri → tamamı. */
export type PaymentState = "unpaid" | "partial" | "paid";

export function paymentState(
  totalMinor: number,
  paidMinor: number,
): { state: PaymentState; balanceMinor: number } {
  const state: PaymentState =
    paidMinor <= 0 ? "unpaid" : paidMinor < totalMinor ? "partial" : "paid";
  return { state, balanceMinor: Math.max(totalMinor - paidMinor, 0) };
}

/**
 * REZERVASYONA ÖZEL İNDİRİM (villa fiyat dönemi indiriminden ayrı; admin elle girer). İndirimi kimin
 * karşıladığına göre ödemenin farklı bölümünden düşer:
 *   - Emlak sahibi indirimi: kapıda ödemeden düşer (ön ödeme sabit). Temizlik ve havuz ısıtma hariç tutar
 *     üzerinden; en fazla kapıda ödeme kadar.
 *   - Firma indirimi: yalnız ön ödemeden düşer (kapıda ödeme sabit); en fazla ön ödeme kadar. Firmanın
 *     payından verildiği için komisyondan da düşer.
 * Toplam = indirimsiz toplam − ikisi. Girdi tutarları indirimsiz (taban) tutarlardır.
 */
export interface SpecialDiscount {
  readonly ownerTryMinor: number;
  readonly companyTryMinor: number;
}

export interface DiscountBase {
  readonly totalTryMinor: number;
  readonly cleaningTryMinor: number;
  readonly poolHeatingTryMinor: number;
  readonly prepaymentTryMinor: number;
  readonly remainingTryMinor: number;
  readonly commissionTryMinor: number | null;
}

/** Emlak sahibi ve firma indirimi için en yüksek tutarlar (kuruş). */
export function specialDiscountLimits(base: DiscountBase): { owner: number; company: number } {
  const discountable = Math.max(
    base.totalTryMinor - base.cleaningTryMinor - base.poolHeatingTryMinor,
    0,
  );
  return {
    owner: Math.max(Math.min(base.remainingTryMinor, discountable), 0),
    company: Math.max(base.prepaymentTryMinor, 0),
  };
}

/** Sınır aşımları (alan yolu + Türkçe mesaj); boşsa indirim uygulanabilir. */
export function specialDiscountIssues(
  base: DiscountBase,
  d: SpecialDiscount,
): { path: "specialDiscount.owner" | "specialDiscount.company"; message: string }[] {
  const lim = specialDiscountLimits(base);
  const tl = (m: number) =>
    `${(m / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
  const issues: ReturnType<typeof specialDiscountIssues> = [];
  if (!Number.isSafeInteger(d.ownerTryMinor) || d.ownerTryMinor < 0)
    issues.push({ path: "specialDiscount.owner", message: "Geçerli bir tutar girin" });
  else if (d.ownerTryMinor > lim.owner)
    issues.push({
      path: "specialDiscount.owner",
      message:
        lim.owner === 0
          ? "Kapıda ödeme olmadığı için emlak sahibi indirimi uygulanamaz"
          : `Emlak sahibi indirimi en fazla kapıda ödeme kadar olabilir (${tl(lim.owner)})`,
    });
  if (!Number.isSafeInteger(d.companyTryMinor) || d.companyTryMinor < 0)
    issues.push({ path: "specialDiscount.company", message: "Geçerli bir tutar girin" });
  else if (d.companyTryMinor > lim.company)
    issues.push({
      path: "specialDiscount.company",
      message: `Firma indirimi en fazla ön ödeme kadar olabilir (${tl(lim.company)})`,
    });
  return issues;
}

/** İndirimli tutarlar. Sınırlar önceden `specialDiscountIssues` ile denetlenmelidir. */
export function applySpecialDiscount(
  base: DiscountBase,
  d: SpecialDiscount,
): {
  totalTryMinor: number;
  prepaymentTryMinor: number;
  remainingTryMinor: number;
  commissionTryMinor: number | null;
} {
  if (specialDiscountIssues(base, d).length > 0) throw new Error("Özel indirim sınırları aşıldı");
  return {
    totalTryMinor: base.totalTryMinor - d.ownerTryMinor - d.companyTryMinor,
    prepaymentTryMinor: base.prepaymentTryMinor - d.companyTryMinor,
    remainingTryMinor: base.remainingTryMinor - d.ownerTryMinor,
    commissionTryMinor:
      base.commissionTryMinor === null
        ? null
        : Math.max(base.commissionTryMinor - d.companyTryMinor, 0),
  };
}
