import {
  BUSINESS_TIME_ZONE,
  calendarDate,
  DomainError,
  evaluateStayRules,
  exchangeRates,
  findConflicts,
  fromDecimal,
  isValidIdentityOrPassport,
  maskEmail,
  maskFreeText,
  maskName,
  maskPhone,
  money,
  normalizePhone,
  parseStay,
  paymentState,
  quoteStay,
  snapshotFromCustomPrice,
  snapshotFromQuote,
  todayIn,
  type Block,
  type CalendarDate,
  type Currency,
  type DateRange,
  type ExchangeRateInput,
  type ExchangeRates,
  type QuoteAvailable,
  type ReservationSnapshot,
  type StayDatePolicy,
  type StayRuleViolation,
  type VillaPricing,
} from "@villa/domain";
import {
  exchangeRates as exchangeRatesTable,
  siteSettings,
  villaBlocks,
  villaDiscounts,
  villaPrices,
  villas,
} from "@villa/db/schema";
import { and, eq, sql } from "drizzle-orm";
import type { Database } from "@villa/db";
import type { Tx } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import type { DataCipher } from "../security/crypto.ts";
import { parseRange } from "../admin/villas-routes.ts";

/**
 * REZERVASYON ÇEKİRDEĞİ — admin ve public uçların ortak kuralları.
 *
 * Çakışma iki katmanda engellenir: (1) domain `findConflicts` anlaşılır hata için önceden kontrol
 * eder; (2) veritabanı (villa kilidi + EXCLUDE + harici takvim kontrolü) son sözü söyler. Aynı anda
 * gelen iki talepten yalnız biri kaydedilir; diğeri 409 alır.
 */
type Db = Database | Tx;

export interface BookingVilla {
  id: string;
  isActive: boolean;
  deletedAt: Date | null;
  maxGuests: number | null;
  minimumStayNights: number | null;
  pricingCurrency: Currency;
  prepaymentRateBp: number | null;
  commissionRateBp: number;
  depositMinor: number | null;
  depositCurrency: Currency;
  cleaningFeeMinor: number | null;
  cleaningCurrency: Currency;
  cleaningWaivedFromNights: number | null;
  poolHeatingFeeMinor: number | null;
  poolHeatingCurrency: Currency;
  poolHeatingMonths: number[] | null;
}

export async function bookingVilla(
  db: Db,
  villaId: string,
  options: { publicOnly: boolean },
): Promise<BookingVilla> {
  const [villa] = await db
    .select({
      id: villas.id,
      isActive: villas.isActive,
      deletedAt: villas.deletedAt,
      maxGuests: villas.maxGuests,
      minimumStayNights: villas.minimumStayNights,
      pricingCurrency: villas.pricingCurrency,
      prepaymentRateBp: villas.prepaymentRateBp,
      commissionRateBp: villas.commissionRateBp,
      depositMinor: villas.depositMinor,
      depositCurrency: villas.depositCurrency,
      cleaningFeeMinor: villas.cleaningFeeMinor,
      cleaningCurrency: villas.cleaningCurrency,
      cleaningWaivedFromNights: villas.cleaningWaivedFromNights,
      poolHeatingFeeMinor: villas.poolHeatingFeeMinor,
      poolHeatingCurrency: villas.poolHeatingCurrency,
      poolHeatingMonths: villas.poolHeatingMonths,
    })
    .from(villas)
    .where(eq(villas.id, villaId));
  if (!villa || villa.deletedAt || (options.publicOnly && !villa.isActive))
    throw new AppError(
      options.publicOnly ? "NOT_FOUND" : "VALIDATION_FAILED",
      "Villa bulunamadı.",
      [{ path: "villaId", message: "Villa bulunamadı" }],
    );
  return villa;
}

export async function siteTerms(db: Db) {
  const [s] = await db
    .select({
      prepaymentRateBp: siteSettings.prepaymentRateBp,
      maxStayNights: siteSettings.maxStayNights,
      orphanGapRuleEnabled: siteSettings.orphanGapRuleEnabled,
    })
    .from(siteSettings);
  return s ?? { prepaymentRateBp: 2000, maxStayNights: 90, orphanGapRuleEnabled: true };
}

export async function loadRates(db: Db): Promise<ExchangeRates> {
  const rows = await db
    .select({ currency: exchangeRatesTable.currency, rate: exchangeRatesTable.rate })
    .from(exchangeRatesTable);
  const input: ExchangeRateInput = {};
  for (const r of rows) if (r.currency !== "TRY") input[r.currency] = r.rate;
  return exchangeRates(input);
}

