import {
  CalendarQuerySchema,
  PublicReservationRequestSchema,
  QuoteRequestSchema,
} from "@villa/contracts";
import {
  addDays,
  compareDates,
  mergeBlocks,
  nightCount,
  parseCalendarDate,
  publicStayPolicy,
} from "@villa/domain";
import { mailOutbox, paymentMethods, reservations } from "@villa/db/schema";
import { eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { consume, type Limit } from "../auth/rate-limit.ts";
import { audit } from "../http/audit.ts";
import { bumpCache } from "../http/cache.ts";
import { attachServices } from "../http/client.ts";
import type { AdminServices, AppEnv } from "../http/context.ts";
import { single } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, parseQuery, uuidParam } from "../http/validate.ts";
import {
  assertAvailable,
  bookingVilla,
  guestFields,
  lockCalendars,
  parseStayOrThrow,
  pgRange,
  quoteOrThrow,
  siteTerms,
  snapshotFor,
  stayRuleViolations,
  today,
  villaBlocksFor,
} from "../reservations/service.ts";

/**
 * /public/v1 — anonim uçlar (site). Kurallar:
 * - Fiyat SUNUCUDA hesaplanır; istemci tutar gönderemez (sözleşmede tutar alanı yok).
 * - Doluluk yanıtı kim/neden bilgisi taşımaz: yalnız dolu aralıklar (birleştirilmiş).
 * - Talep: geçmiş tarih yok, azami gece, minimum konaklama ve boş gün kuralları kesin uygulanır (admin istisnası yok).
 * - Hız sınırı Redis'te; Redis yoksa istek reddedilir (açık moda düşmez).
 * - Eşzamanlı aynı tarih talepleri villa takvim kilidiyle sıraya girer; biri kaydedilir, diğerleri 409 alır.
 */
const PUBLIC_LIMITS = {
  quotePerIp: (ip: string): Limit => ({ key: `pub:quote:${ip}`, max: 60, windowSeconds: 60 }),
  availabilityPerIp: (ip: string): Limit => ({
    key: `pub:avail:${ip}`,
    max: 120,
    windowSeconds: 60,
  }),
  reservationPerIp: (ip: string): Limit => ({
    key: `pub:rez:ip:${ip}`,
    max: 5,
    windowSeconds: 3600,
  }),
  reservationPerPhone: (phone: string): Limit => ({
    key: `pub:rez:tel:${phone}`,
    max: 3,
    windowSeconds: 86_400,
  }),
};

const ipOf = (c: Context<AppEnv>) => c.get("ip") ?? "unknown";

