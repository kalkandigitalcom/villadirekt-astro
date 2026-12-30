import { DistanceSuggestSchema } from "@villa/contracts";
import { distancePlaces, distancePlaceTranslations } from "@villa/db/schema";
import { asc, sql } from "drizzle-orm";
import { consume } from "../auth/rate-limit.ts";
import { suggestDistances } from "../distances/suggest.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, uuidParam } from "../http/validate.ts";
import { access, AdminRouter } from "./router.ts";
import { villaOr404 } from "./villas-routes.ts";

/** MESAFE HESABI. Yalnız öneri döner; kayıt formun her zamanki "Kaydet"iyle olur. */
export function distanceRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/villas");

  r.on("POST", "/:id/suggest-distances", access.permission("villas.update"), async (c) => {
    const { db, redis, http } = c.get("services");
    const villaId = uuidParam(c, "id");
    const input = await parseBody(c, DistanceSuggestSchema);
    await villaOr404(db, villaId);
    // Ücretsiz ortak harita servisleri: bütün panel için sınırlı kullanım.
    await consume(redis, { key: "distances:second", max: 1, windowSeconds: 2 });
    await consume(redis, { key: "distances:day", max: 300, windowSeconds: 86_400 });
    const places = await db
      .select({
        id: distancePlaces.id,
        // Yerin ne olduğu Türkçe adından anlaşılır.
        title: sql<
          string | null
        >`(SELECT t.title FROM ${distancePlaceTranslations} t WHERE t.place_id = "distance_places"."id" ORDER BY (t.locale = 'tr') DESC, t.locale LIMIT 1)`,
      })
      .from(distancePlaces)
      .orderBy(asc(distancePlaces.sortOrder), asc(distancePlaces.id));
    try {
      return c.json(
        await suggestDistances(
          http,
          { lat: input.latitude, lng: input.longitude },
          places.map((p) => ({ id: p.id, title: p.title ?? "" })),
        ),
      );
    } catch {
      throw new AppError(
        "CONFLICT",
        "Harita servisi şu an yanıt vermiyor. Biraz sonra yeniden deneyin ya da mesafeleri elle yazın.",
      );
    }
  });

  return r;
}
