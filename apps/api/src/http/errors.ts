import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { ERROR_HTTP_STATUS, type ApiErrorBody, type ErrorCode } from "@villa/contracts";

/**
 * Uygulama içinde bilinçli olarak fırlatılan hata. Mesaj kullanıcıya
 * gösterilebilir olmalıdır; iç ayrıntı (SQL, stack) ASLA mesaja konmaz.
 */
export class AppError extends Error {
  override readonly name = "AppError";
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

/** Tüm hataları tek sözleşmeye (ApiErrorBody) çevirir. Beklenmeyen hatanın ayrıntısı loglanır, istemciye sızmaz. */
export function handleError(err: Error, c: Context) {
  if (err instanceof AppError) return body(c, err.code, err.message, err.issues);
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
