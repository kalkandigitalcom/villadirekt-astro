/**
 * Domain hatası: yalnız GEÇERSİZ GİRDİ veya İHLAL EDİLEN DEĞİŞMEZ (invariant)
 * için fırlatılır. "Fiyat yok", "tarih dolu" gibi olağan iş sonuçları hata
 * değildir; fonksiyonlar bunları sonuç nesnesi olarak döndürür.
 */
export type DomainErrorCode =
  | "INVALID_DATE"
  | "INVALID_RANGE"
  | "INVALID_AMOUNT"
  | "INVALID_CURRENCY"
  | "CURRENCY_MISMATCH"
  | "INVALID_EXCHANGE_RATE"
  | "MISSING_EXCHANGE_RATE"
  | "INVALID_PERCENT"
  | "INVALID_STATUS_TRANSITION";

export class DomainError extends Error {
  override readonly name = "DomainError";
  constructor(
    readonly code: DomainErrorCode,
    message: string,
  ) {
    super(message);
  }
}
