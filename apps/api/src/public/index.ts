import {
  CalendarQuerySchema,
  ContactMessageSchema,
  OfferRequestSchema,
  PublicReviewSchema,
  ReservationCheckSchema,
  ReservationLookupSchema,
  reservationCode,
  PublicQuoteRequestSchema,
  PublicReservationRequestSchema,
} from "@villa/contracts";
import {
  addDays,
  compareDates,
  mergeBlocks,
  nightCount,
  nightlyPriceRanges,
  normalizePhone,
  parseCalendarDate,
  publicStayPolicy,
  sitePath,
  unpricedRanges,
} from "@villa/domain";
import {
  contactMessages,
  offerRequests,
  paymentMethods,
  paymentMethodTranslations,
  reservations,
  villaReviews,
  villas,
} from "@villa/db/schema";
import { legalPages, registerPublicContent, reservedVilla, villaVisible } from "./content.ts";
import { registerPublicSearch } from "./search.ts";
import { registerPublicShortStays } from "./short-stays.ts";
import { registerPublicFavorites } from "./favorites.ts";
import {
  createShareLink,
  resolveShareToken,
  SHARE_LINK_GRACE_DAYS,
} from "../reservations/share.ts";
import { sha256Hex } from "../security/crypto.ts";
import { voucherData } from "../reservations/voucher.ts";
import { adminRecipients, enqueueMail } from "../mail/outbox.ts";
import { and, asc, eq, sql } from "drizzle-orm";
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
  loadRates,
  lockCalendars,
  pendingStaysFor,
  parseStayOrThrow,
  pgRange,
  quoteOrThrow,
  siteTerms,
  snapshotFor,
  stayRuleViolations,
  today,
  villaBlocksFor,
  villaPricing,
} from "../reservations/service.ts";
import { buildExportCalendar, resolveExportToken } from "../reservations/ical-export.ts";
import { priceBreakdown } from "./breakdown.ts";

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
  inquiryPerIp: (ip: string): Limit => ({ key: `pub:inq:ip:${ip}`, max: 5, windowSeconds: 3600 }),
  /** Kodlar sıralı olduğundan tahmine karşı: hem bağlantı adresi hem yazılan e-posta/telefon başına sınır. */
  lookupPerIp: (ip: string): Limit => ({ key: `pub:lookup:ip:${ip}`, max: 10, windowSeconds: 900 }),
  lookupPerContact: (hash: string): Limit => ({
    key: `pub:lookup:who:${hash}`,
    max: 10,
    windowSeconds: 3600,
  }),
  checkPerIp: (ip: string): Limit => ({ key: `pub:check:${ip}`, max: 30, windowSeconds: 60 }),
  reviewPerIp: (ip: string): Limit => ({ key: `pub:review:${ip}`, max: 3, windowSeconds: 3600 }),
  icalPerIp: (ip: string): Limit => ({ key: `pub:ical:${ip}`, max: 60, windowSeconds: 60 }),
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

  /**
   * iCal dışa aktarma: `/ical/<token>.ics` → villanın doluluk takvimi (rezervasyon + elle kapatma; kişisel veri
   * yok). Kanal sunucuları (Airbnb, Booking) düzenli çeker. Bilinmeyen/hatalı token düz 404 (ayrıntı yok).
   */
  app.get("/ical/:file", async (c) => {
    const { db, redis, now } = c.get("services");
    await consume(redis, PUBLIC_LIMITS.icalPerIp(ipOf(c)));
    const file = c.req.param("file");
    const villaId = file.endsWith(".ics") ? await resolveExportToken(db, file.slice(0, -4)) : null;
    if (!villaId) return c.text("Not found", 404);
    const body = await buildExportCalendar(db, {
      villaId,
      today: today(now()),
      now: now(),
      host: new URL(c.req.url).hostname,
    });
    return c.body(body, 200, {
      "content-type": "text/calendar; charset=utf-8",
      "cache-control": "private, max-age=300",
      "x-robots-tag": "noindex",
    });
  });

  /**
   * Takvim verisi (Faz 8.3): dolu aralıklar (çıkış günü dahil değil, birleştirilmiş; kim/neden yok), fiyatı
   * olmayan geceler ve takvimin seçim kolaylığı için konaklama kuralları. Kesin karar teklif ve talep uçlarında.
   * Pasif/silinmiş villa 404.
   */
  app.get("/villas/:id/availability", async (c) => {
    const { db, redis, now } = c.get("services");
    await consume(redis, PUBLIC_LIMITS.availabilityPerIp(ipOf(c)));
    const villaId = uuidParam(c, "id");
    const villa = await bookingVilla(db, villaId, { publicOnly: true });
    const q = parseQuery(c, CalendarQuerySchema);
    const todayDate = today(now());
    const start = (q.from && parseCalendarDate(q.from)) || todayDate;
    let end = q.to ? parseCalendarDate(q.to) : null;
    if (!end || compareDates(end, start) <= 0 || nightCount({ start, end }) > 731)
      end = addDays(start, 365);
    const window = { start, end };
    const [blocks, pending, pricing, terms, rates] = await Promise.all([
      villaBlocksFor(db, villaId, window),
      pendingStaysFor(db, villaId, window),
      villaPricing(db, villa),
      siteTerms(db),
      loadRates(db),
    ]);
    return c.json({
      villaId,
      from: start,
      to: end,
      today: todayDate,
      busy: mergeBlocks(blocks).map((r) => ({ checkIn: r.start, checkOut: r.end })),
      // Onay bekleyen talepler (birleştirilmiş): takvimi kapatmaz, yine de talep gönderilebilir.
      pending: mergeBlocks(pending).map((r) => ({ checkIn: r.start, checkOut: r.end })),
      unpriced: unpricedRanges(window, pricing.prices).map((r) => ({
        checkIn: r.start,
        checkOut: r.end,
      })),
      // Takvimde günlerin altında gösterilen gecelik fiyat (TRY kuruş, indirim dahil; bilgi amaçlı).
      nightly: nightlyPriceRanges(window, pricing, "TRY", rates).map((r) => ({
        checkIn: r.start,
        checkOut: r.end,
        nightlyMinor: r.nightly,
        // İndirimli gecelerde indirimsiz fiyat (takvimde işaretlemek için).
        ...(r.base === undefined ? {} : { baseNightlyMinor: r.base }),
      })),
      rules: {
        minNights: villa.minimumStayNights,
        orphanRuleEnabled: terms.orphanGapRuleEnabled,
        maxNights: terms.maxStayNights,
      },
    });
  });

  /**
   * Public teklif (Faz 8.3). Uygun olmayan konaklamada (dolu, kural ihlali, kapasite, fiyatsız gece, kur yok)
   * TUTAR DÖNMEZ: `bookable: false` + nedenler. Tutar her zaman sunucuda hesaplanır; talep oluşturulurken kurallar
   * ve fiyat kilit altında yeniden uygulanır (istemcinin gördüğü teklif güvenilir kabul edilmez).
   */
  app.post("/quote", async (c) => {
    const { db, redis, now } = c.get("services");
    await consume(redis, PUBLIC_LIMITS.quotePerIp(ipOf(c)));
    const input = await parseBody(c, PublicQuoteRequestSchema);
    const terms = await siteTerms(db);
    const villa = await bookingVilla(db, input.villaId, { publicOnly: true });
    const stay = parseStayOrThrow(
      input.checkIn,
      input.checkOut,
      publicStayPolicy(today(now()), terms.maxStayNights),
    );
    const nights = nightCount(stay);
    const reasons: { code: string; message: string; minNights?: number }[] = [];
    const violations = await stayRuleViolations(db, villa, stay, now());
    let available = true;
    try {
      await assertAvailable(db, villa.id, stay);
    } catch {
      available = false;
      reasons.push({ code: "UNAVAILABLE", message: "Seçilen tarihlerde villa müsait değil." });
    }
    for (const v of violations)
      reasons.push({ code: v.code, message: v.message, minNights: v.minNights });
    if (input.guests && villa.maxGuests && input.guests > villa.maxGuests)
      reasons.push({
        code: "CAPACITY",
        message: `Bu villa en fazla ${villa.maxGuests} kişiliktir.`,
      });
    const legacy = {
      available,
      nights,
      violations: violations.map((v) => ({
        code: v.code,
        message: v.message,
        minNights: v.minNights,
      })),
    };
    const notBookable = (poolHeatingOffered: boolean) =>
      c.json({
        ...legacy,
        bookable: false,
        reasons,
        poolHeatingOffered,
        currency: "TRY",
        breakdown: null,
        prepayment: null,
        fullPayment: null,
      });
    if (reasons.length > 0) return notBookable(false);

    let priced: Awaited<ReturnType<typeof quoteOrThrow>>;
    try {
      priced = await quoteOrThrow(db, villa, stay, input.poolHeating);
    } catch (error) {
      // Fiyatsız gece / kur yok / bu tarihte havuz ısıtma yok: teklif yok, nedeni açıklanır.
      if (
        error instanceof AppError &&
        (error.code === "CONFLICT" || error.code === "VALIDATION_FAILED")
      ) {
        reasons.push({
          code: error.code === "CONFLICT" ? "UNPRICED" : "POOL_HEATING",
          message: error.message,
        });
        return notBookable(false);
      }
      throw error;
    }
    const { quote, rates } = priced;
    const base = { quote, rates, poolHeating: input.poolHeating };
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
      ...legacy,
      bookable: true,
      reasons: [],
      poolHeatingOffered: quote.poolHeating.offered,
      currency: "TRY",
      breakdown: priceBreakdown(quote, rates),
      prepayment: view(prepayment),
      fullPayment: view(fullPayment),
    });
  });

  /** Rezervasyon formundaki ödeme yöntemleri (yalnız açık olanlar). Bu dilde ad yoksa null: site türün adını yazar. */
  app.get("/payment-methods/:locale", async (c) => {
    const locale = c.req.param("locale");
    if (!/^[a-z]{2}$/.test(locale)) throw new AppError("NOT_FOUND", "Dil bulunamadı.");
    const { db } = c.get("services");
    const rows = await db
      .select({
        id: paymentMethods.id,
        type: paymentMethods.type,
        name: paymentMethodTranslations.name,
      })
      .from(paymentMethods)
      .leftJoin(
        paymentMethodTranslations,
        and(
          eq(paymentMethodTranslations.paymentMethodId, paymentMethods.id),
          eq(paymentMethodTranslations.locale, locale),
        ),
      )
      .where(eq(paymentMethods.isActive, true))
      .orderBy(asc(paymentMethods.sortOrder));
    return c.json(rows);
  });

  /**
   * Public rezervasyon talebi (Faz 5 kuralları; Faz 8.4 eklemeleri):
   * - Kurallar, müsaitlik ve fiyat takvim kilidi altında SUNUCUDA yeniden hesaplanır; ödeme alınmaz (talep bekler).
   * - Yasal metin sayfaları (KVKK aydınlatma, kiralama koşulları) seçili ve yayında değilse talep alınmaz.
   * - `requestKey`: aynı anahtarla tekrar gelen istek yeni talep oluşturmaz, ilk sonucu döner (çift tıklama, ağ
   *   tekrarı). İşlem sürerken gelen ikinci istek 409.
   * - `expectedTotalMinor`: misafirin gördüğü toplam; sunucu toplamı farklıysa talep oluşturulmaz (409).
   * - Yanıt misafirin rezervasyon kontrol (voucher) bağlantısını içerir (token yalnız yanıtta; DB'de hash).
   */
  app.post("/reservations", async (c) => {
    const { db, redis, cipher, now } = c.get("services");
    const input = await parseBody(c, PublicReservationRequestSchema);
    if (input.website) throw new AppError("VALIDATION_FAILED", "Talep alınamadı.");
    const fingerprint = sha256Hex(
      JSON.stringify([input.villaId, input.checkIn, input.checkOut, input.email.toLowerCase()]),
    );
    const idemKey = input.requestKey ? `pub:rez:req:${input.requestKey}` : null;
    if (idemKey) {
      const replay = await replayRequest(redis, idemKey, fingerprint);
      if (replay) {
        const token = await createShareLink(db, {
          reservationId: replay.reservationId,
          checkOut: replay.response.checkOut,
          actorId: null,
          now: now(),
        });
        return c.json(
          { ...replay.response, checkPath: checkPath(input.locale, token), replayed: true },
          200,
        );
      }
    }
    await consume(redis, PUBLIC_LIMITS.reservationPerIp(ipOf(c)));
    const legal = await legalPages(db, input.locale);
    if (!legal.privacy || !legal.terms)
      throw new AppError(
        "CONFLICT",
        "Rezervasyon talebi şu an online alınamıyor; lütfen bizimle telefon veya e-posta ile iletişime geçin.",
      );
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

    if (idemKey && !(await claimRequest(redis, idemKey)))
      throw new AppError("CONFLICT", "Talebiniz işleniyor; lütfen bekleyin.", [
        { path: "requestKey", message: "Aynı talep şu an işleniyor" },
      ]);
    let result;
    try {
      await consume(redis, PUBLIC_LIMITS.reservationPerPhone(guest.phone));
      result = await db.transaction(async (tx) => {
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
          poolHeating: input.poolHeating,
        });
        // Misafirin onayladığı tutar karşılaştırılır; hesaplamaya girmez.
        if (
          input.expectedTotalMinor !== undefined &&
          input.expectedTotalMinor !== snapshot.totalTryMinor
        )
          throw new AppError(
            "CONFLICT",
            "Fiyat güncellendi. Lütfen yeni tutarı kontrol edip talebinizi tekrar onaylayın.",
            [{ path: "expectedTotalMinor", message: "Toplam tutar değişti" }],
          );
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
          await enqueueMail(tx, {
            template: "reservation.received",
            to: created.email,
            locale: created.locale,
            entityType: "reservations",
            entityId: created.id,
          });
        for (const to of await adminRecipients(
          tx,
          c.get("services").integrations.mail.adminNotifyTo,
        ))
          await enqueueMail(tx, {
            template: "admin.reservation_request",
            to,
            locale: "tr",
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
            termsAccepted: true,
            privacyAcknowledged: true,
            legalPages: { privacy: legal.privacy?.path, terms: legal.terms?.path },
          },
        });
        const token = await createShareLink(tx, {
          reservationId: created.id,
          checkOut: stay.end,
          actorId: null,
          now: now(),
        });
        return { row: created, token };
      });
    } catch (error) {
      if (idemKey) await redis.del(idemKey); // başarısız deneme tekrar gönderilebilsin
      throw error;
    }
    const { row, token } = result;
    const response = {
      code: row.code,
      status: row.status,
      checkIn: stay.start,
      checkOut: stay.end,
      totalMinor: row.totalTryMinor,
      prepaymentMinor: row.prepaymentTryMinor,
      remainingMinor: row.remainingTryMinor,
      depositMinor: row.depositTryMinor,
      paymentPreference: row.paymentPreference,
      currency: "TRY",
    };
    if (idemKey)
      await completeRequest(redis, idemKey, { fingerprint, reservationId: row.id, response });
    await bumpCache(redis, `villa:${row.villaId}`);
    return c.json({ ...response, checkPath: checkPath(input.locale, token), replayed: false }, 201);
  });

  /**
   * Teklif talebi (villa seçmeden "bana uygun villa bulun") — Faz 8.5 sırası:
   * 1. Biçim/zorunlu alan/bot tuzağı ve iş kuralı doğrulaması — hatalı istek LİMİT TÜKETMEZ (gerçek misafirin
   *    hakkı yanlış yazılan telefon yüzünden bitmesin; bot tuzağı yine 400, ayrıntı vermeden).
   * 2. Aynı `requestKey` ile tekrar → ilk sonuç (yeni kayıt yok, limit tüketmez).
   * 3. KVKK aydınlatma sayfası yayında değilse 409 (onay alınamayan form kayıt oluşturmaz).
   * 4. IP limiti (saatte 5), kayıt + yöneticiye bildirim + misafire kendi dilinde "talebiniz alındı" maili
   *    (aynı transaction; mail kuyruğa yazılır).
   */
  app.post("/offer-requests", async (c) => {
    const { db, redis, now } = c.get("services");
    const input = await parseBody(c, OfferRequestSchema);
    if (input.website) throw new AppError("VALIDATION_FAILED", "Talep alınamadı.");
    const phone = normalizePhone(input.phone);
    const issues: { path: string; message: string }[] = [];
    if (!phone)
      issues.push({ path: "phone", message: "Telefon uluslararası biçimde olmalı (+90…)" });
    if (input.startDate && input.endDate && input.endDate <= input.startDate)
      issues.push({ path: "endDate", message: "Çıkış girişten sonra olmalı" });
    if (input.startDate && input.startDate < today(now()))
      issues.push({ path: "startDate", message: "Giriş tarihi geçmişte olamaz" });
    if (input.budgetMin !== null && input.budgetMax !== null && input.budgetMax < input.budgetMin)
      issues.push({ path: "budgetMax", message: "Üst bütçe alttan küçük olamaz" });
    if (issues.length) throw new AppError("VALIDATION_FAILED", "Talep bilgileri geçersiz.", issues);
    const email = input.email.toLowerCase();
    const fingerprint = sha256Hex(
      JSON.stringify(["offer", email, phone, input.startDate, input.endDate, input.note]),
    );
    const result = await inquiryOnce(c, "offer", input.requestKey, fingerprint, async () => {
      await requirePrivacyPage(db, input.locale);
      await consume(redis, PUBLIC_LIMITS.inquiryPerIp(ipOf(c)));
      const { website: _w, privacyAcknowledged: _p, requestKey: _k, ...values } = input;
      return db.transaction(async (tx) => {
        const created = single(
          await tx
            .insert(offerRequests)
            .values({ ...values, email, phone: phone ?? input.phone, privacyAcknowledgedAt: now() })
            .returning({ id: offerRequests.id }),
        );
        for (const to of await adminRecipients(
          tx,
          c.get("services").integrations.mail.adminNotifyTo,
        ))
          await enqueueMail(tx, {
            template: "admin.offer_request",
            to,
            locale: "tr",
            entityType: "offer_requests",
            entityId: created.id,
            payload: {},
          });
        await enqueueMail(tx, {
          template: "guest.offer_received",
          to: email,
          locale: input.locale,
          entityType: "offer_requests",
          entityId: created.id,
          payload: {},
        });
        return created;
      });
    });
    return c.json(
      { id: result.id, received: true, replayed: result.replayed },
      result.replayed ? 200 : 201,
    );
  });

  /**
   * Misafir yorumu (villa sayfasındaki form): onay bekler, sitede yönetici onayından sonra görünür. Yalnız
   * yayındaki villaya. Bot tuzağı (`website`) doluysa kayıt yapılmaz ama başarı döner (bot öğrenmesin).
   * IP başına saatte 3; yöneticiye bildirim e-postası.
   */
  app.post("/villas/:id/reviews", async (c) => {
    const { db, redis } = c.get("services");
    const villaId = uuidParam(c, "id");
    const input = await parseBody(c, PublicReviewSchema);
    const [villa] = await db
      .select({ id: villas.id })
      .from(villas)
      .where(and(eq(villas.id, villaId), villaVisible));
    if (!villa) throw new AppError("NOT_FOUND", "Villa bulunamadı.");
    if (input.website) return c.json({ received: true }, 202);
    await consume(redis, PUBLIC_LIMITS.reviewPerIp(ipOf(c)));
    await db.transaction(async (tx) => {
      const created = single(
        await tx
          .insert(villaReviews)
          .values({
            villaId,
            guestName: input.guestName,
            rating: input.rating,
            comment: input.comment,
            isApproved: false,
          })
          .returning({ id: villaReviews.id }),
      );
      for (const to of await adminRecipients(tx, c.get("services").integrations.mail.adminNotifyTo))
        await enqueueMail(tx, {
          template: "admin.review_pending",
          to,
          locale: "tr",
          entityType: "villa_reviews",
          entityId: created.id,
          payload: {},
        });
    });
    return c.json({ received: true }, 202);
  });

  /** İletişim mesajı — teklif talebiyle aynı sıra (doğrulama → tekrar → KVKK sayfası → limit → kayıt + mailler). */
  app.post("/contact-messages", async (c) => {
    const { db, redis, now } = c.get("services");
    const input = await parseBody(c, ContactMessageSchema);
    if (input.website) throw new AppError("VALIDATION_FAILED", "Mesaj alınamadı.");
    const phone = input.phone ? normalizePhone(input.phone) : null;
    if (input.phone && !phone)
      throw new AppError("VALIDATION_FAILED", "Telefon geçersiz.", [
        { path: "phone", message: "Telefon uluslararası biçimde olmalı (+90…)" },
      ]);
    if (!input.email && !phone)
      throw new AppError(
        "VALIDATION_FAILED",
        "Size dönebilmemiz için e-posta veya telefon gerekli.",
        [{ path: "email", message: "E-posta veya telefon girin" }],
      );
    const email = input.email ? input.email.toLowerCase() : null;
    const fingerprint = sha256Hex(JSON.stringify(["contact", email, phone, input.message]));
    const result = await inquiryOnce(c, "contact", input.requestKey, fingerprint, async () => {
      await requirePrivacyPage(db, input.locale);
      await consume(redis, PUBLIC_LIMITS.inquiryPerIp(ipOf(c)));
      return db.transaction(async (tx) => {
        const created = single(
          await tx
            .insert(contactMessages)
            .values({
              fullName: input.fullName,
              email,
              phone,
              message: input.message,
              sourcePage: input.sourcePage,
              locale: input.locale,
              privacyAcknowledgedAt: now(),
            })
            .returning({ id: contactMessages.id }),
        );
        for (const to of await adminRecipients(
          tx,
          c.get("services").integrations.mail.adminNotifyTo,
        ))
          await enqueueMail(tx, {
            template: "admin.contact_message",
            to,
            locale: "tr",
            entityType: "contact_messages",
            entityId: created.id,
            payload: {},
          });
        if (email)
          await enqueueMail(tx, {
            template: "guest.contact_received",
            to: email,
            locale: input.locale,
            entityType: "contact_messages",
            entityId: created.id,
            payload: {},
          });
        return created;
      });
    });
    return c.json(
      { id: result.id, received: true, replayed: result.replayed },
      result.replayed ? 200 : 201,
    );
  });

  /**
   * Misafirin rezervasyon kontrol/voucher sayfası. Token gövdede gelir (URL'de değil; bağlantı token'ı
   * fragment'ta taşır, sunucu loglarına düşmez). Geçersiz/süresi dolmuş/iptal edilmiş token → 404 (ayrım yok).
   */
  app.post("/reservation-check", async (c) => {
    const { db, redis, now } = c.get("services");
    await consume(redis, PUBLIC_LIMITS.checkPerIp(ipOf(c)));
    const input = await parseBody(c, ReservationCheckSchema);
    const reservationId = await resolveShareToken(db, input.token, now());
    const data = reservationId ? await voucherData(db, reservationId, now()) : null;
    if (!reservationId || !data)
      throw new AppError("NOT_FOUND", "Bağlantı geçersiz veya süresi dolmuş.");
    const villa = await reservedVilla(
      c.get("services"),
      reservationId,
      input.locale ?? data.locale,
    );
    return c.json({ ...data, villa });
  });

  /**
   * "Rezervasyonum": bağlantısını kaybeden misafir kod + e-posta (ya da telefon) ile yeni kontrol bağlantısı alır.
   * Kod yok, bilgi eşleşmiyor, süresi geçmiş → hep aynı 404 (hangisi olduğu söylenmez). Süre, bağlantılarınkiyle
   * aynı: çıkıştan 3 gün sonrası.
   */
  app.post("/reservation-lookup", async (c) => {
    const { db, redis, now } = c.get("services");
    await consume(redis, PUBLIC_LIMITS.lookupPerIp(ipOf(c)));
    const input = await parseBody(c, ReservationLookupSchema);
    const contact = input.contact.toLowerCase();
    const digits = contact.replace(/\D/g, "").replace(/^0+/, "");
    await consume(
      redis,
      PUBLIC_LIMITS.lookupPerContact(sha256Hex(contact.includes("@") ? contact : digits)),
    );
    const fail = () =>
      new AppError("NOT_FOUND", "Bu bilgilerle eşleşen bir rezervasyon bulunamadı.");
    const code = reservationCode(input.code);
    if (!code || input.website) throw fail();
    const [r] = await db
      .select({
        id: reservations.id,
        email: reservations.email,
        phone: reservations.phone,
        checkOut: sql<string>`upper(${reservations.stay})::text`,
      })
      .from(reservations)
      .where(eq(reservations.code, code));
    const matches =
      !!r &&
      (contact.includes("@")
        ? r.email?.trim().toLowerCase() === contact
        : digits.length >= 9 && r.phone.replace(/\D/g, "").endsWith(digits));
    if (!r || !matches) throw fail();
    const last = new Date(`${r.checkOut}T21:00:00Z`);
    last.setUTCDate(last.getUTCDate() + SHARE_LINK_GRACE_DAYS);
    if (last <= now()) throw fail();
    const token = await createShareLink(db, {
      reservationId: r.id,
      checkOut: r.checkOut,
      actorId: null,
      now: now(),
    });
    return c.json({ token });
  });

  registerPublicContent(app);
  registerPublicSearch(app);
  registerPublicShortStays(app);
  registerPublicFavorites(app);

  return { app };
}

