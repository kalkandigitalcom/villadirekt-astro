import type { Me, PaidFeatures } from "@villa/contracts";
import { siteSettings } from "@villa/db/schema";
import type { AdminServices, AuthContext, AppEnv } from "../http/context.ts";
import { single, type Tx } from "../http/db.ts";
import { AppError } from "../http/errors.ts";

/**
 * ÜCRETLİ ÖZELLİKLER. Kilitler yalnız Super Admin'de (`PUT /settings/paid-features`). Kapalı özellikte Super
 * Admin dışındaki herkes reddedilir; kilit burada, sunucuda uygulanır, paneldeki kilit yalnız görünümdür.
 */
type Db = AppEnv["Variables"]["services"]["db"];
type Feature = "priceImport" | "driveImport" | "whatsappCalendar";

const CLOSED: Record<Feature, string> = {
  priceImport: "Mesajdan ve fotoğraftan fiyat girişi bu panelde açık değil.",
  driveImport: "Drive linkinden fotoğraf aktarma bu panelde açık değil.",
  whatsappCalendar: "WhatsApp gruplarından takvim kapatma bu panelde açık değil.",
};

export async function paidFeatures(db: Db | Tx): Promise<PaidFeatures> {
  return single(
    await db
      .select({
        priceImport: siteSettings.priceImportEnabled,
        driveImport: siteSettings.driveImportEnabled,
        whatsappCalendar: siteSettings.whatsappCalendarEnabled,
        whatsapp: siteSettings.priceImportWhatsapp,
      })
      .from(siteSettings),
  );
}

export async function assertPaidFeature(db: Db, authz: AuthContext["authz"], feature: Feature) {
  if (authz.isSuperAdmin || (await paidFeatures(db))[feature]) return;
  throw new AppError("FORBIDDEN", CLOSED[feature]);
}

/** `/me` için: bu kullanıcı neyi kullanabilir. */
export async function paidFeaturesFor(
  services: Pick<AdminServices, "db" | "integrations">,
  authz: AuthContext["authz"],
): Promise<Pick<Me, "priceImport" | "driveImport" | "whatsappCalendar">> {
  const { whatsapp, ...on } = await paidFeatures(services.db);
  const of = (enabled: boolean) => ({
    enabled,
    allowed: authz.isSuperAdmin || enabled,
    whatsapp,
  });
  return {
    priceImport: of(on.priceImport),
    whatsappCalendar: of(on.whatsappCalendar),
    driveImport: { ...of(on.driveImport), ready: Boolean(services.integrations.driveKey) },
  };
}
