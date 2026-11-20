import {
  AdminReservationCreateSchema,
  AdminReservationUpdateSchema,
  ConfirmPaymentSchema,
  ExpiryExtendSchema,
  LedgerEntrySchema,
  PaymentLinkSchema,
  QuoteRequestSchema,
  ReservationListQuerySchema,
  StatusChangeSchema,
  VoidEntrySchema,
} from "@villa/contracts";
import {
  adminStayPolicy,
  fromDecimal,
  money,
  planExpiryExtension,
  planStatusChange,
  validateLedger,
  type LedgerKind,
  type LedgerRejection,
  sitePath,
} from "@villa/domain";
import {
  paymentMethods,
  reservationPayments,
  reservationStatusHistory,
  reservations,
  villas,
} from "@villa/db/schema";
import { and, asc, count, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import type { Context } from "hono";
import { audit } from "../http/audit.ts";
import { bumpCache } from "../http/cache.ts";
import type { AppEnv } from "../http/context.ts";
import { single, withActor, type Tx } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, parseQuery, uuidParam } from "../http/validate.ts";
import { enqueueMail } from "../mail/outbox.ts";
import { createShareLink, revokeShareLinks } from "../reservations/share.ts";
import { voucherData } from "../reservations/voucher.ts";
import {
  assertAvailable,
  bookingVilla,
  guestFields,
  loadRates,
  lockCalendars,
  parseStayOrThrow,
  pgRange,
  presentReservation,
  quoteOrThrow,
  setStatusReason,
  siteTerms,
  snapshotFor,
  stayRuleViolations,
  today,
  type BookingVilla,
  type ReservationRow,
} from "../reservations/service.ts";
import { localeSettings } from "./content.ts";
import { access, AdminRouter } from "./router.ts";
import { parseRange } from "./villas-routes.ts";

/**
 * REZERVASYON YÖNETİMİ (Faz 5, ADR 0013).
 *
 * - Tutarları sunucu hesaplar (fiyat motoru → snapshot). Özel fiyat yalnız gerekçeyle ve denetimle.
 * - Takvim: tüm yazımlar villa takvim kilidi altında; çakışma domain'de anlaşılır mesajla, veritabanında
 *   kesin olarak (EXCLUDE + harici takvim koruyucusu) engellenir. Ret/iptal bloğu aynı transaction'da kaldırır.
 * - Durum: domain `planStatusChange` + veritabanı geçiş koruyucusu; her geçiş gerekçesiyle geçmişe yazılır.
 * - Para: alınan tutar ve depozito YALNIZ defterden (ekleme-yalnız) hesaplanır; kayıt silinmez, iptal edilir.
 * - Yetki: onay ve tüm defter işlemleri `reservations.confirm_payment`; ret/iptal `reservations.cancel`;
 *   yeniden açma `reservations.update`. Kişisel veri `guests.view_pii` yoksa maskelenir.
 */
type Services = AppEnv["Variables"]["services"];

const LEDGER_MESSAGES: Record<LedgerRejection, string> = {
  INVALID_AMOUNT: "Tutar sıfırdan büyük olmalı.",
  REFUND_EXCEEDS_PAID: "İade, alınan tutarı aşamaz.",
  DEPOSIT_EXCEEDS_HELD: "Depozito iadesi/kesintisi, alınan depozitoyu aşamaz.",
  CONFIRMED_REQUIRES_PAYMENT: "Onaylı rezervasyonun alınan tutarı sıfıra düşemez; önce iptal edin.",
};

const STATUS_PERMISSION = {
  confirmed: "reservations.confirm_payment",
  rejected: "reservations.cancel",
  cancelled: "reservations.cancel",
  pending: "reservations.update",
} as const;

const canSeePii = (c: Context<AppEnv>) => c.get("auth").authz.permissions.has("guests.view_pii");

async function rowOr404(db: Services["db"] | Tx, id: string, options: { lock?: boolean } = {}) {
  const query = db.select().from(reservations).where(eq(reservations.id, id));
  const [row] = options.lock ? await query.for("update") : await query;
  if (!row) throw new AppError("NOT_FOUND", "Rezervasyon bulunamadı.");
  return row;
}

