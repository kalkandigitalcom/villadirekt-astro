import { describe, expect, it } from "vitest";
import { ApiErrorBodySchema, HealthResponseSchema } from "@villa/contracts";
import { createApp } from "../src/app.ts";

const ok = async () => true;
const fail = async () => false;

describe("health uç noktaları", () => {
  it("/health/live bağımlılıklara bakmadan 200 döner", async () => {
    const app = createApp({ version: "test", healthChecks: { database: fail } });
    const res = await app.request("/health/live");
    expect(res.status).toBe(200);
  });

  it("/health/ready tüm kontroller başarılıysa sözleşmeye uygun 200 döner", async () => {
    const app = createApp({ version: "1.2.3", healthChecks: { database: ok } });
    const res = await app.request("/health/ready");
    expect(res.status).toBe(200);
    expect(HealthResponseSchema.parse(await res.json())).toEqual({
      status: "ok",
      version: "1.2.3",
      checks: { database: "ok" },
    });
  });

  it("/health/ready bir kontrol başarısızsa 503 ve 'degraded' döner", async () => {
    const app = createApp({ version: "t", healthChecks: { database: fail } });
    const res = await app.request("/health/ready");
    expect(res.status).toBe(503);
    expect(HealthResponseSchema.parse(await res.json()).status).toBe("degraded");
  });

  it("fırlatan kontrolü 'fail' sayar, süreci düşürmez", async () => {
    const app = createApp({
      version: "t",
      healthChecks: { database: () => Promise.reject(new Error("bağlantı yok")) },
    });
    const res = await app.request("/health/ready");
    expect(res.status).toBe(503);
  });
});

describe("hata sözleşmesi", () => {
  it("bilinmeyen rota ApiErrorBody biçiminde 404 döner", async () => {
    const app = createApp({ version: "t", healthChecks: {} });
    const res = await app.request("/yok-boyle-bir-yer");
    expect(res.status).toBe(404);
    const body = ApiErrorBodySchema.parse(await res.json());
    expect(body.error.code).toBe("NOT_FOUND");
    expect(body.error.requestId).toBe(res.headers.get("x-request-id"));
  });
});

describe("güvenlik başlıkları", () => {
  it("her yanıtta temel güvenlik başlıkları bulunur", async () => {
    const app = createApp({ version: "t", healthChecks: {} });
    const res = await app.request("/health/live");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(res.headers.get("strict-transport-security")).toContain("max-age=");
  });
});
