import { siteSettings } from "@villa/db/schema";
import type { AuthContext, AppEnv } from "../http/context.ts";
import { single, type Tx } from "../http/db.ts";
import { AppError } from "../http/errors.ts";

/**
 * ÜCRETLİ ÖZELLİK: mesajdan / fotoğraftan fiyat girişi.
 * Anahtar yalnız Super Admin'de (`PUT /settings/price-import`). Kapalıyken Super Admin dışındaki herkes
 * reddedilir; kilit burada, sunucuda uygulanır, paneldeki kilit yalnız görünümdür.
 */
type Db = AppEnv["Variables"]["services"]["db"];

export async function priceImportSettings(db: Db | Tx) {
  return single(
    await db
      .select({
        enabled: siteSettings.priceImportEnabled,
        whatsapp: siteSettings.priceImportWhatsapp,
      })
      .from(siteSettings),
  );
}

export async function assertPriceImport(db: Db, authz: AuthContext["authz"]) {
  if (authz.isSuperAdmin || (await priceImportSettings(db)).enabled) return;
  throw new AppError("FORBIDDEN", "Mesajdan ve fotoğraftan fiyat girişi bu panelde açık değil.");
}
