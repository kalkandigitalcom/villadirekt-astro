import { maskName } from "@villa/domain";
import {
  contactMessages,
  externalCalendarSources,
  offerRequests,
  reservations,
  userNotificationState,
  villaReviews,
  villas,
  villaTranslations,
  whatsappRequests,
} from "@villa/db/schema";
import { and, count, desc, eq, gte, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { parseBody } from "../http/validate.ts";
import { paidFeatures } from "./paid-features.ts";
import { access, AdminRouter } from "./router.ts";
import { parseRange } from "./villas-routes.ts";

/**
 * PANEL BİLDİRİMLERİ (zil ve menü sayıları). Ayrı bildirim kaydı tutulmaz: liste mevcut kayıtlardan çıkar, her bölüm
 * yalnız ilgili izinle gelir, `guests.view_pii` yoksa ad maskelidir.
 * - `items`: son 30 günün olayları, en yeni başta. `at` olayın anı: kayıt tarihi; bekleyen talepte 24 saatin dolduğu,
 *   iCal'da 6 saattir güncellenemediği an.
 * - `unseen`: kullanıcının zili son açtığı andan (yoksa son 7 günden) sonraki olay sayısı.
 * - `counts`: işlem bekleyen kayıtlar (menüdeki sayılar); zil açılınca değil, iş görülünce düşer. İzni yoksa null.
 */
const DAY = 86_400_000;
const WINDOW_DAYS = 30;
const LIMIT = 30;
const WAITING_MS = DAY;
const ICAL_STALE_MS = 6 * 3_600_000;

export interface NotificationItem {
  id: string;
  kind: "reservation" | "waiting" | "offer" | "message" | "review" | "ical";
  at: string;
  /** Misafir (ya da takvim) adı. */
  name: string | null;
  villa: string | null;
  checkIn: string | null;
  checkOut: string | null;
  /** Ayrıntı sayfasındaki kayıt. */
  refId: string;
}

const SeenSchema = z.object({ until: z.iso.datetime({ offset: true }) });

export function notificationsRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/notifications");

  r.on("GET", "/", access.session, async (c) => {
    const { db, now } = c.get("services");
    const { authz, userId } = c.get("auth");
    const has = (p: Parameters<typeof authz.permissions.has>[0]) => authz.permissions.has(p);
    const pii = has("guests.view_pii");
    const at = now();
    const since = new Date(at.getTime() - WINDOW_DAYS * DAY);
    const person = (name: string) => (pii ? name : maskName(name));
    const n = (rows: { n: number }[]) => rows[0]?.n ?? 0;
    // Panelde görünen villa adı: Türkçe başlık, yoksa herhangi bir dildeki.
    const villaTitle = sql<string | null>`(
      SELECT t.title FROM ${villaTranslations} t WHERE t.villa_id = ${villas.id}
      ORDER BY t.locale = 'tr' DESC LIMIT 1)`;
    const blank = { villa: null, checkIn: null, checkOut: null };
    const items: NotificationItem[] = [];
    const counts: Record<
      "reservations" | "offers" | "messages" | "reviews" | "ical" | "whatsapp",
      number | null
    > = {
      reservations: null,
      offers: null,
      messages: null,
      reviews: null,
      ical: null,
      whatsapp: null,
    };

    if (has("reservations.view")) {
      const rows = await db
        .select({
          id: reservations.id,
          name: reservations.guestName,
          stay: reservations.stay,
          status: reservations.status,
          createdAt: reservations.createdAt,
          villa: villaTitle,
        })
        .from(reservations)
        .innerJoin(villas, eq(villas.id, reservations.villaId))
        .where(and(eq(reservations.source, "public"), gte(reservations.createdAt, since)))
        .orderBy(desc(reservations.createdAt))
        .limit(LIMIT);
      for (const x of rows) {
        const stay = parseRange(x.stay);
        const base = {
          name: person(x.name),
          villa: x.villa,
          checkIn: stay.start,
          checkOut: stay.end,
          refId: x.id,
        };
        items.push({
          ...base,
          id: `reservation:${x.id}`,
          kind: "reservation",
          at: x.createdAt.toISOString(),
        });
        const due = new Date(x.createdAt.getTime() + WAITING_MS);
        if (x.status === "pending" && due <= at)
          items.push({
            ...base,
            id: `waiting:${x.id}`,
            kind: "waiting",
            at: due.toISOString(),
          });
      }
      counts.reservations = n(
        await db
          .select({ n: count() })
          .from(reservations)
          .where(eq(reservations.status, "pending")),
      );
    }

    if (has("inquiries.view")) {
      const offers = await db
        .select({
          id: offerRequests.id,
          name: offerRequests.fullName,
          checkIn: offerRequests.startDate,
          checkOut: offerRequests.endDate,
          createdAt: offerRequests.createdAt,
        })
        .from(offerRequests)
        .where(gte(offerRequests.createdAt, since))
        .orderBy(desc(offerRequests.createdAt))
        .limit(LIMIT);
      for (const x of offers)
        items.push({
          id: `offer:${x.id}`,
          kind: "offer",
          at: x.createdAt.toISOString(),
          name: person(x.name),
          villa: null,
          checkIn: x.checkIn,
          checkOut: x.checkOut,
          refId: x.id,
        });
      const messages = await db
        .select({
          id: contactMessages.id,
          name: contactMessages.fullName,
          createdAt: contactMessages.createdAt,
        })
        .from(contactMessages)
        .where(and(gte(contactMessages.createdAt, since), isNull(contactMessages.archivedAt)))
        .orderBy(desc(contactMessages.createdAt))
        .limit(LIMIT);
      for (const x of messages)
        items.push({
          ...blank,
          id: `message:${x.id}`,
          kind: "message",
          at: x.createdAt.toISOString(),
          name: person(x.name),
          refId: x.id,
        });
      counts.offers = n(
        await db
          .select({ n: count() })
          .from(offerRequests)
          .where(eq(offerRequests.status, "pending")),
      );
      counts.messages = n(
        await db
          .select({ n: count() })
          .from(contactMessages)
          .where(and(eq(contactMessages.isRead, false), isNull(contactMessages.archivedAt))),
      );
    }

    if (
      has("availability.view") &&
      (authz.isSuperAdmin || (await paidFeatures(db)).whatsappCalendar)
    )
      counts.whatsapp = n(
        await db
          .select({ n: count() })
          .from(whatsappRequests)
          .where(eq(whatsappRequests.status, "pending")),
      );

    if (has("reviews.view")) {
      const rows = await db
        .select({
          id: villaReviews.id,
          name: villaReviews.guestName,
          createdAt: villaReviews.createdAt,
          villa: villaTitle,
        })
        .from(villaReviews)
        .innerJoin(villas, eq(villas.id, villaReviews.villaId))
        .where(and(eq(villaReviews.isApproved, false), gte(villaReviews.createdAt, since)))
        .orderBy(desc(villaReviews.createdAt))
        .limit(LIMIT);
      for (const x of rows)
        items.push({
          ...blank,
          id: `review:${x.id}`,
          kind: "review",
          at: x.createdAt.toISOString(),
          name: person(x.name),
          villa: x.villa,
          refId: x.id,
        });
      counts.reviews = n(
        await db
          .select({ n: count() })
          .from(villaReviews)
          .where(eq(villaReviews.isApproved, false)),
      );
    }

    if (has("availability.view")) {
      // Tek seferlik aksama bildirilmez: hata sürüyor ve 6 saattir başarılı eşitleme yok.
      const lastOk = sql<Date>`coalesce(${externalCalendarSources.lastSuccessAt}, ${externalCalendarSources.createdAt})`;
      const rows = await db
        .select({
          id: externalCalendarSources.id,
          name: externalCalendarSources.name,
          lastSuccessAt: externalCalendarSources.lastSuccessAt,
          createdAt: externalCalendarSources.createdAt,
          villa: villaTitle,
        })
        .from(externalCalendarSources)
        .innerJoin(villas, eq(villas.id, externalCalendarSources.villaId))
        .where(
          and(
            eq(externalCalendarSources.isActive, true),
            isNotNull(externalCalendarSources.lastError),
            isNull(villas.deletedAt),
            lt(lastOk, new Date(at.getTime() - ICAL_STALE_MS).toISOString()),
          ),
        )
        .orderBy(desc(lastOk));
      for (const x of rows)
        items.push({
          ...blank,
          id: `ical:${x.id}`,
          kind: "ical",
          at: new Date((x.lastSuccessAt ?? x.createdAt).getTime() + ICAL_STALE_MS).toISOString(),
          name: x.name,
          villa: x.villa,
          refId: x.id,
        });
      counts.ical = rows.length;
    }

    const [state] = await db
      .select({ seenAt: userNotificationState.seenAt })
      .from(userNotificationState)
      .where(eq(userNotificationState.userId, userId));
    const seenAt = (state?.seenAt ?? new Date(at.getTime() - 7 * DAY)).toISOString();
    items.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
    return c.json({
      /** Listenin alındığı an; "görüldü" bu ana kadar yazılır (arada gelen kayıt kaçmaz). */
      asOf: at.toISOString(),
      seenAt,
      unseen: items.filter((x) => x.at > seenAt).length,
      counts,
      items: items.slice(0, LIMIT),
    });
  });

  /** Zil açıldı: bu ana kadarki bildirimler bu kullanıcı için görüldü (geri alınmaz, ileri tarihe yazılmaz). */
  r.on("POST", "/seen", access.session, async (c) => {
    const { db, now } = c.get("services");
    const { until } = await parseBody(c, SeenSchema);
    const seenAt = new Date(Math.min(Date.parse(until), now().getTime()));
    await db
      .insert(userNotificationState)
      .values({ userId: c.get("auth").userId, seenAt })
      .onConflictDoUpdate({
        target: userNotificationState.userId,
        set: { seenAt: sql`greatest(${userNotificationState.seenAt}, excluded.seen_at)` },
      });
    return c.body(null, 204);
  });

  return r;
}