async function ledgerOf(db: Services["db"] | Tx, reservationId: string) {
  return db
    .select()
    .from(reservationPayments)
    .where(eq(reservationPayments.reservationId, reservationId))
    .orderBy(asc(reservationPayments.createdAt));
}

async function detail(c: Context<AppEnv>, id: string) {
  const { db, cipher } = c.get("services");
  const row = await rowOr404(db, id);
  const [villa] = await db
    .select({ id: villas.id, realTitle: villas.realTitle })
    .from(villas)
    .where(eq(villas.id, row.villaId));
  const history = await db
    .select()
    .from(reservationStatusHistory)
    .where(eq(reservationStatusHistory.reservationId, id))
    .orderBy(asc(reservationStatusHistory.changedAt));
  const ledger = await ledgerOf(db, id);
  return {
    ...presentReservation(row as ReservationRow, canSeePii(c), cipher),
    villa: villa ?? null,
    statusHistory: history,
    ledger,
  };
}

function ledgerRejection(reason: LedgerRejection) {
  return new AppError("CONFLICT", LEDGER_MESSAGES[reason], [
    { path: "amount", message: LEDGER_MESSAGES[reason] },
  ]);
}

/** Defterin yeni hali kurallara uyuyor mu? (Veritabanı CHECK'leri son güvencedir.) */
async function assertLedger(
  tx: Tx,
  reservation: { id: string; status: string },
  change: { add?: { kind: LedgerKind; amountMinor: number }; voidId?: string },
) {
  const entries = (await ledgerOf(tx, reservation.id)).map((e) => ({
    kind: e.kind,
    amountMinor: e.amountTryMinor,
    voided: e.voidedAt !== null || e.id === change.voidId,
  }));
  if (change.add) entries.push({ ...change.add, voided: false });
  const result = validateLedger(entries, { status: reservation.status });
  if (!result.ok) throw ledgerRejection(result.reason);
  return result.balance;
}

async function insertLedgerEntry(
  tx: Tx,
  reservationId: string,
  input: {
    kind: LedgerKind;
    amount: string;
    originalAmount: string | null;
    originalCurrency: "TRY" | "EUR" | "USD" | "GBP" | null;
    method: "credit_card" | "bank_transfer" | "western_union" | "cash" | null;
    receivedOn: string;
    reference: string | null;
    note: string | null;
  },
) {
  if ((input.originalAmount === null) !== (input.originalCurrency === null))
    throw new AppError("VALIDATION_FAILED", "Asıl tutar ve para birimi birlikte girilir.", [
      { path: "originalAmount", message: "Tutar ve para birimini birlikte girin" },
    ]);
  const amountTryMinor = fromDecimal(input.amount, "TRY").amount;
  if (amountTryMinor <= 0) throw ledgerRejection("INVALID_AMOUNT");
  return single(
    await tx
      .insert(reservationPayments)
      .values({
        reservationId,
        kind: input.kind,
        amountTryMinor,
        originalAmountMinor:
          input.originalAmount && input.originalCurrency
            ? fromDecimal(input.originalAmount, input.originalCurrency).amount
            : null,
        originalCurrency: input.originalCurrency,
        method: input.method,
        receivedOn: input.receivedOn,
        reference: input.reference,
        note: input.note,
      })
      .returning(),
  );
}

async function enqueueGuestMail(
  tx: Tx,
  row: { id: string; email: string | null; locale: string | null },
  template: "reservation.confirmed" | "reservation.cancelled" | "reservation.payment_link",
) {
  if (!row.email) return;
  await enqueueMail(tx, {
    template,
    to: row.email,
    locale: row.locale,
    entityType: "reservations",
    entityId: row.id,
  });
}

async function assertPaymentMethod(db: Services["db"] | Tx, id: string | null) {
  if (!id) return;
  const [m] = await db
    .select({ isActive: paymentMethods.isActive })
    .from(paymentMethods)
    .where(eq(paymentMethods.id, id));
  if (!m?.isActive)
    throw new AppError("VALIDATION_FAILED", "Ödeme yöntemi geçersiz.", [
      { path: "paymentMethodId", message: "Aktif bir ödeme yöntemi seçin" },
    ]);
}

