import { ReviewListQuerySchema, ReviewSaveSchema } from "@villa/contracts";
import { villaReviews, villas } from "@villa/db/schema";
import { and, count, desc, eq, ne, sql } from "drizzle-orm";
import type { Context } from "hono";
import { z } from "zod";
import { audit } from "../http/audit.ts";
import { bumpCache } from "../http/cache.ts";
import type { AppEnv } from "../http/context.ts";
import { outer, single, withActor, type Tx } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, parseQuery, uuidParam } from "../http/validate.ts";
import { cardPhoto } from "./cover-photo.ts";
import { access, AdminRouter } from "./router.ts";

/**
 * MİSAFİR YORUMLARI (moderasyon).
 * - Görme `reviews.view`; ekleme, düzenleme, onaylama/yayından kaldırma ve öne çıkarma `reviews.approve`;
 *   silme `reviews.delete`.
 * - Sitede yalnız onaylı yorumlar görünür (ortalama puan ve sayı da yalnız onaylılardan). Öne çıkan yorum villa
 *   başına birdir: biri öne çıkınca aynı villanın diğerleri geri alınır; onayı kaldırılan yorum öne çıkamaz.
 * - Her değişiklik villa sayfası ve kart önbelleğini yeniler.
 */
const ReviewIdBody = z.object({ featured: z.boolean() });

const villaTitle = sql<
  string | null
>`(SELECT t.title FROM villa_translations t WHERE t.villa_id = ${outer(villaReviews.villaId)} ORDER BY (t.locale = (SELECT s.default_locale FROM site_settings s LIMIT 1)) DESC, t.locale LIMIT 1)`;

async function loadReview(tx: Tx, id: string) {
  const [row] = await tx.select().from(villaReviews).where(eq(villaReviews.id, id)).for("update");
  if (!row) throw new AppError("NOT_FOUND", "Yorum bulunamadı.");
  return row;
}

/** Öne çıkan: aynı villanın diğer öne çıkanlarını geri alır. */
async function clearOtherFeatured(tx: Tx, villaId: string, keepId: string) {
  await tx
    .update(villaReviews)
    .set({ isFeatured: false, updatedAt: sql`now()` })
    .where(
      and(
        eq(villaReviews.villaId, villaId),
        eq(villaReviews.isFeatured, true),
        ne(villaReviews.id, keepId),
      ),
    );
}

function summary(r: typeof villaReviews.$inferSelect) {
  return {
    villaId: r.villaId,
    guestName: r.guestName,
    rating: r.rating,
    isApproved: r.isApproved,
    isFeatured: r.isFeatured,
  };
}