export async function villaPricing(db: Db, villa: BookingVilla): Promise<VillaPricing> {
  const prices = await db
    .select({
      period: villaPrices.period,
      nightlyMinor: villaPrices.nightlyMinor,
      currency: villaPrices.currency,
    })
    .from(villaPrices)
    .where(eq(villaPrices.villaId, villa.id));
  const discounts = await db
    .select()
    .from(villaDiscounts)
    .where(eq(villaDiscounts.villaId, villa.id));
  return {
    prices: prices.map((p) => ({
      period: parseRange(p.period),
      nightly: money(p.nightlyMinor, p.currency),
    })),
    discounts: discounts.map((x) =>
      x.kind === "percent"
        ? { period: parseRange(x.period), kind: "percent" as const, basisPoints: x.percentBp ?? 0 }
        : {
            period: parseRange(x.period),
            kind: "fixed" as const,
            nightly: money(x.fixedMinor ?? 0, x.fixedCurrency ?? "TRY"),
          },
    ),
    cleaning: villa.cleaningFeeMinor
      ? {
          fee: money(villa.cleaningFeeMinor, villa.cleaningCurrency),
          waivedFromNights: villa.cleaningWaivedFromNights,
        }
      : null,
    poolHeating: villa.poolHeatingFeeMinor
      ? {
          nightly: money(villa.poolHeatingFeeMinor, villa.poolHeatingCurrency),
          activeMonths: villa.poolHeatingMonths,
        }
      : null,
  };
}

/** Konaklama tarihleri; politika public (geçmiş yok) veya admin (geçmiş olabilir). Azami gece her ikisinde. */
export function parseStayOrThrow(
  checkIn: string,
  checkOut: string,
  policy: StayDatePolicy,
): DateRange {
  const parsed = parseStay(checkIn, checkOut, policy);
  if (parsed.ok) return parsed.stay;
  const messages = {
    REQUIRED: "Giriş ve çıkış tarihi zorunlu.",
    INVALID_FORMAT: "Tarih geçersiz.",
    INVALID_RANGE: "Çıkış girişten sonra olmalı.",
    IN_PAST: "Giriş tarihi geçmişte olamaz.",
    TOO_LONG: `En fazla ${policy.maxNights} gece rezervasyon yapılabilir.`,
  } as const;
  throw new AppError("VALIDATION_FAILED", messages[parsed.error], [
    {
      path:
        parsed.error === "TOO_LONG" || parsed.error === "INVALID_RANGE" ? "checkOut" : "checkIn",
      message: messages[parsed.error],
    },
  ]);
}

export function today(now: Date): CalendarDate {
  return todayIn(BUSINESS_TIME_ZONE, now);
}

/** Takvimi kapatan bloklar (rezervasyon, sahip, harici). Düzenlenen rezervasyonun kendi bloğu hariç tutulabilir. */
export async function villaBlocksFor(
  db: Db,
  villaId: string,
  window?: DateRange,
): Promise<(Block & { reservationId: string | null })[]> {
  const rows = await db
    .select({
      id: villaBlocks.id,
      kind: villaBlocks.kind,
      period: villaBlocks.period,
      reservationId: villaBlocks.reservationId,
    })
    .from(villaBlocks)
    .where(
      and(
        eq(villaBlocks.villaId, villaId),
        window
          ? sql`${villaBlocks.period} && daterange(${window.start}::date, ${window.end}::date)`
          : undefined,
      ),
    );
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    period: parseRange(r.period),
    reservationId: r.reservationId,
  }));
}

export async function assertAvailable(
  db: Db,
  villaId: string,
  stay: DateRange,
  ignoreReservationId?: string,
) {
  const blocks = await villaBlocksFor(db, villaId, stay);
  const conflicts = findConflicts(stay, blocks, {
    ignoreIds: ignoreReservationId ? [ignoreReservationId] : [],
  });
  if (conflicts.length > 0)
    throw new AppError("CONFLICT", "Seçilen tarihler dolu.", [
      { path: "checkIn", message: "Seçilen tarihlerde villa müsait değil" },
    ]);
}

