import { describe, expect, it } from "vitest";
import { EnvError, loadEnv } from "../src/env.ts";

const valid = {
  DATABASE_URL: "postgres://u:p@localhost:5432/villa",
  REDIS_URL: "redis://localhost:6379",
  ADMIN_ORIGIN: "https://admin.example.com/",
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
};

describe("loadEnv", () => {
  it("geçerli yapılandırmayı varsayılanlarla tamamlar", () => {
    const env = loadEnv(valid);
    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe("development");
    expect(env.DATABASE_POOL_MAX).toBe(10);
    expect(env.ADMIN_ORIGIN).toBe("https://admin.example.com");
    expect(env.TRUST_PROXY).toBe(false);
  });

  it("zorunlu değerlerden biri yoksa açılışta hata verir (fail-fast)", () => {
    expect(() => loadEnv({})).toThrow(EnvError);
    for (const key of Object.keys(valid)) {
      const partial = Object.fromEntries(Object.entries(valid).filter(([k]) => k !== key));
      expect(() => loadEnv(partial)).toThrow(new RegExp(key));
    }
  });

  it("postgres dışı bir bağlantı adresini reddeder", () => {
    expect(() => loadEnv({ ...valid, DATABASE_URL: "mysql://localhost/villa" })).toThrow(
      /DATABASE_URL/,
    );
  });

  it("geçersiz port değerini reddeder", () => {
    expect(() => loadEnv({ ...valid, PORT: "99999" })).toThrow(/PORT/);
  });

  it("şifreleme anahtarı 32 bayt değilse reddeder", () => {
    expect(() =>
      loadEnv({ ...valid, DATA_ENCRYPTION_KEY: Buffer.alloc(16).toString("base64") }),
    ).toThrow(/DATA_ENCRYPTION_KEY/);
  });
});