/** Fiyatlandırma + kurallar (önizleme, oluşturma ve düzenleme aynı yolu kullanır). */
async function priceStay(
  tx: Services["db"] | Tx,
  c: Context<AppEnv>,
  input: {
    villaId: string;
    checkIn: string;
    checkOut: string;
    poolHeating: boolean;
    paymentPreference: "prepayment" | "full_payment";
    customPrice: { accommodation: string; cleaning: string; poolHeating: string } | null;
  },
  ignoreReservationId?: string,
) {
  const { now } = c.get("services");
  const terms = await siteTerms(tx);
  const villa = await bookingVilla(tx, input.villaId, { publicOnly: false });
  const stay = parseStayOrThrow(
    input.checkIn,
    input.checkOut,
    adminStayPolicy(today(now()), terms.maxStayNights),
  );
  const violations = await stayRuleViolations(tx, villa, stay, now(), ignoreReservationId);
  const { quote, rates } = input.customPrice
    ? { quote: null, rates: await loadRates(tx) }
    : await quoteOrThrow(tx, villa, stay, input.poolHeating);
  const snapshot = await snapshotFor(tx, villa, {
    quote,
    rates,
    preference: input.paymentPreference,
    custom: input.customPrice,
    poolHeating: input.poolHeating,
  });
  return { villa, stay, violations, snapshot };
}

function assertRules(
  violations: Awaited<ReturnType<typeof stayRuleViolations>>,
  override: boolean,
) {
  if (violations.length > 0 && !override)
    throw new AppError(
      "VALIDATION_FAILED",
      violations[0]?.message ?? "Konaklama kuralları sağlanmıyor.",
      violations.map((v) => ({ path: "checkIn", message: v.message })),
    );
}

function snapshotColumns(
  snapshot: Awaited<ReturnType<typeof snapshotFor>>,
  customNote: string | null,
) {
  return { ...snapshot, customPriceNote: snapshot.customPrice ? customNote : null };
}

const guestInput = (input: {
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
}) => input;

function auditView(row: { code: string; status: string; stay: string; totalTryMinor: number }) {
  const r = parseRange(row.stay);
  return {
    code: row.code,
    status: row.status,
    checkIn: r.start,
    checkOut: r.end,
    totalTryMinor: row.totalTryMinor,
  };
}