/* ───────────── Mükerrer gönderim koruması (Faz 8.4) ───────────── */

interface StoredRequest {
  state: "done";
  fingerprint: string;
  reservationId: string;
  response: { checkOut: string } & Record<string, unknown>;
}

function checkPath(locale: string, token: string): string {
  return `${sitePath(locale, "reservation_check")}#${token}`;
}

/** Aynı anahtarla tamamlanmış talep varsa onu döner; işlem sürüyorsa 409; anahtar başka içerikle kullanıldıysa 400. */
async function replayRequest(
  redis: AdminServices["redis"],
  key: string,
  fingerprint: string,
): Promise<StoredRequest | null> {
  const raw = await redis.get(key);
  if (!raw) return null;
  const stored = JSON.parse(raw) as { state: "pending" } | StoredRequest;
  if (stored.state === "pending")
    throw new AppError("CONFLICT", "Talebiniz işleniyor; lütfen bekleyin.", [
      { path: "requestKey", message: "Aynı talep şu an işleniyor" },
    ]);
  if (stored.fingerprint !== fingerprint)
    throw new AppError(
      "VALIDATION_FAILED",
      "Bu form zaten gönderildi. Yeni talep için sayfayı yenileyin.",
      [{ path: "requestKey", message: "Anahtar başka bir talep için kullanılmış" }],
    );
  return stored;
}

