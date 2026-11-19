import { describe, expect, it } from "vitest";
import { ApiErrorBodySchema, ERROR_CODES, ERROR_HTTP_STATUS } from "../src/index.ts";

describe("ApiErrorBody sözleşmesi", () => {
  it("geçerli bir doğrulama hatasını kabul eder", () => {
    const body = {
      error: {
        code: "VALIDATION_FAILED",
        message: "Geçersiz istek",
        requestId: "req_1",
        issues: [{ path: "email", message: "Geçersiz e-posta" }],
      },
    };
    expect(ApiErrorBodySchema.parse(body)).toEqual(body);
  });

  it("bilinmeyen hata kodunu reddeder", () => {
    const result = ApiErrorBodySchema.safeParse({
      error: { code: "TEAPOT", message: "x", requestId: "r" },
    });
    expect(result.success).toBe(false);
  });

  it("her hata kodunun bir HTTP durum karşılığı vardır", () => {
    for (const code of ERROR_CODES) {
      expect(ERROR_HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
    }
  });
});
