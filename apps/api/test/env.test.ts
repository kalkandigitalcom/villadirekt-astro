import { describe, expect, it } from "vitest";
import { EnvError, loadEnv } from "../src/env.ts";

describe("loadEnv", () => {
  it("geçerli yapılandırmayı varsayılanlarla tamamlar", () => {
    const env = loadEnv({ DATABASE_URL: "postgres://u:p@localhost:5432/villa" });
    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe("development");
    expect(env.DATABASE_POOL_MAX).toBe(10);
  });

  it("DATABASE_URL yoksa açılışta hata verir (fail-fast)", () => {
    expect(() => loadEnv({})).toThrow(EnvError);
  });

  it("postgres dışı bir bağlantı adresini reddeder", () => {
    expect(() => loadEnv({ DATABASE_URL: "mysql://localhost/villa" })).toThrow(/DATABASE_URL/);
  });

  it("geçersiz port değerini reddeder", () => {
    expect(() => loadEnv({ DATABASE_URL: "postgres://localhost/villa", PORT: "99999" })).toThrow(
      /PORT/,
    );
  });
});
