/**
 * villadirekt.com GÖRSEL TAŞIMA — veri taşımasından (packages/db/scripts/import-villadirekt.ts) SONRA çalışır.
 *
 *   LEGACY_DATABASE_URL=… IMAGES_DIR=… tsx --env-file=<api env> scripts/import-villadirekt-images.ts            # deneme
 *   LEGACY_DATABASE_URL=… IMAGES_DIR=… tsx --env-file=<api env> scripts/import-villadirekt-images.ts --apply    # kalıcı
 *
 * Kaynak iki yoldan biri:
 *   IMAGES_DIR=<klasör>   — indirilmiş dosyalar (aşağıdaki düzen)
 *   IMAGES_CDN_BASE=https://cdn.villadirekt.com IMAGES_ASSETS_BASE=https://assets.villadirekt.com — sunucuda doğrudan
 *     eski depodan okunur (yalnız https; 25 MB üstü reddedilir).
 *
 * IMAGES_DIR düzeni (eski depodaki yolların aynısı):
 *   cdn/<villa_images.image_url>        ör. cdn/villas/villa-xanthen__1c7f4346/villa-xanthen-0001-d9df.webp
 *   assets/<site görseli yolu>          ör. assets/logo/logo.webp, assets/category-covers/luks-villalar.webp
 *
 * Her görsel YENİ SİSTEMİN KENDİ HATTINDAN geçer (admin yüklemesiyle aynı): doğrulama, EXIF temizliği, WebP boyutları,
 * villa görsellerinde site filigranı. Villa görselleri eski kimlikleriyle, aynı sıra ve kapakla kaydedilir.
 * Eski veritabanı salt-okunur açılır. Hedefte villa görseli varsa durur (iki kez yüklenmez).
 * Deneme modu dosyaları işler ve doğrular ama veritabanına ve depoya YAZMAZ.
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  ASSET_RULES,
  imageFileBase,
  storageKeys,
  type AssetPurposeKey as AssetPurpose,
} from "@villa/domain";
import { mediaAssets, regions, siteSettings, villaImages, villaTypes } from "@villa/db/schema";
import { eq, sql } from "drizzle-orm";
import postgres from "postgres";
import { loadWatermark } from "../src/admin/media-routes.ts";
import { createServices } from "../src/bootstrap.ts";
import { loadEnv } from "../src/env.ts";
import { processImage } from "../src/media/process-image.ts";

const APPLY = process.argv.includes("--apply");
const out = (line = "") => process.stdout.write(`${line}\n`);
const LEGACY_URL = process.env["LEGACY_DATABASE_URL"];
const DIR = process.env["IMAGES_DIR"];
const BASES = {
  cdn: process.env["IMAGES_CDN_BASE"]?.replace(/\/+$/, ""),
  assets: process.env["IMAGES_ASSETS_BASE"]?.replace(/\/+$/, ""),
};
if (!LEGACY_URL || (!DIR && !(BASES.cdn && BASES.assets))) {
  process.stderr.write(
    "LEGACY_DATABASE_URL ve IMAGES_DIR (ya da IMAGES_CDN_BASE + IMAGES_ASSETS_BASE) gerekli.\n",
  );
  process.exit(2);
}
for (const b of Object.values(BASES))
  if (b && !b.startsWith("https://")) {
    process.stderr.write("Görsel adresleri https olmalı.\n");
    process.exit(2);
  }

type Row = Record<string, unknown>;
type Variant = { width: number; height: number; key: string; bytes: number };

const legacy = postgres(LEGACY_URL, {
  max: 1,
  onnotice: () => {},
  connection: {
    application_name: "villadirekt-images (read-only)",
    default_transaction_read_only: "on",
  } as never,
});
const env = loadEnv(process.env);
const { services, close } = await createServices(env, "villadirekt-images");
const { db, storage } = services;

const problems: string[] = [];
const done: Record<string, number> = {};
const bump = (k: string) => (done[k] = (done[k] ?? 0) + 1);

async function readLocal(sub: "cdn" | "assets", path: string): Promise<Buffer | null> {
  const clean = path.replace(/^\/+/, "").split("?")[0] ?? "";
  if (!clean || clean.includes("..")) return null;
  if (!DIR) {
    try {
      const res = await fetch(
        `${BASES[sub]}/${clean.split("/").map(encodeURIComponent).join("/")}`,
        {
          signal: AbortSignal.timeout(60_000),
        },
      );
      if (!res.ok) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      return buf.length > 0 && buf.length <= 25 * 1024 * 1024 ? buf : null;
    } catch {
      return null;
    }
  }
  try {
    return await readFile(join(DIR, sub, clean));
  } catch {
    return null;
  }
}

/** Site görseli → media_assets (ready). Deneme modunda yalnız işlenir. */
async function importAsset(
  purpose: AssetPurpose,
  file: string,
  name: string,
): Promise<string | null> {
  const buf = await readLocal("assets", file);
  if (!buf) {
    problems.push(`Site görseli bulunamadı: assets/${file} (${name})`);
    return null;
  }
  let processed;
  try {
    processed = await processImage(buf, null, ASSET_RULES[purpose]);
  } catch (e) {
    problems.push(`Site görseli işlenemedi: ${file} — ${(e as Error).message}`);
    return null;
  }
  bump(`Site görseli (${purpose})`);
  if (!APPLY) return null;
  const id = crypto.randomUUID();
  const fileBase = name.slice(0, 80) || purpose.replace(/_/g, "-");
  const originalKey = storageKeys.assetOriginal(id, fileBase);
  await storage.put("private", originalKey, buf, "image/webp");
  const variants: Variant[] = [];
  for (const v of processed.variants) {
    const key = storageKeys.assetVariant(id, fileBase, v.width);
    await storage.put("public", key, v.body, "image/webp");
    variants.push({ width: v.width, height: v.height, key, bytes: v.body.length });
  }
  await db.insert(mediaAssets).values({
    id,
    purpose,
    status: "ready",
    fileBase,
    originalKey,
    variants,
    contentType: "image/webp",
    byteSize: buf.length,
    width: processed.width,
    height: processed.height,
    processedAt: new Date(),
  });
  return id;
}

