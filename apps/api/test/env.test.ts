import { describe, expect, it } from "vitest";
import { EnvError, loadEnv } from "../src/env.ts";

const valid = {
  DATABASE_URL: "postgres://u:p@localhost:5432/villa",
  REDIS_URL: "redis://localhost:6379",
  ADMIN_ORIGIN: "https://admin.example.com/",
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  R2_ACCOUNT_ID: "acc",
  R2_ACCESS_KEY_ID: "id",
  R2_SECRET_ACCESS_KEY: "secret",
  R2_PUBLIC_BUCKET: "media-public",
  R2_PRIVATE_BUCKET: "media-private",
  MEDIA_PUBLIC_BASE_URL: "https://media.example.com",
  RESEND_API_KEY: "re_test_12345678",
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

  it("bellek deposu üretimde yasak; kovalar farklı olmalı", () => {
    expect(() => loadEnv({ ...valid, NODE_ENV: "production", STORAGE_DRIVER: "memory" })).toThrow(
      /STORAGE_DRIVER/,
    );
    expect(() => loadEnv({ ...valid, R2_PRIVATE_BUCKET: "media-public" })).toThrow(
      /R2_PRIVATE_BUCKET/,
    );
    const dev = loadEnv({
      DATABASE_URL: valid.DATABASE_URL,
      REDIS_URL: valid.REDIS_URL,
      ADMIN_ORIGIN: valid.ADMIN_ORIGIN,
      DATA_ENCRYPTION_KEY: valid.DATA_ENCRYPTION_KEY,
      STORAGE_DRIVER: "memory",
      MAIL_DRIVER: "memory",
    });
    expect(dev.STORAGE_DRIVER).toBe("memory");
  });

  it("yerel dosya deposu: geliştirmede R2 değişkeni istemez; üretimde yasak; görsel adresi tabanı gerekir", () => {
    const base = {
      DATABASE_URL: valid.DATABASE_URL,
      REDIS_URL: valid.REDIS_URL,
      ADMIN_ORIGIN: valid.ADMIN_ORIGIN,
      DATA_ENCRYPTION_KEY: valid.DATA_ENCRYPTION_KEY,
      STORAGE_DRIVER: "local",
      MAIL_DRIVER: "memory",
    };
    const dev = loadEnv({ ...base, PUBLIC_SITE_ORIGIN: "http://127.0.0.1:4321" });
    expect(dev.STORAGE_DRIVER).toBe("local");
    expect(() => loadEnv(base)).toThrow(/PUBLIC_SITE_ORIGIN/);
    expect(() =>
      loadEnv({
        ...valid,
        NODE_ENV: "production",
        STORAGE_DRIVER: "local",
        PUBLIC_SITE_ORIGIN: "https://x.com",
      }),
    ).toThrow(/STORAGE_DRIVER/);
  });

  it("önceki şifreleme anahtarları: biçim ve kimlik çakışması", () => {
    const k = Buffer.alloc(32, 3).toString("base64");
    expect(
      loadEnv({ ...valid, DATA_ENCRYPTION_KEY_ID: "2", DATA_ENCRYPTION_PREVIOUS_KEYS: `1:${k}` })
        .DATA_ENCRYPTION_PREVIOUS_KEYS,
    ).toHaveLength(1);
    expect(() => loadEnv({ ...valid, DATA_ENCRYPTION_PREVIOUS_KEYS: "bozuk" })).toThrow(
      /DATA_ENCRYPTION_PREVIOUS_KEYS/,
    );
    expect(() => loadEnv({ ...valid, DATA_ENCRYPTION_PREVIOUS_KEYS: `1:${k}` })).toThrow(
      /aynı olamaz/,
    );
  });

  it("şifreleme anahtarı 32 bayt değilse reddeder", () => {
    expect(() =>
      loadEnv({ ...valid, DATA_ENCRYPTION_KEY: Buffer.alloc(16).toString("base64") }),
    ).toThrow(/DATA_ENCRYPTION_KEY/);
  });

  it("mail: üretimde bellek taşıyıcısı ve anahtarsız Resend reddedilir; bildirim adresleri doğrulanır", () => {
    expect(() => loadEnv({ ...valid, NODE_ENV: "production", MAIL_DRIVER: "memory" })).toThrow(
      /MAIL_DRIVER/,
    );
    const { RESEND_API_KEY: _k, ...noKey } = valid;
    expect(() => loadEnv(noKey)).toThrow(/RESEND_API_KEY/);
    expect(loadEnv({ ...noKey, MAIL_DRIVER: "memory" }).MAIL_DRIVER).toBe("memory");
    expect(
      loadEnv({ ...valid, MAIL_ADMIN_NOTIFY_TO: "a@x.com, b@y.com" }).MAIL_ADMIN_NOTIFY_TO,
    ).toEqual(["a@x.com", "b@y.com"]);
    expect(() => loadEnv({ ...valid, MAIL_ADMIN_NOTIFY_TO: "a@x.com,yanlis" })).toThrow(
      /MAIL_ADMIN_NOTIFY_TO/,
    );
    expect(() => loadEnv({ ...valid, PUBLIC_API_ORIGIN: "http://api.example.com" })).toThrow(
      /PUBLIC_API_ORIGIN/,
    );
  });

  it("mail: paused üretimde anahtarsız çalışır; boş değerler tanımsız sayılır", () => {
    const { RESEND_API_KEY: _k, ...noKey } = valid;
    const env = loadEnv({
      ...noKey,
      NODE_ENV: "production",
      MAIL_DRIVER: "paused",
      RESEND_API_KEY: "",
      MAIL_FROM: "",
    });
    expect(env.MAIL_DRIVER).toBe("paused");
    expect(env.RESEND_API_KEY).toBeUndefined();
    expect(env.MAIL_FROM).toBeUndefined();
    expect(() => loadEnv({ ...noKey, RESEND_API_KEY: "" })).toThrow(/RESEND_API_KEY/);
  });
});
