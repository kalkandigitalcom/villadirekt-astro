/**
 * KTB BELGE DURUM MAKİNESİ (eski sistemden aynen taşındı; davranış doğrulanmış).
 *
 * Kontrol sonucu: VALID | NOT_FOUND | INVALID | CHECK_FAILED. Villa durumu: son GÜVENİLİR sonuç veya UNCHECKED.
 * - CHECK_FAILED durumu ve inceleme işaretini DEĞİŞTİRMEZ; yalnız ardışık hata sayacı artar.
 * - Güvenilir sonuç durumu değiştirirse önceki durum ve değişim anı kaydedilir.
 * - NOT_FOUND / INVALID "inceleme gerekli" işaretler; hiçbiri otomatik işlem (pasife alma vb.) yapmaz.
 * - Belge numarası değiştiyse eski numaranın durumu yeniye taşınmaz (sıfırdan başlar).
 */
export type LicenseCheckResult = "VALID" | "NOT_FOUND" | "INVALID" | "CHECK_FAILED";
export type ReliableLicenseStatus = "VALID" | "NOT_FOUND" | "INVALID";
export type LicenseStatus = ReliableLicenseStatus | "UNCHECKED";

export interface LicenseState {
  documentNumberNormalized: string | null;
  currentStatus: LicenseStatus;
  previousStatus: LicenseStatus | null;
  statusChangedAt: Date | null;
  firstValidAt: Date | null;
  lastValidAt: Date | null;
  lastCheckedAt: Date | null;
  lastSuccessAt: Date | null;
  lastResultStatus: LicenseCheckResult | null;
  lastReasonCode: string | null;
  consecutiveFailures: number;
  consecutiveNotFound: number;
  consecutiveInvalid: number;
  reviewState: "ok" | "needs_review";
  reviewReason: string | null;
}

export function emptyLicenseState(documentNumber: string | null): LicenseState {
  return {
    documentNumberNormalized: documentNumber,
    currentStatus: "UNCHECKED",
    previousStatus: null,
    statusChangedAt: null,
    firstValidAt: null,
    lastValidAt: null,
    lastCheckedAt: null,
    lastSuccessAt: null,
    lastResultStatus: null,
    lastReasonCode: null,
    consecutiveFailures: 0,
    consecutiveNotFound: 0,
    consecutiveInvalid: 0,
    reviewState: "ok",
    reviewReason: null,
  };
}

const reliable = (s: LicenseStatus): s is ReliableLicenseStatus => s !== "UNCHECKED";

export function applyLicenseCheck(
  prev: LicenseState | null,
  input: {
    documentNumber: string | null;
    result: LicenseCheckResult;
    reasonCode: string | null;
    checkedAt: Date;
  },
): { next: LicenseState; previousReliable: ReliableLicenseStatus | null } {
  const base =
    prev && prev.documentNumberNormalized === input.documentNumber
      ? { ...prev }
      : emptyLicenseState(input.documentNumber);
  const previousReliable = reliable(base.currentStatus) ? base.currentStatus : null;
  const next: LicenseState = {
    ...base,
    documentNumberNormalized: input.documentNumber,
    lastCheckedAt: input.checkedAt,
    lastResultStatus: input.result,
    lastReasonCode: input.reasonCode,
  };
  if (input.result === "CHECK_FAILED") {
    next.consecutiveFailures = base.consecutiveFailures + 1;
    return { next, previousReliable };
  }
  const r = input.result;
  next.consecutiveFailures = 0;
  next.lastSuccessAt = input.checkedAt;
  if (base.currentStatus !== r) {
    next.previousStatus = previousReliable;
    next.statusChangedAt = input.checkedAt;
  }
  next.currentStatus = r;
  next.consecutiveNotFound =
    r === "NOT_FOUND" ? (base.currentStatus === "NOT_FOUND" ? base.consecutiveNotFound + 1 : 1) : 0;
  next.consecutiveInvalid =
    r === "INVALID" ? (base.currentStatus === "INVALID" ? base.consecutiveInvalid + 1 : 1) : 0;
  if (r === "VALID") {
    next.firstValidAt = base.firstValidAt ?? input.checkedAt;
    next.lastValidAt = input.checkedAt;
    next.reviewState = "ok";
    next.reviewReason = null;
  } else if (r === "NOT_FOUND") {
    next.reviewState = "needs_review";
    next.reviewReason = base.firstValidAt ? "not_found_after_valid" : "not_found";
  } else {
    next.reviewState = "needs_review";
    next.reviewReason = "invalid";
  }
  return { next, previousReliable };
}
