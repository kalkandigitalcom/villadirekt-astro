import { FAQ_MAX, FaqOrderSchema, FaqPublishSchema, FaqSaveSchema } from "@villa/contracts";
import { faqTranslations, faqs } from "@villa/db/schema";
import { and, asc, count, eq, inArray, sql } from "drizzle-orm";
import type { Context } from "hono";
import { audit } from "../http/audit.ts";
import { bumpCache } from "../http/cache.ts";
import type { AdminServices, AppEnv } from "../http/context.ts";
import { single, withActor } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, uuidParam } from "../http/validate.ts";
import { assertTranslationLocales, localeSettings } from "./content.ts";
import { access, AdminRouter } from "./router.ts";

/**
 * SIK SORULAN SORULAR (site geneli; sitede ana sayfada gösterilir, FAQPage yapısal verisiyle).
 * - İzinler içerikle aynı: görme `content.view`, ekleme `content.create`, düzenleme ve sıralama `content.update`,
 *   silme `content.delete`. Yayına alma/kaldırma (ve yayındakini silme) ayrıca `content.publish` ister.
 * - Soru/cevap düz metindir (HTML yok); her açık dil için ayrı, varsayılan dil zorunlu.
 * - Sıra listedeki düzendir: yeni soru sona eklenir; `PUT /order` tüm sırayı birlikte yazar.
 * - Güncelleme iyimser kilitli: `expectedUpdatedAt` uyuşmazsa 409.
 */
type Services = Pick<AdminServices, "db">;

async function faqDetail(services: Services, id: string) {
  const [row] = await services.db.select().from(faqs).where(eq(faqs.id, id));
  if (!row) throw new AppError("NOT_FOUND", "Soru bulunamadı.");
  const translations = await services.db
    .select({
      locale: faqTranslations.locale,
      question: faqTranslations.question,
      answer: faqTranslations.answer,
    })
    .from(faqTranslations)
    .where(eq(faqTranslations.faqId, id))
    .orderBy(asc(faqTranslations.locale));
  return { ...row, translations };
}

function requirePublish(c: Context<AppEnv>) {
  if (!c.get("auth").authz.permissions.has("content.publish"))
    throw new AppError("FORBIDDEN", "Yayına alma veya yayından kaldırma yetkiniz yok.", [
      { path: "isActive", message: "Yayın yetkisi gerekli" },
    ]);
}

