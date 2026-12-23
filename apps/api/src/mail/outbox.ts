import { mailOutbox, siteSettings } from "@villa/db/schema";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import type { AdminServices } from "../http/context.ts";
import type { Tx } from "../http/db.ts";
import {
  loadAdminNotice,
  loadBrand,
  loadGuestInquiry,
  loadReservationView,
  toLocale,
} from "./context.ts";
import {
  ADMIN_TEMPLATES,
  AUTH_TEMPLATES,
  GUEST_INQUIRY_TEMPLATES,
  renderGuestInquiry,
  type GuestInquiryTemplate,
  RESERVATION_TEMPLATES,
  renderAdmin,
  renderAuth,
  renderReservation,
  type AdminTemplate,
  type AuthTemplate,
  type Rendered,
  type ReservationTemplate,
} from "./templates.ts";
import { MailSendError } from "./transport.ts";

/**
 * MAIL OUTBOX GÖNDERİCİSİ.
 *
 * - İş akışı maili kendi transaction'ında outbox'a yazar; burada gönderilir (iş başarısızsa mail yok,
 *   sağlayıcı çökse mail kaybolmaz).
 * - Birden çok süreç güvenle çalışır: satırlar `FOR UPDATE SKIP LOCKED` ile alınır ve 10 dakikalık
 *   kiralama ile "gönderiliyor" yapılır. Süreç çökerse kiralama dolunca satır yeniden alınır.
 * - Sağlayıcıya outbox kimliği tekrar-koruma anahtarı olarak gider: yeniden deneme aynı maili iki kez göndermez.
 * - Geçici hata → artan bekleme (1 dk … 12 sa), en fazla 8 deneme. Kalıcı hata (geçersiz adres, bilinmeyen
 *   şablon, silinmiş kayıt) → yeniden denenmez.
 * - Bağlantı/token içeren yükler (davet, şifre sıfırlama) gönderimden veya kalıcı hatadan sonra silinir.
 */
export const MAX_ATTEMPTS = 8;
const LEASE_MS = 10 * 60_000;
const BACKOFF_MS = [
  60_000,
  5 * 60_000,
  15 * 60_000,
  60 * 60_000,
  3 * 3600_000,
  6 * 3600_000,
  12 * 3600_000,
];

export function backoffMs(attempt: number): number {
  return BACKOFF_MS[Math.min(Math.max(attempt - 1, 0), BACKOFF_MS.length - 1)] ?? 12 * 3600_000;
}

const SENSITIVE_PAYLOAD = new Set<string>(["auth.invite", "auth.password_reset"]);

type Row = typeof mailOutbox.$inferSelect;
type Services = Pick<AdminServices, "db" | "mailer" | "now" | "integrations" | "adminOrigin">;

export interface OutboxSummary {
  claimed: number;
  sent: number;
  retried: number;
  failedPermanently: number;
}

async function claim(services: Services, batch: number): Promise<Row[]> {
  const now = services.now();
  return services.db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(mailOutbox)
      .where(
        and(
          inArray(mailOutbox.status, ["pending", "failed", "sending"]),
          lte(mailOutbox.nextAttemptAt, now),
          sql`${mailOutbox.attempts} < ${MAX_ATTEMPTS}`,
        ),
      )
      .orderBy(mailOutbox.nextAttemptAt)
      .limit(batch)
      .for("update", { skipLocked: true });
    if (rows.length === 0) return [];
    return tx
      .update(mailOutbox)
      .set({
        status: "sending",
        attempts: sql`${mailOutbox.attempts} + 1`,
        nextAttemptAt: new Date(now.getTime() + LEASE_MS),
      })
      .where(
        inArray(
          mailOutbox.id,
          rows.map((r) => r.id),
        ),
      )
      .returning();
  });
}

