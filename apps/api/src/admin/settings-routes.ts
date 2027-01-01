import {
  BankAccountSchema,
  BankAccountUpdateSchema,
  LocaleUpdateSchema,
  PaymentMethodSchema,
  PaymentMethodUpdateSchema,
  PaidFeaturesSchema,
  SiteImagesSchema,
  SiteSettingsSchema,
  TrackingSettingsSchema,
  type AssetPurpose,
  WesternUnionAccountSchema,
  WesternUnionAccountUpdateSchema,
} from "@villa/contracts";
import { isValidIban, maskIban, normalizeIban, percentToBasisPoints } from "@villa/domain";
import {
  bankAccounts,
  locales,
  paymentMethods,
  paymentMethodTranslations,
  pages,
  siteSettings,
  siteSettingsTranslations,
  westernUnionAccounts,
} from "@villa/db/schema";
import { asc, eq } from "drizzle-orm";
import type { Context } from "hono";
import { audit } from "../http/audit.ts";
import { bumpCache } from "../http/cache.ts";
import type { AdminServices, AppEnv } from "../http/context.ts";
import { single, withActor, type Tx } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, uuidParam } from "../http/validate.ts";
import { assertAttachable, assetViews, releaseAssets, replacedAssets } from "./assets.ts";
import { assertTranslationLocales, localeSettings } from "./content.ts";
import { flushStorageDeletions } from "./media-routes.ts";
import { paidFeatures } from "./paid-features.ts";
import { access, AdminRouter } from "./router.ts";

/**
 * SİTE AYARLARI, DİLLER, ÖDEME YÖNTEMLERİ VE HESAPLAR.
 * - Ayarlar tek satır; kayıt iyimser eşzamanlılıkla (`expectedUpdatedAt`) — iki admin aynı anda kaydederse
 *   ikincisi 409 alır. Sır (API anahtarı) burada yok; yalnız ortam değişkeninde.
 * - Sistem parametreleri sınırlı (azami gece 1–365, ön ödeme oranı); veritabanı CHECK'leri son güvencedir.
 * - IBAN doğrulanır; listede maskeli, düzenleme için açık değer yalnız `payments.update` iznine.
 */
type Db = AppEnv["Variables"]["services"]["db"];

async function settingsView(db: Db | Tx) {
  const s = single(await db.select().from(siteSettings));
  const translations = await db
    .select()
    .from(siteSettingsTranslations)
    .orderBy(asc(siteSettingsTranslations.locale));
  return {
    ...s,
    prepaymentPercent: s.prepaymentRateBp / 100,
    watermarkOpacity: s.watermarkOpacity === null ? null : Number(s.watermarkOpacity),
    heroOverlayOpacity: s.heroOverlayOpacity === null ? null : Number(s.heroOverlayOpacity),
    translations: translations.map(({ settingsId: _s, createdAt: _c, updatedAt: _u, ...t }) => t),
  };
}

async function methodsView(db: Db | Tx) {
  const rows = await db.select().from(paymentMethods).orderBy(asc(paymentMethods.sortOrder));
  const tr = await db.select().from(paymentMethodTranslations);
  return rows.map((m) => ({
    ...m,
    translations: tr
      .filter((t) => t.paymentMethodId === m.id)
      .map((t) => ({ locale: t.locale, name: t.name })),
  }));
}

function ibanOrThrow(raw: string) {
  if (!isValidIban(raw))
    throw new AppError("VALIDATION_FAILED", "IBAN geçersiz.", [
      { path: "iban", message: "IBAN kontrol basamağı hatalı" },
    ]);
  return normalizeIban(raw);
}

const canEditPayments = (c: Context<AppEnv>) =>
  c.get("auth").authz.permissions.has("payments.update");

const SITE_IMAGE_FIELDS = [
  "siteLogoAssetId",
  "footerLogoAssetId",
  "defaultOgImageAssetId",
  "heroBackgroundAssetId",
  "pageHeroBackgroundAssetId",
  "watermarkLogoAssetId",
  "faviconAssetId",
  "adminLogoAssetId",
  "adminLogoLightAssetId",
  "adminIconAssetId",
] as const;
type SiteImageField = (typeof SITE_IMAGE_FIELDS)[number];
const SITE_IMAGE_PURPOSE: Record<SiteImageField, AssetPurpose> = {
  siteLogoAssetId: "site_logo",
  footerLogoAssetId: "footer_logo",
  defaultOgImageAssetId: "og_image",
  heroBackgroundAssetId: "hero_background",
  pageHeroBackgroundAssetId: "page_hero_background",
  watermarkLogoAssetId: "watermark_logo",
  faviconAssetId: "favicon",
  adminLogoAssetId: "admin_logo",
  adminLogoLightAssetId: "admin_logo",
  adminIconAssetId: "admin_icon",
};

