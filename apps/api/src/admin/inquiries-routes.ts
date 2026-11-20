import { InquiryListQuerySchema, MessageUpdateSchema, OfferStatusSchema } from "@villa/contracts";
import { maskEmail, maskName, maskPhone } from "@villa/domain";
import { contactMessages, offerRequests } from "@villa/db/schema";
import { and, count, desc, eq, isNotNull, isNull, type SQL } from "drizzle-orm";
import type { Context } from "hono";
import { audit } from "../http/audit.ts";
import type { AppEnv } from "../http/context.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, parseQuery, uuidParam } from "../http/validate.ts";
import { access, AdminRouter } from "./router.ts";

/**
 * TEKLİF TALEPLERİ VE İLETİŞİM MESAJLARI (yönetim). Kişisel veri `guests.view_pii` yoksa maskeli.
 * Durum değişikliği ve silme denetlenir.
 */
const pii = (c: Context<AppEnv>) => c.get("auth").authz.permissions.has("guests.view_pii");

export function inquiriesRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/inquiries");

  r.on("GET", "/offers", access.permission("inquiries.view"), async (c) => {
    const { db } = c.get("services");
    const q = parseQuery(c, InquiryListQuerySchema);
    const where = q.status ? eq(offerRequests.status, q.status) : undefined;
    const rows = await db
      .select()
      .from(offerRequests)
      .where(where)
      .orderBy(desc(offerRequests.createdAt))
      .limit(q.limit)
      .offset(q.offset);
    const [total] = await db.select({ n: count() }).from(offerRequests).where(where);
    const show = pii(c);
    return c.json({
      items: rows.map((o) =>
        show
          ? o
          : {
              ...o,
              fullName: maskName(o.fullName),
              phone: maskPhone(o.phone),
              email: maskEmail(o.email),
            },
      ),
      total: total?.n ?? 0,
    });
  });

  r.on("GET", "/offers/:id", access.permission("inquiries.view"), async (c) => {
    const { db } = c.get("services");
    const [o] = await db
      .select()
      .from(offerRequests)
      .where(eq(offerRequests.id, uuidParam(c, "id")));
    if (!o) throw new AppError("NOT_FOUND", "Teklif talebi bulunamadı.");
    return c.json(
      pii(c)
        ? o
        : {
            ...o,
            fullName: maskName(o.fullName),
            phone: maskPhone(o.phone),
            email: maskEmail(o.email),
          },
    );
  });

  r.on("PATCH", "/offers/:id", access.permission("inquiries.update"), async (c) => {
    const { db } = c.get("services");
    const id = uuidParam(c, "id");
    const input = await parseBody(c, OfferStatusSchema);
    const [before] = await db.select().from(offerRequests).where(eq(offerRequests.id, id));
    if (!before) throw new AppError("NOT_FOUND", "Teklif talebi bulunamadı.");
    const [row] = await db
      .update(offerRequests)
      .set({ status: input.status })
      .where(eq(offerRequests.id, id))
      .returning();
    await audit(db, c, {
      action: "inquiry.offer.status",
      actorId: c.get("auth").userId,
      entityType: "offer_requests",
      entityId: id,
      before: { status: before.status },
      after: { status: input.status },
    });
    return c.json(row);
  });

  r.on("DELETE", "/offers/:id", access.permission("inquiries.delete"), async (c) => {
    const { db } = c.get("services");
    const id = uuidParam(c, "id");
    const deleted = await db
      .delete(offerRequests)
      .where(eq(offerRequests.id, id))
      .returning({ id: offerRequests.id });
    if (deleted.length === 0) throw new AppError("NOT_FOUND", "Teklif talebi bulunamadı.");
    await audit(db, c, {
      action: "inquiry.offer.delete",
      actorId: c.get("auth").userId,
      entityType: "offer_requests",
      entityId: id,
    });
    return c.body(null, 204);
  });

  r.on("GET", "/messages", access.permission("inquiries.view"), async (c) => {
    const { db } = c.get("services");
    const q = parseQuery(c, InquiryListQuerySchema);
    const filters: (SQL | undefined)[] = [
      q.archived === "true"
        ? isNotNull(contactMessages.archivedAt)
        : isNull(contactMessages.archivedAt),
      q.unread ? eq(contactMessages.isRead, q.unread === "false") : undefined,
    ];
    const where = and(...filters);
    const rows = await db
      .select()
      .from(contactMessages)
      .where(where)
      .orderBy(desc(contactMessages.createdAt))
      .limit(q.limit)
      .offset(q.offset);
    const [total] = await db.select({ n: count() }).from(contactMessages).where(where);
    const show = pii(c);
    return c.json({
      items: rows.map((m) =>
        show
          ? m
          : {
              ...m,
              fullName: maskName(m.fullName),
              phone: maskPhone(m.phone),
              email: maskEmail(m.email),
            },
      ),
      total: total?.n ?? 0,
    });
  });

  r.on("GET", "/messages/:id", access.permission("inquiries.view"), async (c) => {
    const { db } = c.get("services");
    const [m] = await db
      .select()
      .from(contactMessages)
      .where(eq(contactMessages.id, uuidParam(c, "id")));
    if (!m) throw new AppError("NOT_FOUND", "Mesaj bulunamadı.");
    return c.json(
      pii(c)
        ? m
        : {
            ...m,
            fullName: maskName(m.fullName),
            phone: maskPhone(m.phone),
            email: maskEmail(m.email),
          },
    );
  });

  r.on("PATCH", "/messages/:id", access.permission("inquiries.update"), async (c) => {
    const { db, now } = c.get("services");
    const id = uuidParam(c, "id");
    const input = await parseBody(c, MessageUpdateSchema);
    const [row] = await db
      .update(contactMessages)
      .set({
        ...(input.isRead !== undefined ? { isRead: input.isRead } : {}),
        ...(input.archived !== undefined ? { archivedAt: input.archived ? now() : null } : {}),
      })
      .where(eq(contactMessages.id, id))
      .returning();
    if (!row) throw new AppError("NOT_FOUND", "Mesaj bulunamadı.");
    await audit(db, c, {
      action: "inquiry.message.update",
      actorId: c.get("auth").userId,
      entityType: "contact_messages",
      entityId: id,
      after: input,
    });
    return c.json(row);
  });

  r.on("DELETE", "/messages/:id", access.permission("inquiries.delete"), async (c) => {
    const { db } = c.get("services");
    const id = uuidParam(c, "id");
    const deleted = await db
      .delete(contactMessages)
      .where(eq(contactMessages.id, id))
      .returning({ id: contactMessages.id });
    if (deleted.length === 0) throw new AppError("NOT_FOUND", "Mesaj bulunamadı.");
    await audit(db, c, {
      action: "inquiry.message.delete",
      actorId: c.get("auth").userId,
      entityType: "contact_messages",
      entityId: id,
    });
    return c.body(null, 204);
  });

  return r;
}