/** Anahtarı "işleniyor" olarak ayırır (2 dk; işlem çökerse kendiliğinden açılır). */
async function claimRequest(redis: AdminServices["redis"], key: string): Promise<boolean> {
  return (await redis.set(key, JSON.stringify({ state: "pending" }), "EX", 120, "NX")) === "OK";
}

/** Sonucu 24 saat saklar (token saklanmaz; tekrar isteğinde yeni kontrol bağlantısı üretilir). */
async function completeRequest(
  redis: AdminServices["redis"],
  key: string,
  data: Omit<StoredRequest, "state">,
) {
  await redis.set(key, JSON.stringify({ state: "done", ...data }), "EX", 86_400);
}

/** KVKK aydınlatma sayfası seçili ve yayında değilse form kayıt oluşturmaz (onay neye verildiği belirsiz kalır). */
async function requirePrivacyPage(db: AdminServices["db"], locale: string) {
  const legal = await legalPages(db, locale);
  if (!legal.privacy)
    throw new AppError(
      "CONFLICT",
      "Form şu an online alınamıyor; lütfen bizimle telefon veya e-posta ile iletişime geçin.",
    );
}

/**
 * Public form mükerrer gönderim koruması (rezervasyon talebindeki modelin aynısı, ayrı anahtar alanı):
 * aynı anahtar + aynı içerik → ilk kaydın sonucu döner (yeni kayıt, limit ve mail yok); işlem sürerken gelen
 * ikinci istek 409; aynı anahtar farklı içerikle → 400. Başarısız denemede anahtar serbest kalır.
 */