async function siteImagesView(services: Pick<AdminServices, "db" | "storage">) {
  const s = single(await services.db.select().from(siteSettings));
  const views = await assetViews(
    services,
    SITE_IMAGE_FIELDS.map((f) => s[f]),
  );
  return Object.fromEntries(
    SITE_IMAGE_FIELDS.map((f) => [
      f.replace(/AssetId$/, ""),
      s[f] ? (views.get(s[f]) ?? null) : null,
    ]),
  );
}

export function settingsRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/settings");

  r.on("GET", "/", access.permission("settings.view"), async (c) =>
    c.json(await settingsView(c.get("services").db)),
  );

  /** Ücretli özelliklerin kilitleri: yalnız Super Admin görür ve değiştirir (izinle verilemez). */
  r.on("GET", "/paid-features", access.superAdmin, async (c) =>
    c.json(await paidFeatures(c.get("services").db)),
  );
  r.on("PUT", "/paid-features", access.superAdmin, async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const input = await parseBody(c, PaidFeaturesSchema);
    await withActor(db, auth.userId, async (tx) => {
      const before = await paidFeatures(tx);
      await tx.update(siteSettings).set({
        priceImportEnabled: input.priceImport,
        driveImportEnabled: input.driveImport,
        whatsappCalendarEnabled: input.whatsappCalendar,
        priceImportWhatsapp: input.whatsapp,
      });
      await audit(tx, c, {
        action: "settings.paid_features",
        actorId: auth.userId,
        entityType: "site_settings",
        entityId: "1",
        before,
        after: input,
      });
    });
    return c.json(await paidFeatures(db));
  });

  /** Site görselleri (logo, alt bilgi logosu, varsayılan paylaşım görseli, vitrin, filigran) — ADR 0016. */
  r.on("GET", "/images", access.permission("settings.view"), async (c) => {
    const services = c.get("services");
    return c.json(await siteImagesView(services));
  });

  r.on("PUT", "/images", access.permission("settings.update"), async (c) => {
    const services = c.get("services");
    const { db, redis } = services;
    const auth = c.get("auth");
    const input = await parseBody(c, SiteImagesSchema);
    await withActor(db, auth.userId, async (tx) => {
      const before = single(await tx.select().from(siteSettings).for("update"));
      const set: Partial<Record<SiteImageField, string | null>> = {};
      for (const field of SITE_IMAGE_FIELDS) {
        const value = input[field];
        if (value === undefined) continue;
        await assertAttachable(tx, value, [SITE_IMAGE_PURPOSE[field]], field);
        set[field] = value;
      }
      if (Object.keys(set).length === 0) return;
      await tx.update(siteSettings).set(set);
      await releaseAssets(tx, replacedAssets(before, set, [...SITE_IMAGE_FIELDS]));
      await audit(tx, c, {
        action: "settings.images",
        actorId: auth.userId,
        entityType: "site_settings",
        entityId: "1",
        before: Object.fromEntries(SITE_IMAGE_FIELDS.map((f) => [f, before[f]])),
        after: set,
      });
    });
    await flushStorageDeletions(services);
    await bumpCache(redis, "settings", "content");
    return c.json(await siteImagesView(services));
  });

  /** Analiz ve reklam sekmesi: yalnız izleme kodları, GTM ve çerez politikası sayfası. */
  r.on("PUT", "/tracking", access.permission("settings.update"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const input = await parseBody(c, TrackingSettingsSchema);
    if (input.cookiePageId) {
      const [page] = await db
        .select({ id: pages.id })
        .from(pages)
        .where(eq(pages.id, input.cookiePageId));
      if (!page)
        throw new AppError("VALIDATION_FAILED", "Seçilen sayfa bulunamadı.", [
          { path: "cookiePageId", message: "Sayfa bulunamadı" },
        ]);
    }
    const after = await withActor(db, auth.userId, async (tx) => {
      const [current] = await tx.select().from(siteSettings).for("update");
      if (!current) throw new Error("site_settings yok");
      if (current.updatedAt.toISOString() !== new Date(input.expectedUpdatedAt).toISOString())
        throw new AppError(
          "CONFLICT",
          "Ayarlar siz düzenlerken başka biri tarafından değiştirildi. Sayfayı yenileyin.",
        );
      const pick = (s: typeof current) => ({
        tracking: s.tracking,
        gtmContainerId: s.gtmContainerId,
        cookiePageId: s.cookiePageId,
      });
      const [updated] = await tx
        .update(siteSettings)
        .set({
          tracking: input.tracking,
          ...(input.gtmContainerId !== undefined ? { gtmContainerId: input.gtmContainerId } : {}),
          ...(input.cookiePageId !== undefined ? { cookiePageId: input.cookiePageId } : {}),
        })
        .where(eq(siteSettings.id, 1))
        .returning();
      if (!updated) throw new Error("site_settings yok");
      await audit(tx, c, {
        action: "settings.tracking",
        actorId: auth.userId,
        entityType: "site_settings",
        entityId: "1",
        before: pick(current),
        after: pick(updated),
      });
      return settingsView(tx);
    });
    await bumpCache(redis, "settings");
    return c.json(after);
  });

  r.on("PUT", "/", access.permission("settings.update"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const input = await parseBody(c, SiteSettingsSchema);
    const ls = await localeSettings(db);
    const enabled = await db
      .select({ code: locales.code })
      .from(locales)
      .where(eq(locales.isEnabled, true));
    if (!enabled.some((l) => l.code === input.defaultLocale))
      throw new AppError("VALIDATION_FAILED", "Varsayılan dil açık bir dil olmalı.", [
        { path: "defaultLocale", message: "Dil kapalı veya tanımsız" },
      ]);
    assertTranslationLocales(input.translations, ls, { requireDefault: false });
    for (const field of ["privacyPageId", "termsPageId", "cookiePageId"] as const) {
      const id = input[field];
      if (!id) continue;
      const [page] = await db.select({ id: pages.id }).from(pages).where(eq(pages.id, id));
      if (!page)
        throw new AppError("VALIDATION_FAILED", "Seçilen sayfa bulunamadı.", [
          { path: field, message: "Sayfa bulunamadı" },
        ]);
    }
    const after = await withActor(db, auth.userId, async (tx) => {
      const [current] = await tx.select().from(siteSettings).for("update");
      if (!current) throw new Error("site_settings yok");
      if (current.updatedAt.toISOString() !== new Date(input.expectedUpdatedAt).toISOString())
        throw new AppError(
          "CONFLICT",
          "Ayarlar siz düzenlerken başka biri tarafından değiştirildi. Sayfayı yenileyin.",
        );
      const before = await settingsView(tx);
      const {
        translations,
        expectedUpdatedAt: _e,
        prepaymentPercent,
        watermarkOpacity,
        privacyPageId,
        termsPageId,
        cookiePageId,
        gtmContainerId,
        defaultCurrency,
        ...rest
      } = input;
      await tx
        .update(siteSettings)
        .set({
          ...rest,
          prepaymentRateBp: percentToBasisPoints(prepaymentPercent),
          watermarkOpacity: watermarkOpacity === null ? null : watermarkOpacity.toFixed(2),
          ...(privacyPageId !== undefined ? { privacyPageId } : {}),
          ...(termsPageId !== undefined ? { termsPageId } : {}),
          ...(cookiePageId !== undefined ? { cookiePageId } : {}),
          ...(gtmContainerId !== undefined ? { gtmContainerId } : {}),
          ...(defaultCurrency !== undefined ? { defaultCurrency } : {}),
        })
        .where(eq(siteSettings.id, 1));
      await tx.delete(siteSettingsTranslations);
      if (translations.length)
        await tx
          .insert(siteSettingsTranslations)
          .values(translations.map((t) => ({ settingsId: 1, ...t })));
      const view = await settingsView(tx);
      await audit(tx, c, {
        action: "settings.update",
        actorId: auth.userId,
        entityType: "site_settings",
        entityId: "1",
        before,
        after: view,
      });
      return view;
    });
    await bumpCache(redis, "settings", "villas", "content");
    return c.json(after);
  });

  r.on(
    "GET",
    "/locales",
    access.anyOf("settings.view", "content.view", "villas.view", "payments.view"),
    async (c) => {
      const { db } = c.get("services");
      const rows = await db.select().from(locales).orderBy(asc(locales.sortOrder));
      const ls = await localeSettings(db);
      return c.json({ defaultLocale: ls.defaultLocale, items: rows });
    },
  );

  r.on("PATCH", "/locales/:code", access.permission("settings.update"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const code = c.req.param("code") ?? "";
    const input = await parseBody(c, LocaleUpdateSchema);
    await withActor(db, auth.userId, async (tx) => {
      const [row] = await tx.select().from(locales).where(eq(locales.code, code));
      if (!row) throw new AppError("NOT_FOUND", "Dil bulunamadı.");
      await tx.update(locales).set({ isEnabled: input.isEnabled }).where(eq(locales.code, code));
      await audit(tx, c, {
        action: "settings.locale",
        actorId: auth.userId,
        entityType: "locales",
        entityId: code,
        before: { isEnabled: row.isEnabled },
        after: input,
      });
    });
    await bumpCache(redis, "settings", "villas", "regions", "catalog");
    return c.json({ code, ...input });
  });

  return r;
}

