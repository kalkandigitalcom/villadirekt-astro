/**
 * Drizzle şeması — tabloların TEK kaynağı (VRT-01).
 *
 * Yeni ürün için bağımsız olarak tasarlanmıştır (ADR 0008); eski sistemle uyum
 * zorunluluğu yoktur. Tasarım ve gerekçeler: docs/veritabani-tasarimi.md
 * Drizzle'ın ifade edemediği nesneler (EXCLUDE, trigger, extension) özel SQL
 * migration'larındadır: packages/db/migrations.
 */
export * from "./_shared.ts";
export * from "./system.ts";
export * from "./media.ts";
export * from "./settings.ts";
export * from "./identity.ts";
export * from "./catalog.ts";
export * from "./villas.ts";
export * from "./pricing.ts";
export * from "./availability.ts";
export * from "./reservations.ts";
export * from "./content.ts";
export * from "./compliance.ts";
export * from "./whatsapp.ts";
