import { VillaTextSchema, type VillaTextResult } from "@villa/contracts";
import {
  distancePlaceTranslations,
  featureTranslations,
  houseRuleTranslations,
  priceInclusionTranslations,
  regions,
  regionTranslations,
  villaTranslations,
  villaTypeTranslations,
} from "@villa/db/schema";
import { eq, inArray } from "drizzle-orm";
import type { AppEnv } from "../http/context.ts";
import { parseBody, uuidParam } from "../http/validate.ts";
import type { Names } from "../villa-text/facts.ts";
import { writeVillaTexts } from "../villa-text/write.ts";
import { access, AdminRouter } from "./router.ts";
import { villaOr404 } from "./villas-routes.ts";

type Db = AppEnv["Variables"]["services"]["db"];

/** Kökten yaprağa bölge adları (Türkçe). */
async function regionNames(db: Db, id: string | null): Promise<string[]> {
  if (!id) return [];
  const [region] = await db.select({ path: regions.path }).from(regions).where(eq(regions.id, id));
  if (!region?.path.length) return [];
  const rows = await db
    .select()
    .from(regionTranslations)
    .where(inArray(regionTranslations.regionId, region.path));
  return region.path.flatMap((p) => {
    const mine = rows.filter((r) => r.regionId === p);
    return (mine.find((r) => r.locale === "tr") ?? mine[0])?.name ?? [];
  });
}

/** Seçilen kimliklerin adları, seçim sırasıyla. Silinmiş kayıt atlanır. */
function namesOf(ids: string[], rows: { id: string; locale: string; name: string }[]): Names[] {
  return ids.flatMap((id) => {
    const mine = rows.filter((r) => r.id === id);
    return mine.length ? [Object.fromEntries(mine.map((r) => [r.locale, r.name]))] : [];
  });
}

/**
 * AÇIKLAMA YAZMA. Formdaki bilgilerden yazı üretir; hiçbir şey kaydetmez. Yazı kullanıcının
 * önizlemesinden geçip formun kutularına konur, kayıt her zamanki "Kaydet" ile olur.
 */
export function villaTextRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/villas");

  r.on("POST", "/:id/write-text", access.permission("villas.update"), async (c) => {
    const { db } = c.get("services");
    const villaId = uuidParam(c, "id");
    const input = await parseBody(c, VillaTextSchema);
    await villaOr404(db, villaId);
    const none = ["00000000-0000-0000-0000-000000000000"];
    const some = (ids: string[]) => (ids.length ? ids : none);
    const placeIds = input.distances.map((d) => d.placeId);
    const [region, types, feats, rules, inclusions, places, old] = await Promise.all([
      regionNames(db, input.regionId),
      db
        .select({
          id: villaTypeTranslations.typeId,
          locale: villaTypeTranslations.locale,
          name: villaTypeTranslations.name,
        })
        .from(villaTypeTranslations)
        .where(inArray(villaTypeTranslations.typeId, some(input.typeIds))),
      db
        .select({
          id: featureTranslations.featureId,
          locale: featureTranslations.locale,
          name: featureTranslations.name,
        })
        .from(featureTranslations)
        .where(inArray(featureTranslations.featureId, some(input.featureIds))),
      db
        .select({
          id: houseRuleTranslations.ruleId,
          locale: houseRuleTranslations.locale,
          name: houseRuleTranslations.title,
        })
        .from(houseRuleTranslations)
        .where(inArray(houseRuleTranslations.ruleId, some(input.ruleIds))),
      db
        .select({
          id: priceInclusionTranslations.inclusionId,
          locale: priceInclusionTranslations.locale,
          name: priceInclusionTranslations.title,
        })
        .from(priceInclusionTranslations)
        .where(inArray(priceInclusionTranslations.inclusionId, some(input.inclusionIds))),
      db
        .select({
          id: distancePlaceTranslations.placeId,
          locale: distancePlaceTranslations.locale,
          name: distancePlaceTranslations.title,
        })
        .from(distancePlaceTranslations)
        .where(inArray(distancePlaceTranslations.placeId, some(placeIds))),
      db
        .select({ description: villaTranslations.description })
        .from(villaTranslations)
        .where(eq(villaTranslations.villaId, villaId)),
    ]);
    const result: VillaTextResult = writeVillaTexts(
      {
        villaId,
        title: input.title,
        guests: input.maxGuests,
        bedrooms: input.bedrooms,
        bathrooms: input.bathrooms,
        region,
        types: namesOf(input.typeIds, types),
        features: namesOf(input.featureIds, feats),
        rules: namesOf(input.ruleIds, rules),
        inclusions: namesOf(input.inclusionIds, inclusions),
        bedroomLayout: input.bedroomLayout,
        bathroomLayout: input.bathroomLayout,
        pools: input.pools,
        distances: input.distances.flatMap((d) => {
          const [place] = namesOf([d.placeId], places);
          return place ? [{ place, value: d.value, unit: d.unit }] : [];
        }),
        checkInTime: input.checkInTime,
        checkOutTime: input.checkOutTime,
      },
      {
        locales: input.locales,
        length: input.length,
        variant: input.variant,
        oldTexts: old.flatMap((o) => o.description ?? []),
      },
    );
    return c.json(result);
  });

  return r;
}
