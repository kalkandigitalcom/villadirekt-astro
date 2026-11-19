import { sql } from "drizzle-orm";
import { bigint, customType, pgEnum, timestamp, uuid } from "drizzle-orm/pg-core";

/*
 * ORTAK ŞEMA YAPI TAŞLARI
 *
 * Kolon adları TypeScript'te camelCase yazılır; veritabanında snake_case olur
 * (client ve drizzle-kit `casing: "snake_case"` ile yapılandırılmıştır).
 */

/** Birincil anahtar. Eski kayıtların id'leri veri aktarımında AYNEN korunur. */
export const id = () =>
  uuid()
    .primaryKey()
    .default(sql`gen_random_uuid()`);

export const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
/** Her güncellemede `set_updated_at` trigger'ı tarafından yenilenir (bkz. migration 0001). */
export const updatedAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

export const timestamps = () => ({ createdAt: createdAt(), updatedAt: updatedAt() });

/** Kuruş (en küçük birim) cinsinden tutar. Float yok (ADR 0003). */
export const minor = () => bigint({ mode: "number" });

export const currency = pgEnum("currency", ["TRY", "USD", "EUR", "GBP"]);

/**
 * Yarı açık tarih aralığı `[başlangıç, bitiş)`. PostgreSQL `daterange`.
 * Metin biçimi: "[2026-10-01,2026-10-05)". Boş aralık CHECK ile yasaklanır.
 */
export const daterange = customType<{ data: string; driverData: string }>({
  dataType: () => "daterange",
});

/** Büyük/küçük harf duyarsız metin (e-posta). `citext` eklentisi gerekir. */
export const citext = customType<{ data: string; driverData: string }>({
  dataType: () => "citext",
});

/** Şifreli alan: uygulama AES-256-GCM ile şifreler; DB yalnız baytları saklar. */
export const encrypted = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});
