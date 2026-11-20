import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { currency, daterange, id, minor, timestamps } from "./_shared.ts";
import { users } from "./identity.ts";
import { villas } from "./villas.ts";

/**
 * Gecelik fiyat dönemleri. `period` yarı açık `[başlangıç, bitiş)`; dönemdeki her gecenin
 * fiyatı `nightly_minor`. Aynı villada dönemler ÇAKIŞAMAZ (EXCLUDE, migration 0001; FYT-06).
 * 0 tutar "fiyatsız" demektir.
 */
export const villaPrices = pgTable(
  "villa_prices",
  {
    id: id(),
    villaId: uuid()
      .notNull()
      .references(() => villas.id, { onDelete: "cascade" }),
    period: daterange().notNull(),
    nightlyMinor: minor().notNull(),
    currency: currency().notNull(),
    ...timestamps(),
  },
  (t) => [
    index("villa_prices_villa_idx").on(t.villaId),
    check(
      "villa_prices_period_not_empty",
      sql`NOT isempty(${t.period}) AND NOT upper_inf(${t.period}) AND NOT lower_inf(${t.period})`,
    ),
    check("villa_prices_amount_nonneg", sql`${t.nightlyMinor} >= 0`),
  ],
);

export const discountKind = pgEnum("discount_kind", ["percent", "fixed"]);

/**
 * İndirim / özel fiyat dönemleri — fiyatın üzerine ayrı katman.
 *   percent → `percent_bp` (baz puan, %20 = 2000)
 *   fixed   → `fixed_minor` + `fixed_currency`: o gecenin NİHAİ özel fiyatı
 * Aynı villada dönemler çakışamaz (EXCLUDE).
 */
export const villaDiscounts = pgTable(
  "villa_discounts",
  {
    id: id(),
    villaId: uuid()
      .notNull()
      .references(() => villas.id, { onDelete: "cascade" }),
    period: daterange().notNull(),
    kind: discountKind().notNull(),
    percentBp: integer(),
    fixedMinor: minor(),
    fixedCurrency: currency(),
    ...timestamps(),
  },
  (t) => [
    index("villa_discounts_villa_idx").on(t.villaId),
    check(
      "villa_discounts_period_not_empty",
      sql`NOT isempty(${t.period}) AND NOT upper_inf(${t.period}) AND NOT lower_inf(${t.period})`,
    ),
    check(
      "villa_discounts_shape",
      sql`(${t.kind} = 'percent' AND ${t.percentBp} BETWEEN 1 AND 10000 AND ${t.fixedMinor} IS NULL AND ${t.fixedCurrency} IS NULL)
       OR (${t.kind} = 'fixed' AND ${t.fixedMinor} > 0 AND ${t.fixedCurrency} IS NOT NULL AND ${t.percentBp} IS NULL)`,
    ),
  ],
);

export const rateSource = pgEnum("rate_source", ["manual", "tcmb"]);

/**
 * Güncel kurlar: 1 birim = `rate` TRY. TRY satırı yoktur (pivot).
 * Kur yoksa fiyat HESAPLANMAZ (PRA-02); tahmini değer üretilmez.
 *
 * Kaynak ayrımı (karar 2026-11-20): `rate` fiyatlamada kullanılan ETKİN kurdur; `source` onun kaynağıdır.
 * TCMB işi son TCMB kurunu her zaman `tcmb_rate`'e yazar; `rate`'i yalnız kaynak 'tcmb' ise değiştirir.
 * Manuel kur aktifken (source = 'manual') otomatik iş etkin kuru DEĞİŞTİRMEZ. Admin manuel kuru kaldırınca
 * etkin kur son TCMB kuruna döner.
 */
export const exchangeRates = pgTable(
  "exchange_rates",
  {
    currency: currency().primaryKey(),
    rate: numeric({ precision: 18, scale: 8 }).notNull(),
    source: rateSource().notNull(),
    fetchedAt: timestamp({ withTimezone: true }).notNull(),
    /** Son TCMB kuru (manuel kur aktifken de güncellenir). */
    tcmbRate: numeric({ precision: 18, scale: 8 }),
    tcmbFetchedAt: timestamp({ withTimezone: true }),
    manualSetByUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [
    check("exchange_rates_not_try", sql`${t.currency} <> 'TRY'`),
    check("exchange_rates_positive", sql`${t.rate} > 0`),
    check("exchange_rates_tcmb_positive", sql`${t.tcmbRate} IS NULL OR ${t.tcmbRate} > 0`),
    check(
      "exchange_rates_tcmb_consistent",
      sql`${t.source} <> 'tcmb' OR (${t.tcmbRate} IS NOT NULL AND ${t.rate} = ${t.tcmbRate})`,
    ),
  ],
);

/** Kur geçmişi (PRA-04): rezervasyondaki kurun kaynağı ve tarihsel raporlar için. */
export const exchangeRateHistory = pgTable(
  "exchange_rate_history",
  {
    id: id(),
    currency: currency().notNull(),
    rate: numeric({ precision: 18, scale: 8 }).notNull(),
    source: rateSource().notNull(),
    fetchedAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [
    index("exchange_rate_history_currency_idx").on(t.currency, t.fetchedAt.desc()),
    check("exchange_rate_history_not_try", sql`${t.currency} <> 'TRY'`),
    check("exchange_rate_history_positive", sql`${t.rate} > 0`),
  ],
);