async function render(services: Services, row: Row): Promise<Rendered> {
  const { db } = services;
  const brand = await loadBrand(db);
  const locale = toLocale(row.locale);
  if ((AUTH_TEMPLATES as string[]).includes(row.template))
    return renderAuth(row.template as AuthTemplate, row.payload, locale, brand);
  if ((RESERVATION_TEMPLATES as string[]).includes(row.template)) {
    const payload = row.payload as { reservationId?: unknown };
    if (typeof payload?.reservationId !== "string")
      throw new MailSendError("payload_invalid", false);
    const view = await loadReservationView(db, payload.reservationId, {
      locale,
      withShareLink:
        row.template === "reservation.received" || row.template === "reservation.confirmed",
      publicSiteOrigin: services.integrations.publicSiteOrigin,
      now: services.now(),
    });
    if (!view) throw new MailSendError("entity_missing", false);
    return renderReservation(row.template as ReservationTemplate, view, locale, brand);
  }
  if ((ADMIN_TEMPLATES as string[]).includes(row.template)) {
    if (!row.entityId) throw new MailSendError("payload_invalid", false);
    const data = await loadAdminNotice(
      db,
      row.template as AdminTemplate,
      row.entityId,
      services.adminOrigin,
    );
    if (!data) throw new MailSendError("entity_missing", false);
    return renderAdmin(row.template as AdminTemplate, data, brand);
  }
  if ((GUEST_INQUIRY_TEMPLATES as string[]).includes(row.template)) {
    if (!row.entityId) throw new MailSendError("payload_invalid", false);
    const view = await loadGuestInquiry(
      db,
      row.template as GuestInquiryTemplate,
      row.entityId,
      locale,
    );
    if (!view) throw new MailSendError("entity_missing", false);
    return renderGuestInquiry(row.template as GuestInquiryTemplate, view, locale, brand);
  }
  throw new MailSendError("unknown_template", false);
}

async function sender(services: Services): Promise<string> {
  const brand = await loadBrand(services.db);
  const address = brand.from ?? services.integrations.mail.from;
  if (!address) throw new MailSendError("sender_not_configured", true);
  const name = (brand.fromName ?? services.integrations.mail.fromName ?? "")
    .replace(/["\r\n<>]/g, "")
    .trim();
  return name ? `"${name}" <${address}>` : address;
}

export async function processOutbox(
  services: Services,
  options: { batch?: number } = {},
): Promise<OutboxSummary> {
  const summary: OutboxSummary = { claimed: 0, sent: 0, retried: 0, failedPermanently: 0 };
  // Mail sağlayıcısı henüz bağlı değil: satırlara dokunma (deneme sayısı artmasın), sonra gönderilsin.
  if (services.mailer.name === "paused") return summary;
  const rows = await claim(services, options.batch ?? 20);
  summary.claimed = rows.length;
  for (const row of rows) {
    try {
      const rendered = await render(services, row);
      const result = await services.mailer.send({
        idempotencyKey: row.id,
        from: await sender(services),
        to: row.toEmail,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
      await services.db
        .update(mailOutbox)
        .set({
          status: "sent",
          sentAt: services.now(),
          providerMessageId: result.providerMessageId,
          lastError: null,
          ...(SENSITIVE_PAYLOAD.has(row.template) ? { payload: {} } : {}),
        })
        .where(eq(mailOutbox.id, row.id));
      summary.sent += 1;
    } catch (err) {
      const e =
        err instanceof MailSendError
          ? err
          : new MailSendError(
              err instanceof Error && err.message === "payload_invalid"
                ? "payload_invalid"
                : "render_error",
              false,
            );
      const permanent = !e.retryable || row.attempts >= MAX_ATTEMPTS;
      await services.db
        .update(mailOutbox)
        .set({
          status: "failed",
          lastError: e.code,
          nextAttemptAt: new Date(services.now().getTime() + backoffMs(row.attempts)),
          ...(permanent ? { attempts: MAX_ATTEMPTS } : {}),
          ...(permanent && SENSITIVE_PAYLOAD.has(row.template) ? { payload: {} } : {}),
        })
        .where(eq(mailOutbox.id, row.id));
      if (permanent) summary.failedPermanently += 1;
      else summary.retried += 1;
    }
  }
  return summary;
}

/** İş akışlarının maili kuyruğa yazması (aynı transaction). */
export async function enqueueMail(
  tx: Tx,
  input: {
    template: ReservationTemplate | AdminTemplate | AuthTemplate | GuestInquiryTemplate;
    to: string;
    locale: string | null;
    entityType: string;
    entityId: string;
    payload?: Record<string, unknown>;
  },
) {
  await tx.insert(mailOutbox).values({
    template: input.template,
    toEmail: input.to,
    locale:
      input.locale === "tr" || input.locale === "en" || input.locale === "de" ? input.locale : "tr",
    payload: input.payload ?? { reservationId: input.entityId },
    entityType: input.entityType,
    entityId: input.entityId,
  });
}

/** Yönetici bildirim alıcıları: ortam değişkeni, yoksa site iletişim e-postası. */
export async function adminRecipients(tx: Tx, configured: string[]): Promise<string[]> {
  if (configured.length > 0) return configured;
  const [s] = await tx.select({ email: siteSettings.contactEmail }).from(siteSettings);
  return s?.email ? [s.email] : [];
}
