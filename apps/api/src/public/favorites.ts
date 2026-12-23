import { sharedFavoriteLists, villas } from "@villa/db/schema";
import { and, eq, gt, inArray } from "drizzle-orm";
import type { Context, Hono } from "hono";
import { z } from "zod";
import { consume, type Limit } from "../auth/rate-limit.ts";
import type { AppEnv } from "../http/context.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, parseQuery } from "../http/validate.ts";
import { randomToken, sha256Hex } from "../security/crypto.ts";
import { assertLocale, LOCALE, param, villaCards, villaVisible } from "./content.ts";

/**
 * FAVORİLER (misafir). Favori listesi tarayıcıda tutulur (hesap gerekmez); site bu uçlarla kartları çizer ve
 * listeyi paylaşır.
 *
 * - `GET /favorites/:locale/villas?ids=…` → verilen sırayla kartlar; yayında olmayan villalar düşer.
 * - `POST /favorite-lists` → listenin o anki kopyası (en çok 50 villa), 30 gün geçerli paylaşım bağlantısı.
 *   Token yalnız bir kez döner; veritabanında SHA-256 hash'i saklanır. Yalnız yayındaki villalar kabul edilir.
 * - `GET /favorite-lists/:locale/:token` → paylaşılan liste (o anda yayında olan villalar, paylaşım sırasıyla).
 */
export const FAVORITES_MAX = 100;
export const FAVORITE_LIST_MAX = 50;
export const FAVORITE_LIST_DAYS = 30;

const LIMITS = {
  readPerIp: (ip: string): Limit => ({ key: `pub:fav:${ip}`, max: 60, windowSeconds: 60 }),
  sharePerIp: (ip: string): Limit => ({ key: `pub:favshare:${ip}`, max: 20, windowSeconds: 3600 }),
};

const TOKEN = z
  .string()
  .min(20)
  .max(200)
  .regex(/^[A-Za-z0-9_-]+$/);

const IdsQuery = z.object({
  ids: z
    .string()
    .max(FAVORITES_MAX * 37)
    .transform((s) => s.split(",").filter(Boolean))
    .pipe(z.array(z.uuid()).max(FAVORITES_MAX)),
});

const ShareBody = z.object({
  villaIds: z.array(z.uuid()).min(1).max(FAVORITE_LIST_MAX),
});

/** Tekrarları atar, ilk görülen sırayı korur. */
const unique = (ids: string[]) => [...new Set(ids)];

function inOrder<T extends { id: string }>(items: T[], ids: string[]): T[] {
  const at = new Map(ids.map((id, i) => [id, i]));
  return [...items].sort((a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0));
}

export function registerPublicFavorites(app: Hono<AppEnv>) {
  const ipOf = (c: Context<AppEnv>) => c.get("ip") ?? "unknown";

  app.get("/favorites/:locale/villas", async (c) => {
    const services = c.get("services");
    await consume(services.redis, LIMITS.readPerIp(ipOf(c)));
    const locale = param(LOCALE, c.req.param("locale"));
    await assertLocale(services.db, locale);
    const ids = unique(parseQuery(c, IdsQuery).ids);
    const cards = ids.length
      ? await villaCards(services, locale, inArray(villas.id, ids), { limit: FAVORITES_MAX })
      : [];
    c.header("Cache-Control", "private, no-store");
    return c.json({ villas: inOrder(cards, ids) });
  });

  app.post("/favorite-lists", async (c) => {
    const services = c.get("services");
    await consume(services.redis, LIMITS.sharePerIp(ipOf(c)));
    const ids = unique((await parseBody(c, ShareBody)).villaIds);
    const visible = await services.db
      .select({ id: villas.id })
      .from(villas)
      .where(and(inArray(villas.id, ids), villaVisible));
    const keep = new Set(visible.map((v) => v.id));
    const villaIds = ids.filter((id) => keep.has(id));
    if (villaIds.length === 0)
      throw new AppError("VALIDATION_FAILED", "Listede paylaşılabilecek villa yok.");
    const token = randomToken();
    const expiresAt = new Date(services.now().getTime() + FAVORITE_LIST_DAYS * 86_400_000);
    await services.db
      .insert(sharedFavoriteLists)
      .values({ token: sha256Hex(token), villaIds, expiresAt });
    c.header("Cache-Control", "no-store");
    return c.json({ token, expiresAt, count: villaIds.length }, 201);
  });

  app.get("/favorite-lists/:locale/:token", async (c) => {
    const services = c.get("services");
    await consume(services.redis, LIMITS.readPerIp(ipOf(c)));
    const locale = param(LOCALE, c.req.param("locale"));
    const token = param(TOKEN, c.req.param("token"));
    await assertLocale(services.db, locale);
    const [list] = await services.db
      .select()
      .from(sharedFavoriteLists)
      .where(
        and(
          eq(sharedFavoriteLists.token, sha256Hex(token)),
          gt(sharedFavoriteLists.expiresAt, services.now()),
        ),
      );
    if (!list) throw new AppError("NOT_FOUND", "Bulunamadı.");
    const cards = await villaCards(services, locale, inArray(villas.id, list.villaIds), {
      limit: FAVORITE_LIST_MAX,
    });
    c.header("Cache-Control", "private, no-store");
    return c.json({
      createdAt: list.createdAt,
      expiresAt: list.expiresAt,
      total: list.villaIds.length,
      villas: inOrder(cards, list.villaIds),
    });
  });
}
