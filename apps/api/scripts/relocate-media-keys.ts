/**
 * GÖRSEL DEPO ADLARINI OKUNUR DÜZENE TAŞIR (tek seferlik; tekrar çalıştırılabilir).
 *
 *   node dist/relocate-media-keys.js            # deneme: yalnız rapor, hiçbir şey yazılmaz
 *   node dist/relocate-media-keys.js --apply    # kalıcı
 *
 * Eski düzen (kimlik klasörleri):  villas/<villa uuid>/<görsel uuid>/<ad>-<genişlik>.webp
 * Yeni düzen (başlık-kod):         villas/<villa-slug>-<villa kodu>/<ad>-<görsel kodu>-<genişlik>.webp
 *                                  site/<ad>-<görsel kodu>/<ad>-<genişlik>.webp
 * (Anahtar biçimi tek yerde: @villa/domain storageKeys.)
 *
 * Her görsel için sıra: yeni adlara KOPYALA → kaydı yeni adlarla güncelle ve eski adları silme kuyruğuna ekle
 * (aynı transaction) → kuyruğu boşalt. Böylece hiçbir an kayıt, depoda olmayan bir dosyayı göstermez; yarıda
 * kesilirse yeniden çalıştırmak kaldığı yerden devam eder (yeni adı zaten olan dosya yeniden kopyalanmaz).
 */
import { storageKeys } from "@villa/domain";
import { mediaAssets, storageDeletions, villaImages } from "@villa/db/schema";
import { eq } from "drizzle-orm";
import { flushStorageDeletions } from "../src/admin/media-routes.ts";
import { createServices } from "../src/bootstrap.ts";
import { loadEnv } from "../src/env.ts";
import type { Bucket } from "../src/storage/storage.ts";

const APPLY = process.argv.includes("--apply");
const MAX_BYTES = 80 * 1024 * 1024;
const out = (line = "") => process.stdout.write(`${line}\n`);

type Variant = { width: number; height: number; key: string; bytes: number };
type Move = { bucket: Bucket; from: string; to: string };

const env = loadEnv(process.env);
const { services, close } = await createServices(env, "relocate-media-keys");
const { db, storage } = services;

const problems: string[] = [];
let moved = 0;
let skipped = 0;
let files = 0;

async function copy(m: Move): Promise<void> {
  // Yeni ad zaten varsa (yarıda kalmış önceki çalışma) tekrar kopyalanmaz.
  if (await storage.get(m.bucket, m.to, MAX_BYTES)) return;
  const body = await storage.get(m.bucket, m.from, MAX_BYTES);
  if (!body) throw new Error(`depoda yok: ${m.bucket}/${m.from}`);
  const type =
    m.bucket === "public" || m.to.endsWith(".webp") ? "image/webp" : "application/octet-stream";
  await storage.put(m.bucket, m.to, body, type);
}

/** Bir kaydın dosyalarını taşır; kayıt güncellemesini `save` yapar (aynı transaction'da kuyruk eklenir). */
async function relocate(
  label: string,
  originalKey: string | null,
  newOriginal: string,
  variants: Variant[],
  newVariantKey: (width: number) => string,
  save: (
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    o: string | null,
    v: Variant[],
  ) => Promise<void>,
): Promise<void> {
  const moves: Move[] = [];
  if (originalKey && originalKey !== newOriginal)
    moves.push({ bucket: "private", from: originalKey, to: newOriginal });
  const nextVariants = variants.map((v) => ({ ...v, key: newVariantKey(v.width) }));
  variants.forEach((v, i) => {
    const to = nextVariants[i]?.key;
    if (to && v.key !== to) moves.push({ bucket: "public", from: v.key, to });
  });
  if (moves.length === 0) {
    skipped += 1;
    return;
  }
  moved += 1;
  files += moves.length;
  if (moved <= 3) for (const m of moves.slice(0, 2)) out(`  ${label}: ${m.from}\n    → ${m.to}`);
  if (!APPLY) return;
  try {
    for (const m of moves) await copy(m);
    await db.transaction(async (tx) => {
      await save(tx, originalKey ? newOriginal : null, nextVariants);
      await tx
        .insert(storageDeletions)
        .values(
          moves.map((m) => ({ bucket: m.bucket, key: m.from, reason: "media_key_relocated" })),
        )
        .onConflictDoNothing();
    });
  } catch (e) {
    problems.push(`${label}: ${(e as Error).message}`);
  }
}

async function main() {
  out(
    `[${APPLY ? "KALICI" : "DENEME — hiçbir şey yazılmaz"}] Görsel depo adları okunur düzene taşınıyor`,
  );

  const images = await db.select().from(villaImages).where(eq(villaImages.status, "ready"));
  out(`\nVilla görselleri: ${images.length}`);
  for (const img of images)
    await relocate(
      `villa ${img.fileBase}`,
      img.originalKey,
      storageKeys.original(img.villaId, img.id, img.fileBase),
      (img.variants as Variant[] | null) ?? [],
      (w) => storageKeys.variant(img.villaId, img.id, img.fileBase, w),
      async (tx, o, v) => {
        await tx
          .update(villaImages)
          .set({ originalKey: o, variants: v })
          .where(eq(villaImages.id, img.id));
      },
    );

  const assets = await db.select().from(mediaAssets).where(eq(mediaAssets.status, "ready"));
  out(`Site görselleri: ${assets.length}`);
  for (const a of assets)
    await relocate(
      `site ${a.fileBase}`,
      a.originalKey,
      storageKeys.assetOriginal(a.id, a.fileBase),
      (a.variants as Variant[] | null) ?? [],
      (w) => storageKeys.assetVariant(a.id, a.fileBase, w),
      async (tx, o, v) => {
        await tx
          .update(mediaAssets)
          .set({ originalKey: o, variants: v })
          .where(eq(mediaAssets.id, a.id));
      },
    );

  if (APPLY) for (let i = 0; i < 20; i++) await flushStorageDeletions(services, 500);

  out(`\nTaşınacak kayıt: ${moved}  (dosya: ${files})   Zaten yeni düzende: ${skipped}`);
  out(`=== Sorunlar (${problems.length}) ===`);
  for (const p of problems) out(`- ${p}`);
  out(
    APPLY
      ? "\nTAMAM: görseller yeni adlarda. Site önbelleğini temizleyin (Redis FLUSHDB) ya da API'yi yeniden başlatın."
      : "\nDENEME TAMAM: hiçbir şey yazılmadı. Kalıcı için --apply.",
  );
  if (problems.length) process.exitCode = 1;
}

main()
  .catch((e: unknown) => {
    process.stderr.write(`\nHATA: ${e instanceof Error ? e.message : String(e)}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await close();
  });
