import {
  AdminReservationCreateSchema,
  AdminReservationUpdateSchema,
  PaidAmountSchema,
  PaymentLinkSchema,
  QuoteRequestSchema,
  ReservationListQuerySchema,
  StatusChangeSchema,
} from "@villa/contracts";
import {
  adminStayPolicy,
  fromDecimal,
  money,
  applySpecialDiscount,
  paymentSplit,
  specialDiscountIssues,
  planStatusChange,
  sitePath,
} from "@villa/domain";
import {
  bankAccounts,
  mailOutbox,
  paymentMethods,
  reservationStatusHistory,
  reservations,
  villas,
  westernUnionAccounts,
} from "@villa/db/schema";
import { and, asc, count, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import type { Context } from "hono";
import { audit } from "../http/audit.ts";
import { bumpCache } from "../http/cache.ts";
import type { AppEnv } from "../http/context.ts";
import { single, withActor, type Tx } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, parseQuery, uuidParam } from "../http/validate.ts";
import { adminRecipients, enqueueMail } from "../mail/outbox.ts";
import { createShareLink, revokeShareLinks } from "../reservations/share.ts";
import { voucherData } from "../reservations/voucher.ts";
import {
  assertAvailable,
  bookingVilla,
  guestFields,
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

const PAYMENT_GUARD =
  "Ödeme alınmadan rezervasyon onaylanamaz. Önce 'Yapılmış ön ödeme' ya da 'Yapılmış kapıda ödeme' alanını doldurun.";

/**
 * REZERVASYON YÖNETİMİ (Faz 5, ADR 0013).
 *
 * - Tutarları sunucu hesaplar (fiyat motoru → snapshot). Özel fiyat yalnız gerekçeyle ve denetimle.
 * - Takvim: tüm yazımlar villa takvim kilidi altında; çakışma domain'de anlaşılır mesajla, veritabanında
 *   kesin olarak (EXCLUDE + harici takvim koruyucusu) engellenir. Ret/iptal bloğu aynı transaction'da kaldırır.
 * - Durum: domain `planStatusChange` + veritabanı geçiş koruyucusu; her geçiş gerekçesiyle geçmişe yazılır.
 * - Para (eski sistemle aynı): tek "Alınan tutar" (paid_try_minor) yönetici tarafından girilir; ödeme durumu
 *   bundan hesaplanır. Şimdi ödenecek tutar otomatik (konaklama × oran) veya elle; girişte ödenecek = toplam − bu.
 *   Kur ve tutarlar rezervasyonda SABİTTİR: yalnız tarih/villa, havuz ısıtma veya özel fiyat değişince yeniden
 *   fiyatlanır (o anki kurla). Ödeme defteri ve depozito hareketleri yoktur (eski kayıtlar korunur).
 * - Onay: durum "onaylandı" + alınan tutar > 0 → ödeme linki "ödendi", "Ödemeniz alındı" ve "Rezervasyonunuz
 *   onaylandı" e-postaları (misafir) + yönetici bildirimleri — yalnız geçişte bir kez.
 * - Yetki: onay `reservations.confirm_payment`; ret/iptal `reservations.cancel`;
 *   yeniden açma `reservations.update`. Kişisel veri `guests.view_pii` yoksa maskelenir.
 */
type Services = AppEnv["Variables"]["services"];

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

/** Geniş alanlar için kapak: 1200 px'e en yakın büyük boy, yoksa eldekinin en büyüğü. */
function widePhoto(variants: { width: number; key: string }[] | null) {
  const sorted = [...(variants ?? [])].sort((a, b) => a.width - b.width);
  return sorted.find((v) => v.width >= 1200) ?? sorted.at(-1);
}

async function detail(c: Context<AppEnv>, id: string) {
  const { db, cipher, storage } = c.get("services");
  const row = await rowOr404(db, id);
  const [villa] = await db
    .select({
      id: villas.id,
      // Gerçek isim isteğe bağlı: yoksa sitedeki başlık (Türkçe öncelikli) gösterilir.
      realTitle: sql<
        string | null
      >`coalesce(${villas.realTitle}, (SELECT t.title FROM villa_translations t WHERE t.villa_id = "villas"."id" ORDER BY (t.locale = 'tr') DESC, t.locale LIMIT 1))`,
      bedrooms: villas.bedrooms,
      coverVariants: sql<
        { width: number; key: string }[] | null
      >`(SELECT i.variants FROM villa_images i WHERE i.villa_id = "villas"."id" AND i.is_cover)`,
    })
    .from(villas)
    .where(eq(villas.id, row.villaId));
  const cover = widePhoto(villa?.coverVariants ?? null);
  const history = await db
    .select()
    .from(reservationStatusHistory)
    .where(eq(reservationStatusHistory.reservationId, id))
    .orderBy(asc(reservationStatusHistory.changedAt));
  const rateBp = await prepaymentRateBp(db, row.villaId).catch(
    async () => (await siteTerms(db)).prepaymentRateBp,
  );
  const split = paymentSplit({
    // Otomatik ön ödeme indirimsiz tabandan (kayıtlı toplam + özel indirimler).
    totalTryMinor: row.totalTryMinor + row.ownerDiscountTryMinor + row.companyDiscountTryMinor,
    cleaningTryMinor: row.cleaningTryMinor,
    poolHeatingTryMinor: row.poolHeatingTryMinor,
    prepaymentRate: rateBp,
    preference: "prepayment",
  });
  return {
    ...presentReservation(row as ReservationRow, canSeePii(c), cipher),
    villa: villa ? { id: villa.id, realTitle: villa.realTitle } : null,
    villaPhotoUrl: cover ? storage.publicUrl(cover.key) : null,
    villaBedrooms: villa?.bedrooms ?? null,
    statusHistory: history,
    /** Otomatik ön ödeme (o anki oranla, kayıtlı tutarlardan) — "Otomatik ön ödemeyi doldur" için. */
    autoPrepaymentTryMinor: split.autoPrepaymentTryMinor,
    prepaymentRateBp: rateBp,
  };
}

async function enqueueGuestMail(
  tx: Tx,
  row: { id: string; email: string | null; locale: string | null },
  template:
    | "reservation.received"
    | "reservation.confirmed"
    | "reservation.cancelled"
    | "reservation.payment_link"
    | "reservation.payment_received"
    | "reservation.bank_details"
    | "reservation.western_union_details"
    | "reservation.paypal_details",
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

async function enqueueAdminMail(
  tx: Tx,
  c: Context<AppEnv>,
  reservationId: string,
  template: "admin.reservation_request" | "admin.payment_received" | "admin.reservation_confirmed",
) {
  for (const to of await adminRecipients(tx, c.get("services").integrations.mail.adminNotifyTo))
    await enqueueMail(tx, {
      template,
      to,
      locale: "tr",
      entityType: "reservations",
      entityId: reservationId,
    });
}

/**
 * Onaya geçişin yan etkileri (eski sistemle aynı sıra): ödeme linki "ödendi", önce "Ödemeniz alındı", sonra
 * "Rezervasyonunuz onaylandı" (misafir) + yönetici bildirimleri. Yalnız durum gerçekten onaya geçtiğinde çağrılır.
 */
async function onConfirmed(
  tx: Tx,
  c: Context<AppEnv>,
  row: {
    id: string;
    email: string | null;
    locale: string | null;
    paymentLinkStatus: string | null;
  },
) {
  if (row.paymentLinkStatus === "pending" || row.paymentLinkStatus === "sent")
    await tx
      .update(reservations)
      .set({ paymentLinkStatus: "paid" })
      .where(eq(reservations.id, row.id));
  await enqueueGuestMail(tx, row, "reservation.payment_received");
  await enqueueAdminMail(tx, c, row.id, "admin.payment_received");
  await enqueueGuestMail(tx, row, "reservation.confirmed");
  await enqueueAdminMail(tx, c, row.id, "admin.reservation_confirmed");
}

/**
 * Onay sonrası: aynı villada tarihleri çakışan BEKLEYEN talepler otomatik reddedilir (site sahibinin kararı).
 * Her biri için gerekçeli durum geçmişi, misafire iptal e-postası ve denetim kaydı yazılır; aynı transaction.
 */
async function rejectOverlappingPending(
  tx: Tx,
  c: Context<AppEnv>,
  confirmed: { id: string; code: string; villaId: string; stay: string },
) {
  const auth = c.get("auth");
  const others = await tx
    .select()
    .from(reservations)
    .where(
      and(
        eq(reservations.villaId, confirmed.villaId),
        eq(reservations.status, "pending"),
        sql`${reservations.stay} && ${confirmed.stay}::daterange`,
        sql`${reservations.id} <> ${confirmed.id}`,
      ),
    )
    .for("update");
  if (others.length === 0) return;
  const reason = `Tarihler başka bir rezervasyonla (${confirmed.code}) onaylandı`;
  await setStatusReason(tx, reason);
  for (const other of others) {
    const updated = single(
      await tx
        .update(reservations)
        .set({ status: "rejected", revision: other.revision + 1 })
        .where(eq(reservations.id, other.id))
        .returning(),
    );
    await enqueueGuestMail(tx, updated, "reservation.cancelled");
    await audit(tx, c, {
      action: "reservation.status.rejected",
      actorId: auth.userId,
      entityType: "reservations",
      entityId: other.id,
      entityTitle: other.code,
      before: { status: "pending" },
      after: { status: "rejected", reason, automatic: true, confirmedReservationId: confirmed.id },
    });
  }
}

/** Villa/site ön ödeme oranı (yeni hesaplarda kullanılır; kayıtlı tutarlar değişmez). */
async function prepaymentRateBp(db: Services["db"] | Tx, villaId: string) {
  const terms = await siteTerms(db);
  const villa = await bookingVilla(db, villaId, { publicOnly: false });
  return villa.prepaymentRateBp ?? terms.prepaymentRateBp;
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
    prepaymentAmount?: string | null;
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
  const { quote, rates } = await quoteOrThrow(tx, villa, stay, input.poolHeating);
  const snapshot = await snapshotFor(tx, villa, {
    quote,
    rates,
    preference: input.paymentPreference,
    poolHeating: input.poolHeating,
    manualPrepayment: input.prepaymentAmount ?? null,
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

/**
 * Rezervasyona özel indirim (emlak sahibi / firma) indirimsiz taban tutarlara uygulanır; sınır aşımı alan
 * hatasıdır. Dönen sütunlar kayda yazılır (toplam, ön ödeme, kapıda ödeme, komisyon indirimli).
 */
function specialDiscountColumns(
  base: {
    totalTryMinor: number;
    cleaningTryMinor: number;
    poolHeatingTryMinor: number;
    prepaymentTryMinor: number;
    remainingTryMinor: number;
    commissionTryMinor: number | null;
  },
  d: { ownerTryMinor: number; companyTryMinor: number },
) {
  const issues = specialDiscountIssues(base, d);
  if (issues.length > 0)
    throw new AppError("VALIDATION_FAILED", issues[0]?.message ?? "İndirim geçersiz.", issues);
  return {
    ...applySpecialDiscount(base, d),
    ownerDiscountTryMinor: d.ownerTryMinor,
    companyDiscountTryMinor: d.companyTryMinor,
  };
}

const discountMinor = (d: { owner: string; company: string }) => ({
  ownerTryMinor: fromDecimal(d.owner, "TRY").amount,
  companyTryMinor: fromDecimal(d.company, "TRY").amount,
});

/** Fiyat snapshot'ı kayıt sütunlarına. */
function snapshotColumns(snapshot: Awaited<ReturnType<typeof snapshotFor>>) {
  return snapshot;
}

/**
 * Yalnız admin alanları: çocuk sayısı (toplam kişinin içinde; en az bir yetişkin) ve "bizim not". Public talep
 * bu alanları göndermez (şema varsayılanı: 0 / boş).
 */
function adminOnlyFields(input: { guests: number; children: number; internalNote: string | null }) {
  if (input.children >= input.guests)
    throw new AppError("VALIDATION_FAILED", "Misafir bilgileri geçersiz.", [
      { path: "children", message: "Çocuk sayısı toplam kişiden az olmalı (en az 1 yetişkin)" },
    ]);
  return { children: input.children, internalNote: input.internalNote };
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
    const { db, cipher, storage } = c.get("services");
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
      .select({
        row: reservations,
        // Liste için villanın kapak görseli (küçük boyut); kapak yoksa null.
        coverVariants: sql<
          { width: number; key: string }[] | null
        >`(SELECT i.variants FROM villa_images i WHERE i.villa_id = "reservations"."villa_id" AND i.is_cover)`,
        villaBedrooms: sql<
          number | null
        >`(SELECT v.bedrooms FROM villas v WHERE v.id = "reservations"."villa_id")`,
      })
      .from(reservations)
      .where(where)
      .orderBy(desc(reservations.createdAt))
      .limit(q.limit)
      .offset(q.offset);
    const [total] = await db.select({ n: count() }).from(reservations).where(where);
    return c.json({
      items: rows.map(({ row, coverVariants, villaBedrooms }) => {
        // En küçük boyut yeter (listede ~40 px).
        const thumb = coverVariants?.reduce<{ width: number; key: string } | undefined>(
          (a, v) => (!a || v.width < a.width ? v : a),
          undefined,
        );
        // Kart görünümünün geniş görseli: 800 px'e en yakın büyük boy.
        const wide =
          coverVariants &&
          ([...coverVariants].sort((a, b) => a.width - b.width).find((v) => v.width >= 800) ??
            thumb);
        return {
          ...presentReservation(row as ReservationRow, pii, cipher),
          villaCoverUrl: thumb ? storage.publicUrl(thumb.key) : null,
          villaPhotoUrl: wide ? storage.publicUrl(wide.key) : null,
          villaBedrooms,
        };
      }),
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
    const { reservationId, ...input } = await parseBody(c, QuoteRequestSchema);
    // Düzenlemede yalnız kendi bloğu yok sayılır (PUT ile aynı kural); diğer kayıtlar denetlenmeye devam eder.
    const priced = await priceStay(
      db,
      c,
      { ...input, paymentPreference: "prepayment" },
      reservationId,
    );
    const { quote, rates } = await quoteOrThrow(db, priced.villa, priced.stay, input.poolHeating);
    const full = await snapshotFor(db, priced.villa, {
      quote,
      rates,
      preference: "full_payment",
      poolHeating: input.poolHeating,
    });
    let available = true;
    try {
      await assertAvailable(db, input.villaId, priced.stay, reservationId);
    } catch {
      available = false;
    }
    return c.json({
      available,
      violations: priced.violations,
      prepayment: priced.snapshot,
      fullPayment: full,
      /** Ön ödeme oranı (baz puan): formda otomatik ön ödeme ve elle tutar hesabı için. */
      prepaymentRateBp: await prepaymentRateBp(db, priced.villa.id),
      /** Villada bu tarihlerde havuz ısıtma sunuluyor mu (ücret tanımlı + ısıtma ayları); formda gösterim için. */
      poolHeatingOffered: quote.poolHeating.offered,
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
            ...adminOnlyFields(input),
            paymentMethodId: input.paymentMethodId,
            paymentPreference: input.paymentPreference,
            ...snapshotColumns(priced.snapshot),
            ...specialDiscountColumns(priced.snapshot, discountMinor(input.specialDiscount)),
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
          children: row.children,
          hasInternalNote: Boolean(row.internalNote),
          prepaymentTryMinor: row.prepaymentTryMinor,
          ownerDiscountTryMinor: row.ownerDiscountTryMinor,
          companyDiscountTryMinor: row.companyDiscountTryMinor,
          overriddenStayRules:
            priced.violations.length > 0 ? priced.violations.map((v) => v.code) : undefined,
        },
      });
      // Eski sistemle aynı: admin oluşturmada da "talebiniz alındı" (misafir) + yönetici bildirimi.
      await enqueueGuestMail(tx, row, "reservation.received");
      await enqueueAdminMail(tx, c, row.id, "admin.reservation_request");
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
      const manual = adminOnlyFields(input);
      // Yapılmış ön ödeme + yapılmış kapıda ödeme; toplam alınan tutarı tetikleyici hesaplar (0013).
      const prepaymentPaidTryMinor =
        input.prepaymentPaid === undefined
          ? current.prepaymentPaidTryMinor
          : fromDecimal(input.prepaymentPaid, "TRY").amount;
      const onArrivalPaidTryMinor =
        input.onArrivalPaid === undefined
          ? current.onArrivalPaidTryMinor
          : fromDecimal(input.onArrivalPaid, "TRY").amount;
      const paidTryMinor = prepaymentPaidTryMinor + onArrivalPaidTryMinor;
      const confirming = input.status === "confirmed" && current.status !== "confirmed";
      if ((current.status === "confirmed" || confirming) && paidTryMinor <= 0)
        throw new AppError("VALIDATION_FAILED", PAYMENT_GUARD, [
          {
            path: "prepaymentPaid",
            message: "Onaylı rezervasyonda alınan tutar 0'dan büyük olmalı",
          },
        ]);
      if (confirming && current.status !== "pending")
        throw new AppError(
          "CONFLICT",
          "Reddedilen/iptal edilen rezervasyon önce yeniden açılmalı.",
        );
      if (confirming && !auth.authz.permissions.has("reservations.confirm_payment"))
        throw new AppError("FORBIDDEN", "Rezervasyonu onaylama yetkiniz yok.");
      if (
        (prepaymentPaidTryMinor !== current.prepaymentPaidTryMinor ||
          onArrivalPaidTryMinor !== current.onArrivalPaidTryMinor) &&
        !auth.authz.permissions.has("reservations.confirm_payment")
      )
        throw new AppError("FORBIDDEN", "Alınan tutarı değiştirme yetkiniz yok.");
      const blocking = current.status === "pending" || current.status === "confirmed";
      const stayChanged =
        pgRange(stay) !== pgRange(parseRange(current.stay)) || villa.id !== current.villaId;
      if (blocking && stayChanged) {
        assertRules(
          await stayRuleViolations(tx, villa, stay, c.get("services").now(), id),
          input.overrideStayRules,
        );
        await assertAvailable(tx, villa.id, stay, id);
      } else if (confirming) {
        // Bekleyen talep blok tutmaz: onayda takvim yeniden kontrol edilir.
        await assertAvailable(tx, villa.id, stay, id);
      }
      // Kur sabitleme (eski sistemle aynı): yalnız tarih/villa veya havuz ısıtma değişince yeniden
      // fiyatlanır. Aksi halde kayıtlı tutarlar ve kur korunur; yalnız ödeme bölümü (tercih / elle ön ödeme)
      // kayıtlı toplamdan yeniden hesaplanır. Tarih/villa değişince elle ön ödeme yok sayılır (otomatiğe döner).
      const reprice = stayChanged || input.poolHeating !== current.poolHeatingRequested;
      // Özel indirim: gönderilmezse kayıtlı değer korunur. Her iki yolda da indirimsiz tabana uygulanır.
      const discount = input.specialDiscount
        ? discountMinor(input.specialDiscount)
        : {
            ownerTryMinor: current.ownerDiscountTryMinor,
            companyTryMinor: current.companyDiscountTryMinor,
          };
      let moneyCols;
      if (reprice) {
        const { snapshot } = await priceStay(
          tx,
          c,
          { ...input, prepaymentAmount: stayChanged ? null : input.prepaymentAmount },
          id,
        );
        moneyCols = {
          ...snapshotColumns(snapshot),
          ...specialDiscountColumns(snapshot, discount),
        };
      } else {
        // Kayıtlı tutarlar indirimli: taban = kayıtlı + kayıtlı özel indirimler.
        const baseTotal =
          current.totalTryMinor + current.ownerDiscountTryMinor + current.companyDiscountTryMinor;
        const split = paymentSplit({
          totalTryMinor: baseTotal,
          cleaningTryMinor: current.cleaningTryMinor,
          poolHeatingTryMinor: current.poolHeatingTryMinor,
          prepaymentRate: villa.prepaymentRateBp ?? terms.prepaymentRateBp,
          preference: input.paymentPreference,
          manualPrepaymentTryMinor:
            input.prepaymentAmount === null
              ? null
              : fromDecimal(input.prepaymentAmount, "TRY").amount,
        });
        moneyCols = specialDiscountColumns(
          {
            totalTryMinor: baseTotal,
            cleaningTryMinor: current.cleaningTryMinor,
            poolHeatingTryMinor: current.poolHeatingTryMinor,
            prepaymentTryMinor: split.prepaymentTryMinor,
            remainingTryMinor: split.remainingTryMinor,
            commissionTryMinor:
              current.commissionTryMinor === null
                ? null
                : current.commissionTryMinor + current.companyDiscountTryMinor,
          },
          discount,
        );
      }
      if (confirming) await setStatusReason(tx, "Ödeme alındı, rezervasyon onaylandı");
      const [row] = await tx
        .update(reservations)
        .set({
          // Tarih/villa yalnız değiştiyse yazılır (takvim bloğu gereksiz yere yeniden kontrol edilmez).
          ...(stayChanged ? { villaId: villa.id, stay: pgRange(stay) } : {}),
          locale: input.locale,
          ...guestFields(guestInput(input), villa, cipher, { requireIdentity: false }),
          ...manual,
          // Kimlik alanı boş gönderildiyse mevcut şifreli değer korunur (istemci açık değeri bilmez).
          ...(input.identityNumber === null
            ? { identityNumberEncrypted: current.identityNumberEncrypted }
            : {}),
          paymentMethodId: input.paymentMethodId,
          paymentPreference: input.paymentPreference,
          ...moneyCols,
          prepaymentPaidTryMinor,
          onArrivalPaidTryMinor,
          ...(confirming ? { status: "confirmed" as const } : {}),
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
        before: {
          ...auditView(current),
          villaId: current.villaId,
          paidTryMinor: current.paidTryMinor,
          prepaymentPaidTryMinor: current.prepaymentPaidTryMinor,
          onArrivalPaidTryMinor: current.onArrivalPaidTryMinor,
          prepaymentTryMinor: current.prepaymentTryMinor,
          ownerDiscountTryMinor: current.ownerDiscountTryMinor,
          companyDiscountTryMinor: current.companyDiscountTryMinor,
        },
        after: {
          ...auditView(row),
          villaId: row.villaId,
          repriced: reprice,
          children: row.children,
          internalNoteChanged: row.internalNote !== current.internalNote,
          paidTryMinor: row.paidTryMinor,
          prepaymentPaidTryMinor: row.prepaymentPaidTryMinor,
          onArrivalPaidTryMinor: row.onArrivalPaidTryMinor,
          prepaymentTryMinor: row.prepaymentTryMinor,
          ownerDiscountTryMinor: row.ownerDiscountTryMinor,
          companyDiscountTryMinor: row.companyDiscountTryMinor,
        },
      });
      if (confirming) await onConfirmed(tx, c, row);
      // Onaylanan veya tarihi değişen onaylı rezervasyonla çakışan bekleyen talepler reddedilir.
      if (row.status === "confirmed" && (confirming || stayChanged))
        await rejectOverlappingPending(tx, c, row);
      return { before: current, after: row };
    });
    await bumpCache(redis, `villa:${result.before.villaId}`, `villa:${result.after.villaId}`);
    return c.json(await detail(c, id));
  });

  /**
   * Kalıcı silme: yalnız iptal edilmiş / reddedilmiş rezervasyon (aktif kayıt önce iptal edilir). Durum geçmişi,
   * paylaşım bağlantıları ve takvim bloğu birlikte silinir (yabancı anahtar: cascade); gönderilmemiş e-postaları
   * kuyruktan kaldırılır. Denetim kaydında silinen rezervasyonun özeti kalır.
   */
  r.on("DELETE", "/:id", access.permission("reservations.cancel"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const removed = await withActor(db, auth.userId, async (tx) => {
      const current = await rowOr404(tx, id, { lock: true });
      if (current.status !== "cancelled" && current.status !== "rejected")
        throw new AppError(
          "CONFLICT",
          "Yalnız iptal edilmiş veya reddedilmiş rezervasyon silinebilir. Önce rezervasyonu iptal edin.",
        );
      await tx
        .delete(mailOutbox)
        .where(
          and(
            eq(mailOutbox.entityType, "reservations"),
            eq(mailOutbox.entityId, id),
            or(eq(mailOutbox.status, "pending"), eq(mailOutbox.status, "failed")),
          ),
        );
      await tx.delete(reservations).where(eq(reservations.id, id));
      await audit(tx, c, {
        action: "reservation.delete",
        actorId: auth.userId,
        entityType: "reservations",
        entityId: id,
        entityTitle: current.code,
        before: {
          ...auditView(current),
          villaId: current.villaId,
          paidTryMinor: current.paidTryMinor,
        },
      });
      return current;
    });
    await bumpCache(redis, `villa:${removed.villaId}`);
    return c.body(null, 204);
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
              ? PAYMENT_GUARD
              : plan.reason === "NO_CHANGE"
                ? "Rezervasyon zaten bu durumda."
                : "Bu durum geçişine izin verilmiyor.",
          );
        if (plan.requiresAvailabilityCheck)
          await assertAvailable(tx, current.villaId, parseRange(current.stay), id);
        await setStatusReason(
          tx,
          input.reason ?? (plan.isConfirmation ? "Ödeme alındı, rezervasyon onaylandı" : null),
        );
        const updated = single(
          await tx
            .update(reservations)
            .set({
              status: input.to,
              revision: current.revision + 1,
            })
            .where(eq(reservations.id, id))
            .returning(),
        );
        // Eski sistemle aynı: onay → ödeme alındı + onay e-postaları; ret veya iptal → iptal e-postası.
        if (plan.isConfirmation) {
          await onConfirmed(tx, c, updated);
          await rejectOverlappingPending(tx, c, updated);
        }
        if (input.to === "cancelled" || input.to === "rejected")
          await enqueueGuestMail(tx, updated, "reservation.cancelled");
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

  /** Tahsilat: yapılmış ön ödeme ve yapılmış kapıda ödeme (toplam alınan tutarı tetikleyici hesaplar). */
  r.on("PUT", "/:id/paid-amount", access.permission("reservations.confirm_payment"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const input = await parseBody(c, PaidAmountSchema);
    const prepaymentPaidTryMinor = fromDecimal(input.prepaymentPaid, "TRY").amount;
    const onArrivalPaidTryMinor = fromDecimal(input.onArrivalPaid, "TRY").amount;
    const paidTryMinor = prepaymentPaidTryMinor + onArrivalPaidTryMinor;
    await withActor(db, auth.userId, async (tx) => {
      const current = await rowOr404(tx, id, { lock: true });
      if (current.status === "confirmed" && paidTryMinor <= 0)
        throw new AppError(
          "VALIDATION_FAILED",
          "Onaylı rezervasyonda alınan tutar 0 olamaz; önce rezervasyonu iptal edin.",
          [
            {
              path: "prepaymentPaid",
              message: "Onaylı rezervasyonda alınan tutar 0'dan büyük olmalı",
            },
          ],
        );
      await tx
        .update(reservations)
        .set({ prepaymentPaidTryMinor, onArrivalPaidTryMinor, revision: current.revision + 1 })
        .where(eq(reservations.id, id));
      await audit(tx, c, {
        action: "reservation.paid_amount",
        actorId: auth.userId,
        entityType: "reservations",
        entityId: id,
        entityTitle: current.code,
        before: {
          paidTryMinor: current.paidTryMinor,
          prepaymentPaidTryMinor: current.prepaymentPaidTryMinor,
          onArrivalPaidTryMinor: current.onArrivalPaidTryMinor,
        },
        after: { paidTryMinor, prepaymentPaidTryMinor, onArrivalPaidTryMinor },
      });
    });
    return c.json(await detail(c, id));
  });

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
   * Ödeme talebi (eski sistemle aynı): misafirin ödeme yöntemine göre e-posta — kartla ödemede ödeme linki,
   * havale/EFT'de banka bilgileri, Western Union'da WU bilgileri. Başarılıysa ödeme talebi "gönderildi".
   */
  r.on("POST", "/:id/payment-request", access.permission("reservations.update"), async (c) => {
    const { db, now } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    await withActor(db, auth.userId, async (tx) => {
      const current = await rowOr404(tx, id, { lock: true });
      if (current.status !== "pending")
        throw new AppError("CONFLICT", "Ödeme talebi yalnız bekleyen rezervasyona gönderilir.");
      if (current.paymentLinkStatus === "paid")
        throw new AppError("CONFLICT", "Bu rezervasyonun ödemesi onaylanmış.");
      if (!current.email) throw new AppError("CONFLICT", "Misafirin e-posta adresi yok.");
      const [method] = current.paymentMethodId
        ? await tx
            .select({ type: paymentMethods.type, paypalEmail: paymentMethods.paypalEmail })
            .from(paymentMethods)
            .where(eq(paymentMethods.id, current.paymentMethodId))
        : [];
      let template:
        | "reservation.payment_link"
        | "reservation.bank_details"
        | "reservation.western_union_details"
        | "reservation.paypal_details";
      if (method?.type === "paypal" && !current.paymentLinkUrl) {
        // Rezervasyona özel link yoksa Ayarlar'daki PayPal adresi gönderilir.
        if (!method.paypalEmail)
          throw new AppError(
            "CONFLICT",
            "PayPal adresi yok — Ayarlar › Ödeme yöntemleri › PayPal'a e-posta adresini girin.",
          );
        template = "reservation.paypal_details";
      } else if (method?.type === "credit_card" || method?.type === "paypal") {
        if (!current.paymentLinkUrl)
          throw new AppError("CONFLICT", "Ödeme linki boş — önce link kaydedin.");
        template = "reservation.payment_link";
      } else if (method?.type === "bank_transfer") {
        const [bank] = await tx
          .select({ id: bankAccounts.id })
          .from(bankAccounts)
          .where(eq(bankAccounts.isActive, true))
          .limit(1);
        if (!bank) throw new AppError("CONFLICT", "Aktif banka hesabı bulunamadı.");
        template = "reservation.bank_details";
      } else if (method?.type === "western_union") {
        const [wu] = await tx
          .select({ id: westernUnionAccounts.id })
          .from(westernUnionAccounts)
          .where(eq(westernUnionAccounts.isActive, true))
          .limit(1);
        if (!wu) throw new AppError("CONFLICT", "Aktif Western Union kaydı bulunamadı.");
        template = "reservation.western_union_details";
      } else throw new AppError("CONFLICT", "Bu ödeme yöntemi için ödeme talebi gönderilemez.");
      await tx
        .update(reservations)
        .set({
          paymentLinkStatus: "sent",
          paymentLinkSentAt: now(),
          revision: current.revision + 1,
        })
        .where(eq(reservations.id, id));
      await enqueueGuestMail(tx, current, template);
      await audit(tx, c, {
        action: "reservation.payment_request",
        actorId: auth.userId,
        entityType: "reservations",
        entityId: id,
        entityTitle: current.code,
        before: { status: current.paymentLinkStatus },
        after: { status: "sent", template },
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