const RULE_MESSAGES: Record<StayRuleViolation, string> = {
  MIN_STAY: "Minimum konaklama süresinin altında.",
  ORPHAN_GAP_BEFORE: "Seçim, girişten önce kiralanamayacak kadar kısa bir boşluk bırakıyor.",
  ORPHAN_GAP_AFTER: "Seçim, çıkıştan sonra kiralanamayacak kadar kısa bir boşluk bırakıyor.",
};

/** Minimum konaklama ve boş gün kuralları (DLL-03/04/05: sunucu da uygular). */
export async function stayRuleViolations(
  db: Db,
  villa: BookingVilla,
  stay: DateRange,
  now: Date,
  ignoreReservationId?: string,
) {
  const terms = await siteTerms(db);
  const blocks = (await villaBlocksFor(db, villa.id)).filter((b) => b.id !== ignoreReservationId);
  const result = evaluateStayRules({
    stay,
    blocks,
    minNights: villa.minimumStayNights,
    today: today(now),
    orphanRuleEnabled: terms.orphanGapRuleEnabled,
  });
  return result.violations.map((v) => ({
    code: v,
    message: RULE_MESSAGES[v],
    minNights: result.minNights,
  }));
}

export async function quoteOrThrow(
  db: Db,
  villa: BookingVilla,
  stay: DateRange,
  poolHeating: boolean,
): Promise<{ quote: QuoteAvailable; rates: ExchangeRates }> {
  const rates = await loadRates(db);
  try {
    const quote = quoteStay({
      stay,
      pricing: await villaPricing(db, villa),
      currency: "TRY",
      rates,
      poolHeatingRequested: poolHeating,
    });
    if (!quote.available)
      throw new AppError("CONFLICT", "Seçilen gecelerin bazıları için fiyat yok.", [
        { path: "checkIn", message: `Fiyatı olmayan geceler: ${quote.unpricedNights.join(", ")}` },
      ]);
    if (poolHeating && !quote.poolHeating.offered)
      throw new AppError("VALIDATION_FAILED", "Havuz ısıtma bu tarihlerde sunulmuyor.", [
        { path: "poolHeating", message: "Bu tarihlerde havuz ısıtma yok" },
      ]);
    return { quote, rates };
  } catch (error) {
    if (error instanceof DomainError && error.code === "MISSING_EXCHANGE_RATE")
      throw new AppError(
        "CONFLICT",
        "Döviz kuru tanımlı değil; fiyat hesaplanamıyor (tahmini kur kullanılmaz).",
      );
    throw error;
  }
}

export async function snapshotFor(
  db: Db,
  villa: BookingVilla,
  input: {
    quote: QuoteAvailable | null;
    rates: ExchangeRates;
    preference: "prepayment" | "full_payment";
    custom: { accommodation: string; cleaning: string; poolHeating: string } | null;
    poolHeating: boolean;
  },
): Promise<ReservationSnapshot> {
  const terms = await siteTerms(db);
  const snapshotTerms = {
    preference: input.preference,
    prepaymentRate: villa.prepaymentRateBp ?? terms.prepaymentRateBp,
    commissionRateBp: villa.commissionRateBp,
    deposit: villa.depositMinor ? money(villa.depositMinor, villa.depositCurrency) : null,
    rates: input.rates,
  };
  if (input.custom)
    return snapshotFromCustomPrice(
      {
        accommodationTryMinor: fromDecimal(input.custom.accommodation, "TRY").amount,
        cleaningTryMinor: fromDecimal(input.custom.cleaning, "TRY").amount,
        poolHeatingTryMinor: fromDecimal(input.custom.poolHeating, "TRY").amount,
        poolHeatingRequested: input.poolHeating,
      },
      villa.pricingCurrency,
      snapshotTerms,
    );
  if (!input.quote) throw new Error("teklif yok");
  return snapshotFromQuote(input.quote, villa.pricingCurrency, snapshotTerms);
}