export function reviewsRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/reviews");

  r.on("GET", "/", access.permission("reviews.view"), async (c) => {
    const { db, storage } = c.get("services");
    const q = parseQuery(c, ReviewListQuerySchema);
    const where = and(
      q.status === "pending"
        ? eq(villaReviews.isApproved, false)
        : q.status === "approved"
          ? eq(villaReviews.isApproved, true)
          : undefined,
      q.villaId ? eq(villaReviews.villaId, q.villaId) : undefined,
      q.rating ? eq(villaReviews.rating, q.rating) : undefined,
    );
    const rows = await db
      .select({
        id: villaReviews.id,
        villaId: villaReviews.villaId,
        villaTitle,
        cover: sql<
          { width: number; key: string }[] | null
        >`(SELECT i.variants FROM villa_images i WHERE i.villa_id = ${outer(villaReviews.villaId)} AND i.is_cover AND i.status = 'ready' LIMIT 1)`,
        guestName: villaReviews.guestName,
        rating: villaReviews.rating,
        comment: villaReviews.comment,
        stayDate: villaReviews.stayDate,
        isApproved: villaReviews.isApproved,
        isFeatured: villaReviews.isFeatured,
        approvedAt: villaReviews.approvedAt,
        createdAt: villaReviews.createdAt,
        updatedAt: villaReviews.updatedAt,
      })
      .from(villaReviews)
      .where(where)
      .orderBy(desc(villaReviews.createdAt), desc(villaReviews.id))
      .limit(q.limit)
      .offset(q.offset);
    const items = rows.map(({ cover, ...x }) => ({
      ...x,
      villaPhoto: cardPhoto(storage, cover, true)?.url ?? null,
    }));
    const [total] = await db.select({ n: count() }).from(villaReviews).where(where);
    const scope = q.villaId ? eq(villaReviews.villaId, q.villaId) : undefined;
    const [counts] = await db
      .select({
        pending: sql<number>`count(*) FILTER (WHERE NOT ${villaReviews.isApproved})::int`,
        approved: sql<number>`count(*) FILTER (WHERE ${villaReviews.isApproved})::int`,
        average: sql<
          number | null
        >`round(avg(${villaReviews.rating}) FILTER (WHERE ${villaReviews.isApproved}), 1)::float`,
        /** Yayındaki yorumlar: 1, 2, 3, 4, 5 yıldız sayıları. */
        stars: sql<number[]>`ARRAY[${sql.join(
          [1, 2, 3, 4, 5].map(
            (n) =>
              sql`count(*) FILTER (WHERE ${villaReviews.isApproved} AND ${villaReviews.rating} = ${sql.raw(String(n))})::int`,
          ),
          sql`, `,
        )}]`,
      })
      .from(villaReviews)
      .where(scope);
    return c.json({
      items,
      total: total?.n ?? 0,
      counts: {
        pending: counts?.pending ?? 0,
        approved: counts?.approved ?? 0,
        average: counts?.average ?? null,
        stars: counts?.stars ?? [0, 0, 0, 0, 0],
      },
    });
  });

  const save = async (c: Context<AppEnv>, id: string | null) => {
    const { db, redis, now } = c.get("services");
    const auth = c.get("auth");
    const input = await parseBody(c, ReviewSaveSchema);
    const saved = await withActor(db, auth.userId, async (tx) => {
      const [villa] = await tx
        .select({ id: villas.id })
        .from(villas)
        .where(eq(villas.id, input.villaId));
      if (!villa)
        throw new AppError("VALIDATION_FAILED", "Villa bulunamadı.", [
          { path: "villaId", message: "Villa bulunamadı" },
        ]);
      const before = id ? await loadReview(tx, id) : null;
      const isFeatured = input.isApproved && input.isFeatured;
      const values = {
        villaId: input.villaId,
        guestName: input.guestName,
        rating: input.rating,
        comment: input.comment,
        stayDate: input.stayDate,
        isApproved: input.isApproved,
        isFeatured,
        approvedAt: input.isApproved ? (before?.approvedAt ?? now()) : null,
      };
      const row = before
        ? single(
            await tx
              .update(villaReviews)
              .set({ ...values, updatedAt: sql`now()` })
              .where(eq(villaReviews.id, before.id))
              .returning(),
          )
        : single(await tx.insert(villaReviews).values(values).returning());
      if (isFeatured) await clearOtherFeatured(tx, row.villaId, row.id);
      await audit(tx, c, {
        action: before ? "review.update" : "review.create",
        actorId: auth.userId,
        entityType: "villa_reviews",
        entityId: row.id,
        entityTitle: row.guestName,
        ...(before ? { before: summary(before) } : {}),
        after: summary(row),
      });
      return row;
    });
    await bumpCache(redis, "villas");
    return c.json(saved, id ? 200 : 201);
  };

  r.on("POST", "/", access.permission("reviews.approve"), (c) => save(c, null));
  r.on("PUT", "/:id", access.permission("reviews.approve"), (c) => save(c, uuidParam(c, "id")));

  const setApproved = (approved: boolean) => async (c: Context<AppEnv>) => {
    const { db, redis, now } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const row = await withActor(db, auth.userId, async (tx) => {
      const before = await loadReview(tx, id);
      const after = single(
        await tx
          .update(villaReviews)
          .set({
            isApproved: approved,
            approvedAt: approved ? (before.approvedAt ?? now()) : null,
            // Yayından kalkan yorum öne çıkamaz.
            ...(approved ? {} : { isFeatured: false }),
            updatedAt: sql`now()`,
          })
          .where(eq(villaReviews.id, id))
          .returning(),
      );
      await audit(tx, c, {
        action: approved ? "review.approve" : "review.unapprove",
        actorId: auth.userId,
        entityType: "villa_reviews",
        entityId: id,
        entityTitle: before.guestName,
        before: summary(before),
        after: summary(after),
      });
      return after;
    });
    await bumpCache(redis, "villas");
    return c.json(row);
  };
  r.on("POST", "/:id/approve", access.permission("reviews.approve"), setApproved(true));
  r.on("POST", "/:id/unapprove", access.permission("reviews.approve"), setApproved(false));

  r.on("POST", "/:id/feature", access.permission("reviews.approve"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const { featured } = await parseBody(c, ReviewIdBody);
    const row = await withActor(db, auth.userId, async (tx) => {
      const before = await loadReview(tx, id);
      if (featured && !before.isApproved)
        throw new AppError(
          "VALIDATION_FAILED",
          "Önce yorumu onaylayın; onaysız yorum öne çıkamaz.",
        );
      const after = single(
        await tx
          .update(villaReviews)
          .set({ isFeatured: featured, updatedAt: sql`now()` })
          .where(eq(villaReviews.id, id))
          .returning(),
      );
      if (featured) await clearOtherFeatured(tx, before.villaId, id);
      await audit(tx, c, {
        action: featured ? "review.feature" : "review.unfeature",
        actorId: auth.userId,
        entityType: "villa_reviews",
        entityId: id,
        entityTitle: before.guestName,
      });
      return after;
    });
    await bumpCache(redis, "villas");
    return c.json(row);
  });

  r.on("DELETE", "/:id", access.permission("reviews.delete"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    await withActor(db, auth.userId, async (tx) => {
      const before = await loadReview(tx, id);
      await tx.delete(villaReviews).where(eq(villaReviews.id, id));
      await audit(tx, c, {
        action: "review.delete",
        actorId: auth.userId,
        entityType: "villa_reviews",
        entityId: id,
        entityTitle: before.guestName,
        before: { ...summary(before), comment: before.comment },
      });
    });
    await bumpCache(redis, "villas");
    return c.body(null, 204);
  });

  return r;
}