async function inquiryOnce(
  c: Context<AppEnv>,
  kind: "offer" | "contact",
  requestKey: string | undefined,
  fingerprint: string,
  run: () => Promise<{ id: string }>,
): Promise<{ id: string; replayed: boolean }> {
  const { redis } = c.get("services");
  if (!requestKey) return { ...(await run()), replayed: false };
  const key = `pub:inq:req:${kind}:${requestKey}`;
  const raw = await redis.get(key);
  if (raw) {
    const stored = JSON.parse(raw) as
      { state: "pending" } | { state: "done"; fingerprint: string; id: string };
    if (stored.state === "pending")
      throw new AppError("CONFLICT", "Gönderiminiz işleniyor; lütfen bekleyin.", [
        { path: "requestKey", message: "Aynı gönderim şu an işleniyor" },
      ]);
    if (stored.fingerprint !== fingerprint)
      throw new AppError(
        "VALIDATION_FAILED",
        "Bu form zaten gönderildi. Yeni gönderim için sayfayı yenileyin.",
        [{ path: "requestKey", message: "Anahtar başka bir gönderim için kullanılmış" }],
      );
    return { id: stored.id, replayed: true };
  }
  if ((await redis.set(key, JSON.stringify({ state: "pending" }), "EX", 120, "NX")) !== "OK")
    throw new AppError("CONFLICT", "Gönderiminiz işleniyor; lütfen bekleyin.", [
      { path: "requestKey", message: "Aynı gönderim şu an işleniyor" },
    ]);
  try {
    const created = await run();
    await redis.set(
      key,
      JSON.stringify({ state: "done", fingerprint, id: created.id }),
      "EX",
      86_400,
    );
    return { id: created.id, replayed: false };
  } catch (err) {
    await redis.del(key);
    throw err;
  }
}