/** Misafir alanlarını doğrular ve kayda hazırlar (telefon E.164, kimlik şifreli, kapasite). */
export function guestFields(
  input: {
    guestName: string;
    phone: string;
    phone2: string | null;
    email: string | null;
    identityNumber: string | null;
    country: string | null;
    city: string | null;
    address: string | null;
    guests: number;
    guestNames: string[];
    note: string | null;
  },
  villa: BookingVilla,
  cipher: DataCipher,
  options: { requireIdentity: boolean },
) {
  const issues: { path: string; message: string }[] = [];
  const phone = normalizePhone(input.phone);
  if (!phone) issues.push({ path: "phone", message: "Telefon uluslararası biçimde olmalı (+90…)" });
  const phone2 = input.phone2 ? normalizePhone(input.phone2) : null;
  if (input.phone2 && !phone2) issues.push({ path: "phone2", message: "Telefon geçersiz" });
  if (input.identityNumber && !isValidIdentityOrPassport(input.identityNumber))
    issues.push({
      path: "identityNumber",
      message: "TC kimlik (11 hane) veya pasaport numarası girin",
    });
  if (options.requireIdentity && !input.identityNumber)
    issues.push({ path: "identityNumber", message: "Kimlik veya pasaport numarası zorunlu" });
  if (villa.maxGuests && input.guests > villa.maxGuests)
    issues.push({ path: "guests", message: `Bu villa en fazla ${villa.maxGuests} kişiliktir` });
  if (issues.length > 0)
    throw new AppError("VALIDATION_FAILED", "Misafir bilgileri geçersiz.", issues);
  return {
    guestName: input.guestName,
    phone: phone ?? input.phone,
    phone2,
    email: input.email,
    identityNumberEncrypted: input.identityNumber
      ? cipher.encrypt(Buffer.from(input.identityNumber.replace(/[\s-]/g, "").toUpperCase()))
      : null,
    country: input.country,
    city: input.city,
    address: input.address,
    guests: input.guests,
    guestNames: input.guestNames,
    note: input.note,
  };
}

export const pgRange = (r: DateRange) => `[${r.start},${r.end})`;

/* ───────────── Sunum (kişisel veri maskeleme) ───────────── */

export interface ReservationRow {
  id: string;
  code: string;
  villaId: string;
  stay: string;
  status: "pending" | "confirmed" | "rejected" | "cancelled";
  source: "public" | "admin";
  guestName: string;
  phone: string;
  phone2: string | null;
  email: string | null;
  identityNumberEncrypted: Buffer | null;
  country: string | null;
  city: string | null;
  address: string | null;
  guests: number | null;
  guestNames: string[] | null;
  note: string | null;
  totalTryMinor: number;
  paidTryMinor: number;
  [key: string]: unknown;
}

export function presentReservation(
  row: ReservationRow,
  canSeePii: boolean,
  cipher: DataCipher,
  options: { includeIdentity: boolean } = { includeIdentity: false },
) {
  const { identityNumberEncrypted, stay, ...rest } = row;
  const range = parseRange(stay);
  const pii = canSeePii
    ? {
        guestName: row.guestName,
        phone: row.phone,
        phone2: row.phone2,
        email: row.email,
        country: row.country,
        city: row.city,
        address: row.address,
        guestNames: row.guestNames,
        identityNumber:
          options.includeIdentity && identityNumberEncrypted
            ? cipher.decrypt(identityNumberEncrypted).toString()
            : identityNumberEncrypted
              ? "(kayıtlı)"
              : null,
      }
    : {
        guestName: maskName(row.guestName),
        phone: maskPhone(row.phone),
        phone2: maskPhone(row.phone2),
        email: maskEmail(row.email),
        country: row.country,
        city: maskFreeText(row.city),
        address: maskFreeText(row.address),
        guestNames: row.guestNames?.map((n) => maskName(n)) ?? null,
        identityNumber: identityNumberEncrypted ? "***" : null,
      };
  return {
    ...rest,
    ...pii,
    piiMasked: !canSeePii,
    checkIn: range.start,
    checkOut: range.end,
    nights: Math.round((Date.parse(range.end) - Date.parse(range.start)) / 86_400_000),
    payment: paymentState(row.totalTryMinor, row.paidTryMinor),
  };
}

export const isoDay = (value: string) => calendarDate(value);

/**
 * Villa takvim kilidi — veritabanı blok koruyucusuyla AYNI anahtar. Ön kontroller (müsaitlik, boş gün
 * kuralları) ve yazım bu kilit altında yapılır; eşzamanlı talepler sıraya girer, ikincisi güncel
 * takvimi görür. Birden çok villa kilitlenecekse sıralı alınır (kilitlenme/deadlock olmaz).
 */
export async function lockCalendars(tx: Tx, ...villaIds: string[]) {
  for (const id of [...new Set(villaIds)].sort())
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`villa_blocks:${id}`}, 0))`,
    );
}

export async function setStatusReason(tx: Tx, reason: string | null) {
  await tx.execute(sql`SELECT set_config('app.status_reason', ${reason ?? ""}, true)`);
}
