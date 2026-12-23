/**
 * Ülke başına şehir listelerini üretir: src/features/reservations/cities/<ÜLKE KODU>.json
 * Kaynak: GeoNames (CC BY 4.0) verisi, "all-the-cities" paketi (MIT) üzerinden. Paket projeye bağımlılık
 * olarak eklenmez; yalnız listeyi yeniden üretmek için geçici kurulur:
 *   npm i --prefix /tmp/sehir all-the-cities@3.1.0 && node scripts/sehir-listesi.mjs /tmp/sehir/node_modules/all-the-cities
 * Kural: nüfusu 15.000 ve üzeri yerleşimler (az olan ülkelerde 1.000+ ile en az 30 ad), nüfusa göre sıralı,
 * ülke başına en çok 1.500 ad; semt/mahalle kayıtları alınmaz. Yalnız formdaki ülke listesi (places.ts) için
 * üretilir; Türkiye üretilmez (formda 81 il listesi kullanılır).
 */
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const src = process.argv[2];
if (!src) throw new Error("Kullanım: node scripts/sehir-listesi.mjs <all-the-cities klasörü>");
const cities = createRequire(import.meta.url)(src);
const out = join(dirname(fileURLToPath(import.meta.url)), "../src/features/reservations/cities");
mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) if (f.endsWith(".json")) rmSync(join(out, f));

// Yalnız formdaki ülke listesindeki ülkeler (places.ts COUNTRY_CODES).
const placesTs = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../src/features/reservations/places.ts"),
  "utf8",
);
const codeBlock = /COUNTRY_CODES = \(([\s\S]*?)\)\.split/.exec(placesTs)?.[1] ?? "";
const only = new Set(codeBlock.match(/\b[A-Z]{2}\b/g) ?? []);
const byCountry = new Map();
for (const c of cities) {
  // Semt/mahalle (PPLX), tarihi (PPLH) ve terk edilmiş (PPLQ, PPLW) yerleşimler alınmaz.
  if (c.country === "TR" || !c.name || /^PPL[XHQW]$/.test(c.featureCode)) continue;
  if (only && !only.has(c.country)) continue;
  (byCountry.get(c.country) ?? byCountry.set(c.country, []).get(c.country)).push(c);
}
let files = 0;
let names = 0;
for (const [cc, list] of [...byCountry].sort()) {
  list.sort((a, b) => b.population - a.population);
  const big = list.filter((c) => c.population >= 15000);
  const pick = big.length >= 30 ? big : list.slice(0, Math.max(30, big.length));
  const seen = new Set();
  const result = [];
  for (const c of pick) {
    const n = c.name.trim();
    if (seen.has(n)) continue;
    seen.add(n);
    result.push(n);
    if (result.length >= 1500) break;
  }
  writeFileSync(join(out, `${cc}.json`), JSON.stringify(result) + "\n");
  files += 1;
  names += result.length;
}
process.stdout.write(`${files} ülke, ${names} şehir yazıldı → ${out}\n`);