async function main() {
  const [ro] = await legacy<{ transaction_read_only: string }[]>`show transaction_read_only`;
  if (ro?.transaction_read_only !== "on") throw new Error("Eski veritabanı salt-okunur açılamadı.");
  const [{ n } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(villaImages);
  if (n > 0)
    throw new Error(`Hedefte zaten ${n} villa görseli var; görsel taşıması iki kez yapılmaz.`);
  out(
    `[${APPLY ? "KALICI" : "DENEME — veritabanına ve depoya yazılmaz"}] Görseller: ${DIR ?? `${BASES.cdn} + ${BASES.assets}`}`,
  );

  /* 1) Site görselleri (filigran önce: villa görselleri onunla işlenir). */
  const [s] = await legacy<Row[]>`select * from settings limit 1`;
  const settingsMap: [string, AssetPurpose, keyof typeof siteSettings.$inferInsert][] = [
    ["watermark_logo", "watermark_logo", "watermarkLogoAssetId"],
    ["site_logo", "site_logo", "siteLogoAssetId"],
    ["footer_logo", "footer_logo", "footerLogoAssetId"],
    ["favicon_url", "favicon", "faviconAssetId"],
    ["hero_background_image", "hero_background", "heroBackgroundAssetId"],
    ["page_hero_background_image", "page_hero_background", "pageHeroBackgroundAssetId"],
    ["default_og_image", "og_image", "defaultOgImageAssetId"],
  ];
  for (const [col, purpose, field] of settingsMap) {
    const file = s?.[col] ? String(s[col]) : null;
    if (!file) continue;
    const id = await importAsset(purpose, file, purpose.replace(/_/g, "-"));
    if (id)
      await db
        .update(siteSettings)
        .set({ [field]: id })
        .where(eq(siteSettings.id, 1));
  }
  for (const t of await legacy<
    Row[]
  >`select id, slug, cover_image from villa_types where cover_image is not null`) {
    const id = await importAsset(
      "villa_type_cover",
      String(t["cover_image"]),
      String(t["slug"] ?? "villa-tipi"),
    );
    if (id)
      await db
        .update(villaTypes)
        .set({ coverAssetId: id })
        .where(eq(villaTypes.id, String(t["id"])));
  }
  for (const l of await legacy<
    Row[]
  >`select id, slug, cover_image from villa_locations where cover_image is not null`) {
    const id = await importAsset(
      "region_cover",
      String(l["cover_image"]),
      String(l["slug"] ?? "bolge"),
    );
    if (id)
      await db
        .update(regions)
        .set({ coverAssetId: id })
        .where(eq(regions.id, String(l["id"])));
  }

  /* 2) Villa görselleri: eski kimlik, sıra ve kapak korunur; filigran yeni sistemin ayarından. */
  const watermark = APPLY ? await loadWatermark(services) : null;
  const rows = await legacy<Row[]>`
    select i.id, i.villa_id, i.image_url, i.sort_order, i.is_cover, v.slug
    from villa_images i join villa v on v.id = i.villa_id
    order by i.villa_id, i.sort_order, i.created_at`;
  const coverSet = new Set<string>();
  const perVilla = new Map<string, number>();
  const seen = new Set<string>();
  for (const r of rows) {
    const villaId = String(r["villa_id"]);
    const buf = await readLocal("cdn", String(r["image_url"]));
    if (!buf) {
      problems.push(`Villa görseli bulunamadı: cdn/${String(r["image_url"])}`);
      continue;
    }
    const hash = createHash("sha256").update(buf).digest("hex");
    if (seen.has(`${villaId}:${hash}`)) {
      problems.push(`Aynı villada yinelenen görsel atlandı: ${String(r["image_url"])}`);
      continue;
    }
    seen.add(`${villaId}:${hash}`);
    let processed;
    try {
      processed = await processImage(buf, watermark);
    } catch (e) {
      problems.push(
        `Villa görseli işlenemedi: ${String(r["image_url"])} — ${(e as Error).message}`,
      );
      continue;
    }
    const index = (perVilla.get(villaId) ?? 0) + 1;
    perVilla.set(villaId, index);
    bump("Villa görseli");
    if (!APPLY) continue;
    const imageId = String(r["id"]);
    const fileBase = imageFileBase(String(r["slug"] ?? ""), index);
    const originalKey = storageKeys.original(villaId, imageId, fileBase);
    await storage.put("private", originalKey, buf, "image/webp");
    const variants: Variant[] = [];
    for (const v of processed.variants) {
      const key = storageKeys.variant(villaId, imageId, fileBase, v.width);
      await storage.put("public", key, v.body, "image/webp");
      variants.push({ width: v.width, height: v.height, key, bytes: v.body.length });
    }
    const isCover = r["is_cover"] === true && !coverSet.has(villaId);
    if (isCover) coverSet.add(villaId);
    await db.insert(villaImages).values({
      id: imageId,
      villaId,
      status: "ready",
      fileBase,
      originalKey,
      variants,
      contentType: "image/webp",
      byteSize: buf.length,
      width: processed.width,
      height: processed.height,
      isCover,
      sortOrder: index - 1,
      processedAt: new Date(),
    });
  }
  // Kapağı olmayan villada ilk görsel kapak olur (eski sistemde de ilk görsel gösteriliyordu).
  if (APPLY)
    await db.execute(sql`
      update villa_images i set is_cover = true
      where i.id in (
        select distinct on (villa_id) id from villa_images
        where villa_id not in (select villa_id from villa_images where is_cover)
        order by villa_id, sort_order)`);

  out("\n=== İşlenen ===");
  for (const [k, v] of Object.entries(done)) out(`${k.padEnd(40)} ${v}`);
  out(`\n=== Sorunlar (${problems.length}) ===`);
  for (const p of problems) out(`- ${p}`);
  out(
    APPLY
      ? "\nTAMAM: görseller yüklendi."
      : "\nDENEME TAMAM: hiçbir şey yazılmadı. Kalıcı için --apply.",
  );
  if (APPLY)
    out(
      "Not: site önbelleğini yenilemek için API'yi yeniden başlatın ya da Redis önbelleğini temizleyin.",
    );
}

main()
  .catch((e: unknown) => {
    process.stderr.write(`\nHATA: ${e instanceof Error ? e.message : String(e)}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await legacy.end();
    await close();
  });