export function createPublicApi(services: AdminServices) {
  const app = new Hono<AppEnv>().use(attachServices(services)).use(
    bodyLimit({
      maxSize: 16 * 1024,
      onError: () => {
        throw new AppError("VALIDATION_FAILED", "İstek gövdesi çok büyük.");
      },
    }),
  );

  /** Dolu aralıklar (çıkış günü dahil değil). Pasif/silinmiş villa 404. */
  app.get("/villas/:id/availability", async (c) => {
    const { db, redis, now } = c.get("services");
    await consume(redis, PUBLIC_LIMITS.availabilityPerIp(ipOf(c)));
    const villaId = uuidParam(c, "id");
    await bookingVilla(db, villaId, { publicOnly: true });
    const q = parseQuery(c, CalendarQuerySchema);
    const start = (q.from && parseCalendarDate(q.from)) || today(now());
    let end = q.to ? parseCalendarDate(q.to) : null;
    if (!end || compareDates(end, start) <= 0 || nightCount({ start, end }) > 731)
      end = addDays(start, 365);
    const blocks = await villaBlocksFor(db, villaId, { start, end });
    return c.json({
      villaId,
      from: start,
      to: end,
      busy: mergeBlocks(blocks).map((r) => ({ checkIn: r.start, checkOut: r.end })),
    });
  });

  app.post("/quote", async (c) => {
    const { db, redis, now } = c.get("services");
    await consume(redis, PUBLIC_LIMITS.quotePerIp(ipOf(c)));
    const input = await parseBody(c, QuoteRequestSchema);
    const terms = await siteTerms(db);
    const villa = await bookingVilla(db, input.villaId, { publicOnly: true });
    const stay = parseStayOrThrow(
      input.checkIn,
      input.checkOut,
      publicStayPolicy(today(now()), terms.maxStayNights),
    );
    const violations = await stayRuleViolations(db, villa, stay, now());
    let available = true;
    try {
      await assertAvailable(db, villa.id, stay);
    } catch {
      available = false;
    }
    const { quote, rates } = await quoteOrThrow(db, villa, stay, input.poolHeating);
    const base = { quote, rates, custom: null, poolHeating: input.poolHeating };
    const prepayment = await snapshotFor(db, villa, { ...base, preference: "prepayment" });
    const fullPayment = await snapshotFor(db, villa, { ...base, preference: "full_payment" });
    const view = (s: typeof prepayment) => ({
      currency: "TRY",
      accommodationMinor: s.accommodationTryMinor,
      discountMinor: s.discountAmountTryMinor,
      cleaningMinor: s.cleaningTryMinor,
      poolHeatingMinor: s.poolHeatingTryMinor,
      totalMinor: s.totalTryMinor,
      prepaymentMinor: s.prepaymentTryMinor,
      remainingMinor: s.remainingTryMinor,
      depositMinor: s.depositTryMinor,
    });
    return c.json({
      available,
      nights: nightCount(stay),
      violations: violations.map((v) => ({
        code: v.code,
        message: v.message,
        minNights: v.minNights,
      })),
      poolHeatingOffered: quote.poolHeating.offered,
      prepayment: view(prepayment),
      fullPayment: view(fullPayment),
    });
  });

  app.post("/reservations", async (c) => {
    const { db, redis, cipher, now } = c.get("services");
    await consume(redis, PUBLIC_LIMITS.reservationPerIp(ipOf(c)));
    const input = await parseBody(c, PublicReservationRequestSchema);
    if (input.website) throw new AppError("VALIDATION_FAILED", "Talep alınamadı.");
    if (input.paymentMethodId) {
      const [m] = await db
        .select({ isActive: paymentMethods.isActive })
        .from(paymentMethods)
        .where(eq(paymentMethods.id, input.paymentMethodId));
      if (!m?.isActive)
        throw new AppError("VALIDATION_FAILED", "Ödeme yöntemi geçersiz.", [
          { path: "paymentMethodId", message: "Aktif bir ödeme yöntemi seçin" },
        ]);
    }
    const terms = await siteTerms(db);
    const policy = publicStayPolicy(today(now()), terms.maxStayNights);
    const stay = parseStayOrThrow(input.checkIn, input.checkOut, policy);
    const villa0 = await bookingVilla(db, input.villaId, { publicOnly: true });
    const guest = guestFields(input, villa0, cipher, { requireIdentity: false });
    await consume(redis, PUBLIC_LIMITS.reservationPerPhone(guest.phone));

    const row = await db.transaction(async (tx) => {
      await lockCalendars(tx, input.villaId);
      const villa = await bookingVilla(tx, input.villaId, { publicOnly: true });
      const violations = await stayRuleViolations(tx, villa, stay, now());
      if (violations.length > 0)
        throw new AppError(
          "VALIDATION_FAILED",
          violations[0]?.message ?? "Konaklama kuralları sağlanmıyor.",
          violations.map((v) => ({ path: "checkIn", message: v.message })),
        );
      await assertAvailable(tx, villa.id, stay);
      const { quote, rates } = await quoteOrThrow(tx, villa, stay, input.poolHeating);
      const snapshot = await snapshotFor(tx, villa, {
        quote,
        rates,
        preference: input.paymentPreference,
        custom: null,
        poolHeating: input.poolHeating,
      });
      const created = single(
        await tx
          .insert(reservations)
          .values({
            code: "",
            villaId: villa.id,
            stay: pgRange(stay),
            source: "public",
            locale: input.locale,
            ...guest,
            termsAcceptedAt: now(),
            paymentMethodId: input.paymentMethodId,
            paymentPreference: input.paymentPreference,
            ...snapshot,
          })
          .returning(),
      );
      if (created.email)
        await tx.insert(mailOutbox).values({
          template: "reservation.received",
          toEmail: created.email,
          locale: created.locale ?? "tr",
          payload: { reservationId: created.id, code: created.code, guestName: created.guestName },
          entityType: "reservations",
          entityId: created.id,
        });
      await audit(tx, c, {
        action: "reservation.request",
        entityType: "reservations",
        entityId: created.id,
        entityTitle: created.code,
        after: {
          villaId: villa.id,
          checkIn: stay.start,
          checkOut: stay.end,
          totalTryMinor: created.totalTryMinor,
        },
      });
      return created;
    });
    await bumpCache(redis, `villa:${row.villaId}`);
    return c.json(
      {
        code: row.code,
        status: row.status,
        checkIn: stay.start,
        checkOut: stay.end,
        totalMinor: row.totalTryMinor,
        prepaymentMinor: row.prepaymentTryMinor,
        remainingMinor: row.remainingTryMinor,
        depositMinor: row.depositTryMinor,
        currency: "TRY",
      },
      201,
    );
  });

  return { app };
}