export function faqRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/faqs");

  r.on("GET", "/", access.permission("content.view"), async (c) => {
    const { db } = c.get("services");
    const { defaultLocale } = await localeSettings(db);
    // Panel Türkçedir: soru varsa Türkçesiyle, yoksa sitenin ana diliyle gösterilir.
    const items = await db
      .select({
        id: faqs.id,
        isActive: faqs.isActive,
        sortOrder: faqs.sortOrder,
        updatedAt: faqs.updatedAt,
        question: sql<string | null>`(SELECT coalesce(
          (SELECT t.question FROM faq_translations t WHERE t.faq_id = ${faqs.id} AND t.locale = 'tr'),
          (SELECT t.question FROM faq_translations t WHERE t.faq_id = ${faqs.id} AND t.locale = ${defaultLocale}),
          (SELECT t.question FROM faq_translations t WHERE t.faq_id = ${faqs.id} ORDER BY t.locale LIMIT 1)))`,
        answer: sql<string | null>`(SELECT coalesce(
          (SELECT t.answer FROM faq_translations t WHERE t.faq_id = ${faqs.id} AND t.locale = 'tr'),
          (SELECT t.answer FROM faq_translations t WHERE t.faq_id = ${faqs.id} AND t.locale = ${defaultLocale}),
          (SELECT t.answer FROM faq_translations t WHERE t.faq_id = ${faqs.id} ORDER BY t.locale LIMIT 1)))`,
        locales: sql<
          string[]
        >`(SELECT coalesce(array_agg(t.locale ORDER BY t.locale), '{}') FROM faq_translations t WHERE t.faq_id = ${faqs.id})`,
      })
      .from(faqs)
      .orderBy(asc(faqs.sortOrder), asc(faqs.createdAt), asc(faqs.id));
    return c.json({ items, max: FAQ_MAX });
  });

  r.on("GET", "/:id", access.permission("content.view"), async (c) =>
    c.json(await faqDetail(c.get("services"), uuidParam(c, "id"))),
  );

  const save = async (c: Context<AppEnv>, id: string | null) => {
    const services = c.get("services");
    const { db, redis } = services;
    const auth = c.get("auth");
    const input = await parseBody(c, FaqSaveSchema);
    assertTranslationLocales(input.translations, await localeSettings(db), {
      requireDefault: true,
    });
    const savedId = await withActor(db, auth.userId, async (tx) => {
      let before: typeof faqs.$inferSelect | undefined;
      if (id) {
        [before] = await tx.select().from(faqs).where(eq(faqs.id, id)).for("update");
        if (!before) throw new AppError("NOT_FOUND", "Soru bulunamadı.");
        if (
          input.expectedUpdatedAt !== undefined &&
          before.updatedAt.toISOString() !== new Date(input.expectedUpdatedAt).toISOString()
        )
          throw new AppError(
            "CONFLICT",
            "Bu soru siz düzenlerken başka biri tarafından değiştirildi. Güncel hâli yükleyip tekrar deneyin.",
          );
      } else {
        const [n] = await tx.select({ n: count() }).from(faqs);
        if ((n?.n ?? 0) >= FAQ_MAX)
          throw new AppError("VALIDATION_FAILED", `En çok ${FAQ_MAX} soru eklenebilir.`);
      }
      if ((before?.isActive ?? false) !== input.isActive) requirePublish(c);
      const faqId = before
        ? (await tx
            .update(faqs)
            .set({ isActive: input.isActive, updatedAt: sql`now()` })
            .where(eq(faqs.id, before.id)),
          before.id)
        : single(
            await tx
              .insert(faqs)
              .values({
                isActive: input.isActive,
                sortOrder: sql`(SELECT coalesce(max(sort_order), -1) + 1 FROM faqs)`,
              })
              .returning({ id: faqs.id }),
          ).id;
      for (const t of input.translations) {
        const v = { question: t.question, answer: t.answer };
        await tx
          .insert(faqTranslations)
          .values({ faqId, locale: t.locale, ...v })
          .onConflictDoUpdate({ target: [faqTranslations.faqId, faqTranslations.locale], set: v });
      }
      // Formda olmayan açık diller kaldırılır; kapalı dillerin çevirileri korunur (dil açılınca geri gelir).
      const { enabled } = await localeSettings(tx);
      const kept = input.translations.map((t) => t.locale);
      const removed = enabled.filter((l) => !kept.includes(l));
      if (before && removed.length)
        await tx
          .delete(faqTranslations)
          .where(and(eq(faqTranslations.faqId, faqId), inArray(faqTranslations.locale, removed)));
      await audit(tx, c, {
        action: !before
          ? "faq.create"
          : before.isActive !== input.isActive
            ? input.isActive
              ? "faq.publish"
              : "faq.unpublish"
            : "faq.update",
        actorId: auth.userId,
        entityType: "faqs",
        entityId: faqId,
        entityTitle: input.translations[0]?.question,
        ...(before ? { before: { isActive: before.isActive } } : {}),
        after: { isActive: input.isActive, locales: kept },
      });
      return faqId;
    });
    await bumpCache(redis, "content");
    return c.json(await faqDetail(services, savedId), id ? 200 : 201);
  };

  r.on("POST", "/", access.permission("content.create"), (c) => save(c, null));

  /** Sıra: listedeki tüm sorular yeni düzende (eksik veya fazla kimlik reddedilir). */
  r.on("PUT", "/order", access.permission("content.update"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const { ids } = await parseBody(c, FaqOrderSchema);
    await withActor(db, auth.userId, async (tx) => {
      const all = await tx.select({ id: faqs.id }).from(faqs).for("update");
      const known = new Set(all.map((f) => f.id));
      if (
        new Set(ids).size !== ids.length ||
        ids.length !== known.size ||
        ids.some((x) => !known.has(x))
      )
        throw new AppError(
          "CONFLICT",
          "Soru listesi siz düzenlerken değişti. Sayfayı yenileyip tekrar sıralayın.",
        );
      for (const [i, faqId] of ids.entries())
        await tx.update(faqs).set({ sortOrder: i }).where(eq(faqs.id, faqId));
      await audit(tx, c, {
        action: "faq.reorder",
        actorId: auth.userId,
        entityType: "faqs",
        after: { ids },
      });
    });
    await bumpCache(redis, "content");
    return c.json({ ok: true });
  });

  /** Listeden tek dokunuşla yayına alma / yayından kaldırma. */
  r.on("POST", "/:id/publish", access.permission("content.publish"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const { isActive } = await parseBody(c, FaqPublishSchema);
    await withActor(db, auth.userId, async (tx) => {
      const [before] = await tx.select().from(faqs).where(eq(faqs.id, id)).for("update");
      if (!before) throw new AppError("NOT_FOUND", "Soru bulunamadı.");
      if (before.isActive === isActive) return;
      await tx
        .update(faqs)
        .set({ isActive, updatedAt: sql`now()` })
        .where(eq(faqs.id, id));
      await audit(tx, c, {
        action: isActive ? "faq.publish" : "faq.unpublish",
        actorId: auth.userId,
        entityType: "faqs",
        entityId: id,
        before: { isActive: before.isActive },
        after: { isActive },
      });
    });
    await bumpCache(redis, "content");
    return c.json({ ok: true });
  });

  r.on("PUT", "/:id", access.permission("content.update"), (c) => save(c, uuidParam(c, "id")));

  r.on("DELETE", "/:id", access.permission("content.delete"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    await withActor(db, auth.userId, async (tx) => {
      const [before] = await tx.select().from(faqs).where(eq(faqs.id, id)).for("update");
      if (!before) throw new AppError("NOT_FOUND", "Soru bulunamadı.");
      if (before.isActive) requirePublish(c);
      const [t] = await tx
        .select({ question: faqTranslations.question })
        .from(faqTranslations)
        .where(eq(faqTranslations.faqId, id))
        .orderBy(asc(faqTranslations.locale))
        .limit(1);
      await tx.delete(faqs).where(eq(faqs.id, id));
      await audit(tx, c, {
        action: "faq.delete",
        actorId: auth.userId,
        entityType: "faqs",
        entityId: id,
        entityTitle: t?.question,
        before: { isActive: before.isActive },
      });
    });
    await bumpCache(redis, "content");
    return c.body(null, 204);
  });

  return r;
}