export function reservationsRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/reservations");

  r.on("GET", "/", access.permission("reservations.view"), async (c) => {
    const { db, cipher } = c.get("services");
    const q = parseQuery(c, ReservationListQuerySchema);
    const pii = canSeePii(c);
    const filters: (SQL | undefined)[] = [
      q.status ? eq(reservations.status, q.status) : undefined,
      q.villaId ? eq(reservations.villaId, q.villaId) : undefined,
      q.source ? eq(reservations.source, q.source) : undefined,
      q.from || q.to
        ? sql`${reservations.stay} && daterange(${q.from ?? null}::date, ${q.to ?? null}::date)`
        : undefined,
    ];
    if (q.search) {
      const term = `%${q.search.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
      // Kişisel veri izni olmayan kullanıcı misafir adı/telefonla arayamaz (maskeli veriyi yoklayamaz).
      filters.push(
        pii
          ? or(
              ilike(reservations.code, term),
              ilike(reservations.guestName, term),
              ilike(reservations.phone, term),
              ilike(reservations.email, term),
            )
          : ilike(reservations.code, term),
      );
    }
    const where = and(...filters);
    const rows = await db
      .select()
      .from(reservations)
      .where(where)
      .orderBy(desc(reservations.createdAt))
      .limit(q.limit)
      .offset(q.offset);
    const [total] = await db.select({ n: count() }).from(reservations).where(where);
    return c.json({
      items: rows.map((row) => presentReservation(row as ReservationRow, pii, cipher)),
      total: total?.n ?? 0,
      limit: q.limit,
      offset: q.offset,
    });
  });

  r.on("GET", "/:id", access.permission("reservations.view"), async (c) =>
    c.json(await detail(c, uuidParam(c, "id"))),
  );

  /** Kimlik/pasaport numarasını açık görme — ayrı izin, her görüntüleme denetim kaydında. */
  r.on("GET", "/:id/identity", access.permission("guests.view_pii"), async (c) => {
    const { db, cipher } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const row = await rowOr404(db, id);
    await audit(db, c, {
      action: "reservation.identity_view",
      actorId: auth.userId,
      entityType: "reservations",
      entityId: id,
      entityTitle: row.code,
    });
    return c.json({
      identityNumber: row.identityNumberEncrypted
        ? cipher.decrypt(row.identityNumberEncrypted).toString()
        : null,
    });
  });

  r.on("POST", "/quote", access.anyOf("reservations.create", "reservations.update"), async (c) => {
    const { db } = c.get("services");
    const input = await parseBody(c, QuoteRequestSchema);
    const priced = await priceStay(db, c, {
      ...input,
      paymentPreference: "prepayment",
      customPrice: null,
    });
    const { quote, rates } = await quoteOrThrow(db, priced.villa, priced.stay, input.poolHeating);
    const full = await snapshotFor(db, priced.villa, {
      quote,
      rates,
      preference: "full_payment",
      custom: null,
      poolHeating: input.poolHeating,
    });
    let available = true;
    try {
      await assertAvailable(db, input.villaId, priced.stay);
    } catch {
      available = false;
    }
    return c.json({
      available,
      violations: priced.violations,
      prepayment: priced.snapshot,
      fullPayment: full,
    });
  });

  r.on("POST", "/", access.permission("reservations.create"), async (c) => {
    const { db, redis, cipher } = c.get("services");
    const auth = c.get("auth");
    const input = await parseBody(c, AdminReservationCreateSchema);
    await assertPaymentMethod(db, input.paymentMethodId);
    const created = await withActor(db, auth.userId, async (tx) => {
      await lockCalendars(tx, input.villaId);
      const priced = await priceStay(tx, c, input);
      assertRules(priced.violations, input.overrideStayRules);
      await assertAvailable(tx, input.villaId, priced.stay);
      const row = single(
        await tx
          .insert(reservations)
          .values({
            code: "",
            villaId: input.villaId,
            stay: pgRange(priced.stay),
            source: "admin",
            locale: input.locale,
            ...guestFields(guestInput(input), priced.villa, cipher, { requireIdentity: false }),
            paymentMethodId: input.paymentMethodId,
            paymentPreference: input.paymentPreference,
            ...snapshotColumns(priced.snapshot, input.customPrice?.note ?? null),
            createdByUserId: auth.userId,
          })
          .returning(),
      );
      await audit(tx, c, {
        action: "reservation.create",
        actorId: auth.userId,
        entityType: "reservations",
        entityId: row.id,
        entityTitle: row.code,
        after: {
          ...auditView(row),
          villaId: row.villaId,
          customPrice: priced.snapshot.customPrice,
          customPriceNote: input.customPrice?.note ?? null,
          overriddenStayRules:
            priced.violations.length > 0 ? priced.violations.map((v) => v.code) : undefined,
        },
      });
      return row;
    });
    await bumpCache(redis, `villa:${created.villaId}`);
    return c.json(await detail(c, created.id), 201);
  });

  r.on("PUT", "/:id", access.permission("reservations.update"), async (c) => {
    const { db, redis, cipher } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const input = await parseBody(c, AdminReservationUpdateSchema);
    await assertPaymentMethod(db, input.paymentMethodId);
    const current0 = await rowOr404(db, id);
    const result = await withActor(db, auth.userId, async (tx) => {
      await lockCalendars(tx, current0.villaId, input.villaId);
      const current = await rowOr404(tx, id, { lock: true });
      if (current.revision !== input.expectedRevision)
        throw new AppError(
          "CONFLICT",
          "Rezervasyon siz düzenlerken başka biri tarafından değiştirildi. Sayfayı yenileyin.",
        );
      const terms = await siteTerms(tx);
      const villa: BookingVilla = await bookingVilla(tx, input.villaId, { publicOnly: false });
      const stay = parseStayOrThrow(
        input.checkIn,
        input.checkOut,
        adminStayPolicy(today(c.get("services").now()), terms.maxStayNights),
      );
      const blocking = current.status === "pending" || current.status === "confirmed";
      const stayChanged =
        pgRange(stay) !== pgRange(parseRange(current.stay)) || villa.id !== current.villaId;
      if (blocking && stayChanged) {
        assertRules(
          await stayRuleViolations(tx, villa, stay, c.get("services").now(), id),
          input.overrideStayRules,
        );
        await assertAvailable(tx, villa.id, stay, id);
      }
      const priceInputsChanged =
        stayChanged ||
        input.poolHeating !== current.poolHeatingRequested ||
        input.paymentPreference !== current.paymentPreference ||
        input.customPrice !== null;
      const snapshot =
        input.repriced && priceInputsChanged
          ? snapshotColumns(
              (await priceStay(tx, c, input, id)).snapshot,
              input.customPrice?.note ?? null,
            )
          : {};
      const [row] = await tx
        .update(reservations)
        .set({
          // Tarih/villa yalnız değiştiyse yazılır (takvim bloğu gereksiz yere yeniden kontrol edilmez).
          ...(stayChanged ? { villaId: villa.id, stay: pgRange(stay) } : {}),
          locale: input.locale,
          ...guestFields(guestInput(input), villa, cipher, { requireIdentity: false }),
          // Kimlik alanı boş gönderildiyse mevcut şifreli değer korunur (istemci açık değeri bilmez).
          ...(input.identityNumber === null
            ? { identityNumberEncrypted: current.identityNumberEncrypted }
            : {}),
          paymentMethodId: input.paymentMethodId,
          paymentPreference: input.paymentPreference,
          ...snapshot,
          revision: current.revision + 1,
        })
        .where(and(eq(reservations.id, id), eq(reservations.revision, input.expectedRevision)))
        .returning();
      if (!row) throw new AppError("CONFLICT", "Rezervasyon değiştirildi. Sayfayı yenileyin.");
      await audit(tx, c, {
        action: "reservation.update",
        actorId: auth.userId,
        entityType: "reservations",
        entityId: id,
        entityTitle: row.code,
        before: { ...auditView(current), villaId: current.villaId },
        after: {
          ...auditView(row),
          villaId: row.villaId,
          repriced: Object.keys(snapshot).length > 0,
          customPrice: row.customPrice,
        },
      });
      return { before: current, after: row };
    });
    await bumpCache(redis, `villa:${result.before.villaId}`, `villa:${result.after.villaId}`);
    return c.json(await detail(c, id));
  });

  /** Durum değişikliği. Takvim: ret/iptal bloğu kaldırır; yeniden açma takvimi tekrar kontrol eder. */
  r.on(
    "POST",
    "/:id/status",
    access.anyOf("reservations.update", "reservations.cancel", "reservations.confirm_payment"),
    async (c) => {
      const { db, redis } = c.get("services");
      const auth = c.get("auth");
      const id = uuidParam(c, "id");
      const input = await parseBody(c, StatusChangeSchema);
      if (!auth.authz.permissions.has(STATUS_PERMISSION[input.to]))
        throw new AppError("FORBIDDEN", "Bu durum değişikliği için yetkiniz yok.");
      if ((input.to === "rejected" || input.to === "cancelled") && !input.reason)
        throw new AppError("VALIDATION_FAILED", "Ret/iptal gerekçesi zorunlu.", [
          { path: "reason", message: "Gerekçe girin (en az 3 karakter)" },
        ]);
      const { villaId } = await rowOr404(db, id);
      const row = await withActor(db, auth.userId, async (tx) => {
        await lockCalendars(tx, villaId);
        const current = await rowOr404(tx, id, { lock: true });
        const plan = planStatusChange(current.status, input.to, {
          paidAmount: money(current.paidTryMinor, "TRY"),
        });
        if (!plan.ok)
          throw new AppError(
            "CONFLICT",
            plan.reason === "PAYMENT_REQUIRED"
              ? "Ödeme kaydedilmeden rezervasyon onaylanamaz."
              : plan.reason === "NO_CHANGE"
                ? "Rezervasyon zaten bu durumda."
                : "Bu durum geçişine izin verilmiyor.",
          );
        if (plan.requiresAvailabilityCheck)
          await assertAvailable(tx, current.villaId, parseRange(current.stay), id);
        await setStatusReason(tx, input.reason);
        const updated = single(
          await tx
            .update(reservations)
            .set({
              status: input.to,
              revision: current.revision + 1,
              // KRR-22: yeniden açılan talep admin yönetimindedir; otomatik ret süresi işlemez.
              ...(input.to === "pending" ? { expiresAt: null } : {}),
            })
            .where(eq(reservations.id, id))
            .returning(),
        );
        if (plan.isConfirmation) await enqueueGuestMail(tx, updated, "reservation.confirmed");
        if (input.to === "cancelled") await enqueueGuestMail(tx, updated, "reservation.cancelled");
        await audit(tx, c, {
          action: `reservation.status.${input.to}`,
          actorId: auth.userId,
          entityType: "reservations",
          entityId: id,
          entityTitle: updated.code,
          before: { status: current.status },
          after: { status: updated.status, reason: input.reason },
        });
        return updated;
      });
      await bumpCache(redis, `villa:${row.villaId}`);
      return c.json(await detail(c, id));
    },
  );

  /** Defter kaydı: tahsilat, iade, depozito alındı/iade/kesinti. */
  r.on("POST", "/:id/ledger", access.permission("reservations.confirm_payment"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const input = await parseBody(c, LedgerEntrySchema);
    await withActor(db, auth.userId, async (tx) => {
      const current = await rowOr404(tx, id, { lock: true });
      await assertLedger(tx, current, {
        add: { kind: input.kind, amountMinor: fromDecimal(input.amount, "TRY").amount },
      });
      const entry = await insertLedgerEntry(tx, id, input);
      await audit(tx, c, {
        action: `reservation.ledger.${input.kind}`,
        actorId: auth.userId,
        entityType: "reservations",
        entityId: id,
        entityTitle: current.code,
        after: {
          entryId: entry.id,
          kind: entry.kind,
          amountTryMinor: entry.amountTryMinor,
          method: entry.method,
          receivedOn: entry.receivedOn,
        },
      });
    });
    return c.json(await detail(c, id), 201);
  });

  /**
   * Ödemeyi onayla — TEK işlem: tahsilat kaydı + durum "onaylandı" + ödeme linki "ödendi".
   * Herhangi bir adım başarısızsa hiçbiri uygulanmaz.
   */
  r.on(
    "POST",
    "/:id/confirm-payment",
    access.permission("reservations.confirm_payment"),
    async (c) => {
      const { db, redis } = c.get("services");
      const auth = c.get("auth");
      const id = uuidParam(c, "id");
      const input = await parseBody(c, ConfirmPaymentSchema);
      const { villaId } = await rowOr404(db, id);
      const row = await withActor(db, auth.userId, async (tx) => {
        await lockCalendars(tx, villaId);
        const current = await rowOr404(tx, id, { lock: true });
        if (current.status !== "pending")
          throw new AppError(
            "CONFLICT",
            current.status === "confirmed"
              ? "Rezervasyon zaten onaylı; ek tahsilatı defterden girin."
              : "Reddedilen/iptal edilen rezervasyon önce yeniden açılmalı.",
          );
        await assertLedger(tx, current, {
          add: { kind: "payment", amountMinor: fromDecimal(input.amount, "TRY").amount },
        });
        const entry = await insertLedgerEntry(tx, id, { ...input, kind: "payment" });
        await setStatusReason(tx, "Ödeme onaylandı");
        const updated = single(
          await tx
            .update(reservations)
            .set({
              status: "confirmed",
              revision: current.revision + 1,
              ...(current.paymentLinkStatus === "pending" || current.paymentLinkStatus === "sent"
                ? { paymentLinkStatus: "paid" as const }
                : {}),
            })
            .where(eq(reservations.id, id))
            .returning(),
        );
        await enqueueGuestMail(tx, updated, "reservation.confirmed");
        await audit(tx, c, {
          action: "reservation.payment_confirmed",
          actorId: auth.userId,
          entityType: "reservations",
          entityId: id,
          entityTitle: updated.code,
          before: { status: current.status, paidTryMinor: current.paidTryMinor },
          after: {
            status: updated.status,
            paidTryMinor: updated.paidTryMinor,
            entryId: entry.id,
            method: entry.method,
          },
        });
        return updated;
      });
      await bumpCache(redis, `villa:${row.villaId}`);
      return c.json(await detail(c, id));
    },
  );

  /** Defter kaydını iptal et (silme yok; gerekçe zorunlu, bir kez). */
  r.on(
    "POST",
    "/:id/ledger/:entryId/void",
    access.permission("reservations.confirm_payment"),
    async (c) => {
      const { db } = c.get("services");
      const auth = c.get("auth");
      const id = uuidParam(c, "id");
      const entryId = uuidParam(c, "entryId");
      const input = await parseBody(c, VoidEntrySchema);
      await withActor(db, auth.userId, async (tx) => {
        const current = await rowOr404(tx, id, { lock: true });
        const [entry] = await tx
          .select()
          .from(reservationPayments)
          .where(
            and(eq(reservationPayments.id, entryId), eq(reservationPayments.reservationId, id)),
          );
        if (!entry) throw new AppError("NOT_FOUND", "Defter kaydı bulunamadı.");
        if (entry.voidedAt) throw new AppError("CONFLICT", "Kayıt zaten iptal edilmiş.");
        await assertLedger(tx, current, { voidId: entryId });
        await tx
          .update(reservationPayments)
          .set({ voidedAt: c.get("services").now(), voidReason: input.reason })
          .where(eq(reservationPayments.id, entryId));
        await audit(tx, c, {
          action: "reservation.ledger.void",
          actorId: auth.userId,
          entityType: "reservations",
          entityId: id,
          entityTitle: current.code,
          before: { entryId, kind: entry.kind, amountTryMinor: entry.amountTryMinor },
          after: { reason: input.reason },
        });
      });
      return c.json(await detail(c, id));
    },
  );

  /** Ödeme linki (kart ödemesi): misafire gönderilen bağlantı. Ödendi durumu yalnız ödeme onayıyla. */
  r.on("PUT", "/:id/payment-link", access.permission("reservations.update"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const input = await parseBody(c, PaymentLinkSchema);
    await withActor(db, auth.userId, async (tx) => {
      const current = await rowOr404(tx, id, { lock: true });
      if (current.status !== "pending")
        throw new AppError("CONFLICT", "Ödeme linki yalnız bekleyen rezervasyona eklenir.");
      if (current.paymentLinkStatus === "paid")
        throw new AppError("CONFLICT", "Bu rezervasyonun ödeme linki ödenmiş.");
      await tx
        .update(reservations)
        .set({
          paymentLinkUrl: input.url,
          paymentLinkStatus: "sent",
          paymentLinkSentAt: c.get("services").now(),
          revision: current.revision + 1,
        })
        .where(eq(reservations.id, id));
      await enqueueGuestMail(tx, current, "reservation.payment_link");
      await audit(tx, c, {
        action: "reservation.payment_link.set",
        actorId: auth.userId,
        entityType: "reservations",
        entityId: id,
        entityTitle: current.code,
        before: { status: current.paymentLinkStatus },
        after: { status: "sent" },
      });
    });
    return c.json(await detail(c, id));
  });

  r.on("POST", "/:id/payment-link/expire", access.permission("reservations.update"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    await withActor(db, auth.userId, async (tx) => {
      const current = await rowOr404(tx, id, { lock: true });
      if (current.paymentLinkStatus !== "pending" && current.paymentLinkStatus !== "sent")
        throw new AppError("CONFLICT", "Geçersiz kılınacak aktif ödeme linki yok.");
      await tx
        .update(reservations)
        .set({ paymentLinkStatus: "expired", revision: current.revision + 1 })
        .where(eq(reservations.id, id));
      await audit(tx, c, {
        action: "reservation.payment_link.expire",
        actorId: auth.userId,
        entityType: "reservations",
        entityId: id,
        entityTitle: current.code,
        before: { status: current.paymentLinkStatus },
        after: { status: "expired" },
      });
    });
    return c.json(await detail(c, id));
  });

  /**
   * KRR-22: bekleyen public talebin otomatik ret son tarihini uzatır. Yalnız ödemesi alınmamış, bekleyen,
   * süresi işleyen talep; yeni tarih mevcut tarihten sonra ve en fazla 30 gün ileri. Gerekçe zorunlu; denetlenir.
   */
  r.on("POST", "/:id/expiry", access.permission("reservations.update"), async (c) => {
    const { db, now } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const input = await parseBody(c, ExpiryExtendSchema);
    const until = new Date(input.until);
    await withActor(db, auth.userId, async (tx) => {
      const current = await rowOr404(tx, id, { lock: true });
      const plan = planExpiryExtension(
        {
          source: current.source,
          status: current.status,
          paidMinor: current.paidTryMinor,
          expiresAt: current.expiresAt,
        },
        until,
        now(),
      );
      if (!plan.ok)
        throw plan.reason === "NOT_EXTENDABLE"
          ? new AppError(
              "CONFLICT",
              "Yalnız ödemesi alınmamış, bekleyen public talebin süresi uzatılabilir.",
            )
          : new AppError("VALIDATION_FAILED", "Yeni son tarih geçersiz.", [
              {
                path: "until",
                message:
                  plan.reason === "NOT_LATER"
                    ? "Mevcut son tarihten sonra olmalı"
                    : plan.reason === "IN_PAST"
                      ? "Gelecekte bir zaman olmalı"
                      : "En fazla 30 gün ileri uzatılabilir",
              },
            ]);
      await tx
        .update(reservations)
        .set({ expiresAt: until, revision: current.revision + 1 })
        .where(eq(reservations.id, id));
      await audit(tx, c, {
        action: "reservation.expiry_extend",
        actorId: auth.userId,
        entityType: "reservations",
        entityId: id,
        entityTitle: current.code,
        before: { expiresAt: current.expiresAt?.toISOString() ?? null },
        after: { expiresAt: until.toISOString(), reason: input.reason },
      });
    });
    return c.json(await detail(c, id));
  });

  /** Misafir paylaşım bağlantısı: token yalnız bu yanıtta görünür (veritabanında hash). */
  r.on("POST", "/:id/share-links", access.permission("reservations.update"), async (c) => {
    const { db, now, integrations } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    if (!integrations.publicSiteOrigin)
      throw new AppError("CONFLICT", "Public site adresi (PUBLIC_SITE_ORIGIN) tanımlı değil.");
    const url = await withActor(db, auth.userId, async (tx) => {
      const current = await rowOr404(tx, id);
      if (current.status === "rejected" || current.status === "cancelled")
        throw new AppError(
          "CONFLICT",
          "Reddedilen/iptal edilen rezervasyon için bağlantı oluşturulmaz.",
        );
      const token = await createShareLink(tx, {
        reservationId: id,
        checkOut: parseRange(current.stay).end,
        actorId: auth.userId,
        now: now(),
      });
      await audit(tx, c, {
        action: "reservation.share_link.create",
        actorId: auth.userId,
        entityType: "reservations",
        entityId: id,
        entityTitle: current.code,
      });
      // Token URL fragment'ında (#): sunucu loglarına ve Referer'a düşmez. Misafirin dilinde açılır.
      const { defaultLocale } = await localeSettings(tx);
      return `${integrations.publicSiteOrigin}${sitePath(current.locale ?? defaultLocale, "reservation_check")}#${token}`;
    });
    return c.json({ url }, 201);
  });

  r.on("DELETE", "/:id/share-links", access.permission("reservations.update"), async (c) => {
    const { db, now } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const revoked = await withActor(db, auth.userId, async (tx) => {
      const current = await rowOr404(tx, id);
      const n = await revokeShareLinks(tx, id, now());
      await audit(tx, c, {
        action: "reservation.share_link.revoke",
        actorId: auth.userId,
        entityType: "reservations",
        entityId: id,
        entityTitle: current.code,
        after: { revoked: n },
      });
      return n;
    });
    return c.json({ revoked });
  });

  r.on("GET", "/:id/voucher", access.permission("reservations.view"), async (c) => {
    const { db, now } = c.get("services");
    const data = await voucherData(db, uuidParam(c, "id"), now());
    if (!data) throw new AppError("NOT_FOUND", "Rezervasyon bulunamadı.");
    return c.json(data);
  });

  return r;
}
