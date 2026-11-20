import { isValidSlug, slugify } from "@villa/domain";
import { locales, siteSettings, urlRedirects } from "@villa/db/schema";
import { and, eq, sql } from "drizzle-orm";
import type { Database } from "@villa/db";
import type { Tx } from "../http/db.ts";
import { AppError } from "../http/errors.ts";

/**
 * ÇOK DİLLİ İÇERİK VE SLUG'LAR — tüm modüller için ortak kurallar.
 * - Çeviri yalnız sitede tanımlı ve açık bir dilde olabilir; varsayılan dil zorunludur.
 * - Slug dil içinde benzersizdir. Verilmezse addan üretilir (çakışırsa -2, -3 … eklenir);
 *   verilirse aynen kullanılır, çakışırsa alan bazlı hata döner.
 * - Slug değişince eski adres kalıcı yönlendirme olarak saklanır (SEO kaybı olmaz). Bir kayıt
 *   eski slug'ına geri dönerse o yönlendirme kaldırılır; başka bir kayıt o adresi alırsa
 *   yönlendirme yeni sahibine bırakılır (canlı sayfa yönlendirmeden önceliklidir).
 */
export type SlugEntity = "villa" | "villa_type" | "region" | "page" | "blog_post" | "blog_category";

const SLUG_TABLES: Record<SlugEntity, { table: string; idColumn: string }> = {
  villa: { table: "villa_translations", idColumn: "villa_id" },
  villa_type: { table: "villa_type_translations", idColumn: "type_id" },
  region: { table: "region_translations", idColumn: "region_id" },
  page: { table: "page_translations", idColumn: "page_id" },
  blog_post: { table: "blog_post_translations", idColumn: "post_id" },
  blog_category: { table: "blog_category_translations", idColumn: "category_id" },
};

export interface LocaleSettings {
  enabled: string[];
  defaultLocale: string;
}

export async function localeSettings(db: Database | Tx): Promise<LocaleSettings> {
  const enabled = await db
    .select({ code: locales.code })
    .from(locales)
    .where(eq(locales.isEnabled, true))
    .orderBy(locales.sortOrder);
  const [settings] = await db
    .select({ defaultLocale: siteSettings.defaultLocale })
    .from(siteSettings);
  return { enabled: enabled.map((l) => l.code), defaultLocale: settings?.defaultLocale ?? "tr" };
}

/** Diller açık mı, tekrar var mı, (gerekiyorsa) varsayılan dil var mı. */
export function assertTranslationLocales(
  translations: readonly { locale: string }[],
  settings: LocaleSettings,
  options: { requireDefault: boolean },
) {
  const issues: { path: string; message: string }[] = [];
  const seen = new Set<string>();
  translations.forEach((t, i) => {
    if (!settings.enabled.includes(t.locale))
      issues.push({
        path: `translations.${i}.locale`,
        message: `Dil kapalı veya tanımsız: ${t.locale}`,
      });
    if (seen.has(t.locale))
      issues.push({ path: `translations.${i}.locale`, message: `Dil tekrarlanmış: ${t.locale}` });
    seen.add(t.locale);
  });
  if (options.requireDefault && !seen.has(settings.defaultLocale))
    issues.push({
      path: "translations",
      message: `Varsayılan dil (${settings.defaultLocale}) zorunlu.`,
    });
  if (issues.length > 0) throw new AppError("VALIDATION_FAILED", "Çeviriler geçersiz.", issues);
}

async function slugOwner(
  tx: Tx,
  entity: SlugEntity,
  locale: string,
  slug: string,
): Promise<string | null> {
  const { table, idColumn } = SLUG_TABLES[entity];
  const rows = (await tx.execute(
    sql`SELECT ${sql.identifier(idColumn)}::text AS id FROM ${sql.identifier(table)} WHERE locale = ${locale} AND slug = ${slug}`,
  )) as unknown as { id: string }[];
  return rows[0]?.id ?? null;
}

/** Kaydedilecek slug'ı belirler. `path` hata mesajındaki alan yoludur. */
export async function resolveSlug(
  tx: Tx,
  input: {
    entity: SlugEntity;
    entityId: string;
    locale: string;
    requested: string | undefined;
    source: string;
    path: string;
  },
): Promise<string> {
  if (input.requested !== undefined) {
    if (!isValidSlug(input.requested))
      throw new AppError("VALIDATION_FAILED", "Geçersiz slug.", [
        { path: input.path, message: "Geçersiz slug" },
      ]);
    const owner = await slugOwner(tx, input.entity, input.locale, input.requested);
    if (owner && owner !== input.entityId)
      throw new AppError("CONFLICT", "Bu adres başka bir kayıtta kullanılıyor.", [
        {
          path: input.path,
          message: `"${input.requested}" bu dilde başka bir kayıtta kullanılıyor.`,
        },
      ]);
    return input.requested;
  }
  const base = (slugify(input.source) ?? input.entity.replace("_", "-")).slice(0, 150);
  for (let n = 1; n < 1000; n++) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    const owner = await slugOwner(tx, input.entity, input.locale, candidate);
    if (!owner || owner === input.entityId) return candidate;
  }
  throw new AppError("CONFLICT", "Benzersiz adres üretilemedi; slug'ı elle girin.");
}

/** Slug kaydedildikten sonra yönlendirmeleri günceller. */
export async function syncRedirects(
  tx: Tx,
  input: {
    entity: SlugEntity;
    entityId: string;
    locale: string;
    oldSlug: string | null;
    newSlug: string;
  },
) {
  // Canlı sayfa yönlendirmeden önceliklidir: yeni slug'a ait eski yönlendirme (kimin olursa) kalkar.
  await tx
    .delete(urlRedirects)
    .where(
      and(
        eq(urlRedirects.entityKind, input.entity),
        eq(urlRedirects.locale, input.locale),
        eq(urlRedirects.oldSlug, input.newSlug),
      ),
    );
  if (input.oldSlug && input.oldSlug !== input.newSlug)
    await tx
      .insert(urlRedirects)
      .values({
        entityKind: input.entity,
        entityId: input.entityId,
        locale: input.locale,
        oldSlug: input.oldSlug,
        statusCode: 301,
      })
      .onConflictDoUpdate({
        target: [urlRedirects.entityKind, urlRedirects.locale, urlRedirects.oldSlug],
        set: { entityId: input.entityId },
      });
}
