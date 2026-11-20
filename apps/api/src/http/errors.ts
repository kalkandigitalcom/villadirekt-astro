import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { ERROR_HTTP_STATUS, type ApiErrorBody, type ErrorCode } from "@villa/contracts";
import { pgError } from "./db.ts";

/**
 * Uygulama içinde bilinçli olarak fırlatılan hata. Mesaj kullanıcıya
 * gösterilebilir olmalıdır; iç ayrıntı (SQL, stack) ASLA mesaja konmaz.
 */
export class AppError extends Error {
  override readonly name = "AppError";
  /** Yanıta eklenecek başlıklar (ör. Retry-After). */
  readonly headers: Record<string, string> = {};
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly issues?: ApiErrorBody["error"]["issues"],
  ) {
    super(message);
  }
}

function body(
  c: Context,
  code: ErrorCode,
  message: string,
  issues?: ApiErrorBody["error"]["issues"],
) {
  const error: ApiErrorBody["error"] = { code, message, requestId: c.get("requestId") };
  if (issues) error.issues = issues;
  return c.json<ApiErrorBody>({ error }, ERROR_HTTP_STATUS[code]);
}

/**
 * Veritabanının bilinçli olarak fırlattığı kural ihlalleri (bkz. 0001_integrity_rules.sql).
 * API kontrolleri bunları normalde önceden yakalar; buraya düşmesi savunma derinliğinin çalıştığını gösterir.
 */
const DB_RULES: Record<string, [ErrorCode, string]> = {
  authz_actor_required: ["FORBIDDEN", "Bu işlem için yetkiniz yok."],
  authz_permission_denied: ["FORBIDDEN", "Bu işlem için yetkiniz yok."],
  authz_self_modification: [
    "FORBIDDEN",
    "Kendi yetkilerinizi veya hesabınızı bu yolla değiştiremezsiniz.",
  ],
  authz_escalation: ["FORBIDDEN", "Sahip olmadığınız bir yetkiyi veremez veya kaldıramazsınız."],
  authz_super_admin_only: ["FORBIDDEN", "Bu işlemi yalnız bir Super Admin yapabilir."],
  authz_deny_on_super_admin: ["CONFLICT", "Super Admin'e kısıtlama tanımlanamaz."],
  authz_protected_role: ["FORBIDDEN", "Super Admin rolü değiştirilemez."],
  authz_last_super_admin: ["CONFLICT", "En az bir aktif Super Admin kalmalıdır."],
  villa_blocks_external_conflict: [
    "CONFLICT",
    "Seçilen tarihler harici bir takvimde (başka kanal) dolu.",
  ],
  reservation_invalid_status_transition: ["CONFLICT", "Bu durum değişikliğine izin verilmiyor."],
  reservation_paid_via_ledger_only: ["FORBIDDEN", "Tutarlar yalnız ödeme defteriyle değişir."],
  reservation_villa_deleted: ["CONFLICT", "Silinmiş villaya rezervasyon girilemez."],
  reservation_payments_append_only: [
    "CONFLICT",
    "Ödeme kaydı değiştirilemez; yalnız bir kez iptal edilebilir.",
  ],
  villas_default_translation_required: [
    "CONFLICT",
    "Yayındaki villanın varsayılan dilde başlığı olmalı.",
  ],
};

/** Adı bilinen kısıtların kullanıcı mesajları. */
const CONSTRAINTS: Record<string, [ErrorCode, string]> = {
  villa_blocks_no_overlap: [
    "CONFLICT",
    "Seçilen tarihler dolu (başka bir rezervasyon veya kapatılmış dönem var).",
  ],
  reservations_confirmed_requires_payment: [
    "CONFLICT",
    "Onaylı rezervasyonda alınan tutar sıfır olamaz; önce rezervasyonu iptal edin.",
  ],
  reservations_amounts_nonneg: ["CONFLICT", "İade, alınan tutarı aşamaz."],
  reservations_deposit_balance: [
    "CONFLICT",
    "Depozito iadesi ve kesintisi alınan depozitoyu aşamaz.",
  ],
};

const PG_CODES: Record<string, [ErrorCode, string]> = {
  "23505": ["CONFLICT", "Bu kayıt zaten var."],
  "23503": ["CONFLICT", "Kayıt başka kayıtlarla ilişkili olduğu için bu işlem yapılamaz."],
  "23514": ["CONFLICT", "İşlem bir iş kuralını ihlal ediyor."],
  "23P01": ["CONFLICT", "Tarih aralığı mevcut bir kayıtla çakışıyor."],
  "42501": ["FORBIDDEN", "Bu işlem için yetkiniz yok."],
};

/** Tüm hataları tek sözleşmeye (ApiErrorBody) çevirir. Beklenmeyen hatanın ayrıntısı loglanır, istemciye sızmaz. */
export function handleError(err: Error, c: Context) {
  if (err instanceof AppError) {
    for (const [name, value] of Object.entries(err.headers)) c.header(name, value);
    return body(c, err.code, err.message, err.issues);
  }
  const pg = pgError(err);
  if (pg) {
    const mapped =
      DB_RULES[pg.message] ??
      (pg.constraint ? CONSTRAINTS[pg.constraint] : undefined) ??
      PG_CODES[pg.code];
    if (mapped) return body(c, mapped[0], mapped[1]);
  }
  if (err instanceof HTTPException) {
    if (err.status === 401) return body(c, "UNAUTHENTICATED", "Kimlik doğrulaması gerekli.");
    if (err.status === 403) return body(c, "FORBIDDEN", "Bu işlem için yetkiniz yok.");
    if (err.status === 404) return body(c, "NOT_FOUND", "Kaynak bulunamadı.");
    if (err.status === 429)
      return body(c, "RATE_LIMITED", "Çok fazla istek. Lütfen biraz bekleyin.");
    if (err.status < 500) return body(c, "VALIDATION_FAILED", "Geçersiz istek.");
  }
  console.error(
    JSON.stringify({
      level: "error",
      requestId: c.get("requestId"),
      msg: err.message,
      stack: err.stack,
    }),
  );
  return body(c, "INTERNAL", "Beklenmeyen bir hata oluştu.");
}

export function handleNotFound(c: Context) {
  return body(c, "NOT_FOUND", "Kaynak bulunamadı.");
}