export function paymentRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/payments");

  r.on("GET", "/methods", access.anyOf("payments.view", "reservations.view"), async (c) =>
    c.json({ items: await methodsView(c.get("services").db) }),
  );

  r.on("POST", "/methods", access.permission("payments.create"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const input = await parseBody(c, PaymentMethodSchema);
    assertTranslationLocales(input.translations, await localeSettings(db), {
      requireDefault: true,
    });
    const id = await withActor(db, auth.userId, async (tx) => {
      const m = single(
        await tx
          .insert(paymentMethods)
          .values({
            type: input.type,
            isActive: input.isActive,
            sortOrder: input.sortOrder,
            paypalEmail: input.type === "paypal" ? (input.paypalEmail ?? null) : null,
          })
          .returning(),
      );
      await tx
        .insert(paymentMethodTranslations)
        .values(input.translations.map((t) => ({ paymentMethodId: m.id, ...t })));
      await audit(tx, c, {
        action: "payment_method.create",
        actorId: auth.userId,
        entityType: "payment_methods",
        entityId: m.id,
        after: input,
      });
      return m.id;
    });
    return c.json(
      (await methodsView(db)).find((m) => m.id === id),
      201,
    );
  });

  r.on("PATCH", "/methods/:id", access.permission("payments.update"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const input = await parseBody(c, PaymentMethodUpdateSchema);
    if (input.translations)
      assertTranslationLocales(input.translations, await localeSettings(db), {
        requireDefault: true,
      });
    await withActor(db, auth.userId, async (tx) => {
      const before = (await methodsView(tx)).find((m) => m.id === id);
      if (!before) throw new AppError("NOT_FOUND", "Ödeme yöntemi bulunamadı.");
      const { translations, ...rest } = input;
      if (Object.keys(rest).length)
        await tx.update(paymentMethods).set(rest).where(eq(paymentMethods.id, id));
      if (translations) {
        await tx
          .delete(paymentMethodTranslations)
          .where(eq(paymentMethodTranslations.paymentMethodId, id));
        await tx
          .insert(paymentMethodTranslations)
          .values(translations.map((t) => ({ paymentMethodId: id, ...t })));
      }
      await audit(tx, c, {
        action: "payment_method.update",
        actorId: auth.userId,
        entityType: "payment_methods",
        entityId: id,
        before,
        after: input,
      });
    });
    return c.json((await methodsView(db)).find((m) => m.id === id));
  });

  /** Rezervasyonda kullanılmış yöntem silinemez (pasife alınır) — yabancı anahtar korur. */
  r.on("DELETE", "/methods/:id", access.permission("payments.delete"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    await withActor(db, auth.userId, async (tx) => {
      const gone = await tx
        .delete(paymentMethods)
        .where(eq(paymentMethods.id, id))
        .returning({ id: paymentMethods.id });
      if (!gone.length) throw new AppError("NOT_FOUND", "Ödeme yöntemi bulunamadı.");
      await audit(tx, c, {
        action: "payment_method.delete",
        actorId: auth.userId,
        entityType: "payment_methods",
        entityId: id,
      });
    });
    return c.body(null, 204);
  });

  /* ─── Banka hesapları ─── */

  r.on("GET", "/bank-accounts", access.permission("payments.view"), async (c) => {
    const rows = await c
      .get("services")
      .db.select()
      .from(bankAccounts)
      .orderBy(asc(bankAccounts.sortOrder));
    const full = canEditPayments(c);
    return c.json({ items: rows.map((b) => ({ ...b, iban: full ? b.iban : maskIban(b.iban) })) });
  });

  r.on("POST", "/bank-accounts", access.permission("payments.create"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const input = await parseBody(c, BankAccountSchema);
    const iban = ibanOrThrow(input.iban);
    const row = await withActor(db, auth.userId, async (tx) => {
      const created = single(
        await tx
          .insert(bankAccounts)
          .values({ ...input, iban })
          .returning(),
      );
      await audit(tx, c, {
        action: "bank_account.create",
        actorId: auth.userId,
        entityType: "bank_accounts",
        entityId: created.id,
        after: { bankName: input.bankName, iban: maskIban(iban) },
      });
      return created;
    });
    return c.json(row, 201);
  });

  r.on("PATCH", "/bank-accounts/:id", access.permission("payments.update"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const input = await parseBody(c, BankAccountUpdateSchema);
    const values = { ...input, ...(input.iban ? { iban: ibanOrThrow(input.iban) } : {}) };
    const row = await withActor(db, auth.userId, async (tx) => {
      const [updated] = await tx
        .update(bankAccounts)
        .set(values)
        .where(eq(bankAccounts.id, id))
        .returning();
      if (!updated) throw new AppError("NOT_FOUND", "Banka hesabı bulunamadı.");
      await audit(tx, c, {
        action: "bank_account.update",
        actorId: auth.userId,
        entityType: "bank_accounts",
        entityId: id,
        after: { ...input, ...(values.iban ? { iban: maskIban(values.iban) } : {}) },
      });
      return updated;
    });
    return c.json(row);
  });

  r.on("DELETE", "/bank-accounts/:id", access.permission("payments.delete"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    await withActor(db, auth.userId, async (tx) => {
      const gone = await tx
        .delete(bankAccounts)
        .where(eq(bankAccounts.id, id))
        .returning({ id: bankAccounts.id });
      if (!gone.length) throw new AppError("NOT_FOUND", "Banka hesabı bulunamadı.");
      await audit(tx, c, {
        action: "bank_account.delete",
        actorId: auth.userId,
        entityType: "bank_accounts",
        entityId: id,
      });
    });
    return c.body(null, 204);
  });

  /* ─── Western Union ─── */

  r.on("GET", "/western-union", access.permission("payments.view"), async (c) =>
    c.json({ items: await c.get("services").db.select().from(westernUnionAccounts) }),
  );

  r.on("POST", "/western-union", access.permission("payments.create"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const input = await parseBody(c, WesternUnionAccountSchema);
    const row = await withActor(db, auth.userId, async (tx) => {
      const created = single(await tx.insert(westernUnionAccounts).values(input).returning());
      await audit(tx, c, {
        action: "western_union.create",
        actorId: auth.userId,
        entityType: "western_union_accounts",
        entityId: created.id,
      });
      return created;
    });
    return c.json(row, 201);
  });

  r.on("PATCH", "/western-union/:id", access.permission("payments.update"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const input = await parseBody(c, WesternUnionAccountUpdateSchema);
    const row = await withActor(db, auth.userId, async (tx) => {
      const [updated] = await tx
        .update(westernUnionAccounts)
        .set(input)
        .where(eq(westernUnionAccounts.id, id))
        .returning();
      if (!updated) throw new AppError("NOT_FOUND", "Hesap bulunamadı.");
      await audit(tx, c, {
        action: "western_union.update",
        actorId: auth.userId,
        entityType: "western_union_accounts",
        entityId: id,
        after: input,
      });
      return updated;
    });
    return c.json(row);
  });

  r.on("DELETE", "/western-union/:id", access.permission("payments.delete"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    await withActor(db, auth.userId, async (tx) => {
      const gone = await tx
        .delete(westernUnionAccounts)
        .where(eq(westernUnionAccounts.id, id))
        .returning({ id: westernUnionAccounts.id });
      if (!gone.length) throw new AppError("NOT_FOUND", "Hesap bulunamadı.");
      await audit(tx, c, {
        action: "western_union.delete",
        actorId: auth.userId,
        entityType: "western_union_accounts",
        entityId: id,
      });
    });
    return c.body(null, 204);
  });

  return r;
}
