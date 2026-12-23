/**
 * villadirekt.com (eski Next.js sistemi) → yeni sistem VERİ TAŞIMA ARACI.
 *
 * Kullanım (packages/db içinden):
 *   LEGACY_DATABASE_URL=… DATABASE_URL=… tsx scripts/import-villadirekt.ts            # deneme: her şey geri alınır
 *   LEGACY_DATABASE_URL=… DATABASE_URL=… tsx scripts/import-villadirekt.ts --apply    # kalıcı yazar
 *
 * İlkeler (ayrıntı: docs/legacy/villadirekt-tasima.md):
 *   - Eski veritabanı YALNIZ OKUNUR (oturum salt-okunur açılır; tek bir yazma denemesi hata verir).
 *   - Hedef, migration'ları uygulanmış ve İÇERİĞİ BOŞ bir veritabanı olmalı; değilse araç hiçbir şey yazmadan durur.
 *   - Tek transaction: bir adım hata verirse hiçbir şey yazılmaz. Varsayılan deneme modunda sonda geri alınır.
 *   - Kayıt kimlikleri (villa, bölge, tip, sayfa, …) korunur; böylece bağlantılar ve adresler aynı kalır.
 *   - Dönüştürülemeyen her değer atlanır ve raporda gerekçesiyle listelenir; sessizce yutulmaz.
 *   - Görseller bu araçla taşınmaz (dosyalar ayrı depoda; ayrı adım).
 */
import { createHash } from "node:crypto";
import postgres from "postgres";

const APPLY = process.argv.includes("--apply");
const LEGACY_URL = process.env["LEGACY_DATABASE_URL"];
const TARGET_URL = process.env["DATABASE_URL"];
if (!LEGACY_URL || !TARGET_URL) {
  console.error("LEGACY_DATABASE_URL ve DATABASE_URL gerekli.");
  process.exit(2);
}
if (LEGACY_URL === TARGET_URL) {
  console.error("Kaynak ve hedef aynı veritabanı olamaz.");
  process.exit(2);
}

const dateTypes = {
  date: {
    to: 1082,
    from: [1082],
    serialize: (v: string) => v,
    parse: (v: string) => v,
  },
};
const legacy = postgres(LEGACY_URL, {
  max: 1,
  onnotice: () => {},
  types: dateTypes,
  connection: {
    application_name: "villadirekt-import (read-only)",
    default_transaction_read_only: "on",
  } as never,
});
const target = postgres(TARGET_URL, {
  max: 1,
  onnotice: () => {},
  types: dateTypes,
  connection: { application_name: "villadirekt-import" },
});

/* ───────────── yardımcılar ───────────── */

type Row = Record<string, unknown>;
const LOCALES = ["de", "tr", "en"] as const;
type Locale = (typeof LOCALES)[number];
const SOURCE_LOCALE: Locale = "de";

const report = {
  counts: new Map<string, { legacy: number; imported: number }>(),
  skipped: [] as string[],
  notes: [] as string[],
};
const count = (name: string, legacyCount: number, imported: number) =>
  report.counts.set(name, { legacy: legacyCount, imported });
const skip = (msg: string) => report.skipped.push(msg);
const note = (msg: string) => report.notes.push(msg);

const str = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s.length ? s : null;
};
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const TR_MAP: Record<string, string> = {
  ç: "c",
  ğ: "g",
  ı: "i",
  ö: "o",
  ş: "s",
  ü: "u",
  â: "a",
  î: "i",
  û: "u",
  ä: "a",
  ß: "ss",
};
function slugify(input: string): string {
  return input
    .toLocaleLowerCase("tr")
    .replace(/[çğıöşüâîûäß]/g, (c) => TR_MAP[c] ?? c)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 160)
    .replace(/-+$/g, "");
}
const validSlug = (s: string | null): s is string => !!s && s.length <= 160 && SLUG_RE.test(s);
/** Tutar (tam birim, metin/sayı) → kuruş. Geçersizse null. */
function minor(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}
/** "1,50" / "1.5" / "2 m" → metre sayısı; geçersiz/0 → null. */
function meters(v: unknown, max = 999): string | null {
  const s = str(v);
  if (!s) return null;
  const m = s.replace(",", ".").match(/\d+(\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  if (n > 0 && n <= max) return String(Math.round(n * 100) / 100);
  // Derinlik santimetre girilmiş olabilir ("155" → 1,55 m).
  if (max < 10 && n >= 30 && n <= 500) {
    note(`Havuz derinliği "${s}" santimetre kabul edildi (${n / 100} m).`);
    return String(n / 100);
  }
  if (n > 0) skip(`Havuz ölçüsü "${s}" makul aralıkta değil (en fazla ${max} m); boş bırakıldı.`);
  return null;
}
/** Gün ekle ("YYYY-MM-DD"). */
function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
/** Rapor çıktısı (CLI aracı; konsol yerine doğrudan stdout). */
const out = (line = "") => process.stdout.write(`${line}\n`);
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
/** uuid[] sürücüden dizi ya da "{a,b}" metni olarak gelebilir. */
function uuidArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === "string")
    return v
      .replace(/^\{|\}$/g, "")
      .split(",")
      .map((x) => x.trim().replace(/^"|"$/g, ""))
      .filter(Boolean);
  return [];
}

/**
 * Eski sistemin dil modeli (migration 099, kaynak dil "de"): ana kolonlar ALMANCA kaynak değerdir; tr/en
 * çevirileri `*_translations` satırlarındadır. Dil geçişi sırasında eksik TR satırları ana kolonların KOPYASIYLA
 * doldurulmuştu; bu kopyalar gerçek çeviri değildir. Kural:
 *   de → `de` çeviri satırı (varsa) yoksa ana kolon
 *   tr/en → çeviri satırı varsa ve de değerinden FARKLIYSA; aynıysa (kopya) o dil için çeviri yok sayılır.
 * Katalog öğelerinde (tip, özellik, kural…) ad zorunlu olduğundan eksik dil de değeriyle doldurulur
 * (eski site de öyle gösteriyordu).
 */
function pickLocales<T extends Row>(
  base: Partial<Record<string, unknown>>,
  translations: T[],
  fields: string[],
  opts: { fillMissing: boolean },
): Map<Locale, Record<string, string | null>> {
  const byLocale = new Map(translations.map((t) => [String(t["locale"]), t]));
  const out = new Map<Locale, Record<string, string | null>>();
  const de: Record<string, string | null> = {};
  for (const f of fields) de[f] = str(byLocale.get("de")?.[f]) ?? str(base[f]);
  out.set("de", de);
  for (const loc of ["tr", "en"] as const) {
    const t = byLocale.get(loc);
    const vals: Record<string, string | null> = {};
    let real = false;
    for (const f of fields) {
      const v = str(t?.[f]);
      vals[f] = v ?? (opts.fillMissing ? (de[f] ?? null) : null);
      if (v !== null && v !== de[f]) real = true;
    }
    if (real || opts.fillMissing) out.set(loc, vals);
  }
  return out;
}

async function groupBy(table: string, key: string): Promise<Map<string, Row[]>> {
  const rows = await legacy.unsafe<Row[]>(`select * from public.${table}`);
  const m = new Map<string, Row[]>();
  for (const r of rows) {
    const k = String(r[key]);
    m.set(k, [...(m.get(k) ?? []), r]);
  }
  return m;
}

/* ───────────── taşıma ───────────── */

type Tx = postgres.TransactionSql;
async function insert(tx: Tx, table: string, rows: Row[]) {
  if (!rows.length) return;
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    try {
      await tx`insert into ${tx(table)} ${tx(chunk as never)}`;
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      throw new Error(`"${table}" tablosuna yazılamadı: ${detail}`, { cause: e });
    }
  }
}

async function assertEmptyTarget() {
  const tables = [
    "villas",
    "regions",
    "villa_types",
    "features",
    "house_rules",
    "price_inclusions",
    "pages",
    "faqs",
    "menu_items",
    "payment_methods",
    "bank_accounts",
    "villa_reviews",
    "contact_messages",
  ];
  const nonEmpty: string[] = [];
  for (const t of tables) {
    const [r] = await target.unsafe<{ n: number }[]>(`select count(*)::int as n from ${t}`);
    if ((r?.n ?? 0) > 0) nonEmpty.push(`${t}=${r?.n}`);
  }
  if (nonEmpty.length) {
    throw new Error(
      `Hedef veritabanı boş değil (${nonEmpty.join(", ")}). Taşıma yalnız boş, yeni kurulmuş bir veritabanına yapılır.`,
    );
  }
}

async function run(tx: Tx) {
  /* Diller: kaynak dil Almanca, üç dil açık. */
  await tx`update locales set is_enabled = true where code in ('de','tr','en')`;
  await tx`update locales set sort_order = case code when 'de' then 0 when 'tr' then 1 when 'en' then 2 else sort_order end`;

  /* ── Bölgeler: düz liste + "Kalkan / Çavdır" adlandırması → ağaç (grup adı = üst bölge). ── */
  const locations = await legacy<Row[]>`select * from villa_locations order by name`;
  const byName = new Map(locations.map((l) => [String(l["name"]), l]));
  const regionRows: Row[] = [];
  const regionTr: Row[] = [];
  const parentOf = new Map<string, string | null>();
  for (const l of locations) {
    const group = str(l["filter_group_name"]);
    const parent = group && group !== l["name"] ? byName.get(group) : undefined;
    if (group && group !== l["name"] && !parent)
      skip(`Bölge "${l["name"]}": üst grup "${group}" bulunamadı; kök bölge olarak alındı.`);
    parentOf.set(String(l["id"]), parent ? String(parent["id"]) : null);
  }
  const depth = (id: string): number => {
    const p = parentOf.get(id);
    return p ? depth(p) + 1 : 0;
  };
  const sortedLoc = [...locations].sort((a, b) => depth(String(a["id"])) - depth(String(b["id"])));
  const usedRegionSlugs = new Set<string>();
  for (const [i, l] of sortedLoc.entries()) {
    const id = String(l["id"]);
    const rawName = String(l["name"]);
    const parentId = parentOf.get(id) ?? null;
    const name =
      parentId && rawName.includes(" / ")
        ? rawName.split(" / ").slice(1).join(" / ").trim()
        : rawName;
    let slug = validSlug(str(l["slug"])) ? String(l["slug"]) : slugify(rawName);
    if (usedRegionSlugs.has(slug)) slug = `${slug}-${i}`;
    usedRegionSlugs.add(slug);
    regionRows.push({
      id,
      parent_id: parentId,
      sort_order: i,
      is_active: true,
      show_in_filter: l["show_in_filter"] === true,
      created_at: l["created_at"] ?? new Date(),
    });
    for (const loc of LOCALES)
      regionTr.push({ region_id: id, locale: loc, name: name.slice(0, 120), slug });
  }
  for (const r of regionRows) await insert(tx, "regions", [r]); // sırayla: üstler önce (trigger yolu hesaplar)
  await insert(tx, "region_translations", regionTr);
  count("Bölge", locations.length, regionRows.length);

  /* ── Villa tipleri ── */
  const types = await legacy<Row[]>`select * from villa_types order by sort_order, name`;
  const typeTr = await groupBy("villa_type_translations", "type_id");
  const typeRows: Row[] = [];
  const typeTrRows: Row[] = [];
  for (const t of types) {
    const id = String(t["id"]);
    typeRows.push({
      id,
      show_on_homepage: t["show_on_homepage"] === true,
      sort_order: Number(t["sort_order"] ?? 0),
      created_at: t["created_at"] ?? new Date(),
    });
    const baseSlug = validSlug(str(t["slug"])) ? String(t["slug"]) : slugify(String(t["name"]));
    const trs = typeTr.get(id) ?? [];
    const vals = pickLocales(t, trs, ["name"], { fillMissing: true });
    for (const [loc, v] of vals) {
      const own = str(trs.find((x) => x["locale"] === loc)?.["slug"]);
      typeTrRows.push({
        type_id: id,
        locale: loc,
        name: v["name"] ?? String(t["name"]),
        slug: validSlug(own) ? own : baseSlug,
      });
    }
  }
  await insert(tx, "villa_types", typeRows);
  await insert(tx, "villa_type_translations", typeTrRows);
  count("Villa tipi", types.length, typeRows.length);

  /* ── Özellikler, kurallar, fiyata dahiller (ad zorunlu; eksik dil de ile dolar) ── */
  const simpleCatalog = async (o: {
    label: string;
    legacyTable: string;
    legacyTrTable: string;
    legacyTrKey: string;
    field: string;
    table: string;
    trTable: string;
    trKey: string;
    trField: string;
  }) => {
    const items = await legacy.unsafe<Row[]>(
      `select * from public.${o.legacyTable} order by created_at nulls last, ${o.field}`,
    );
    const trs = await groupBy(o.legacyTrTable, o.legacyTrKey);
    const rows: Row[] = [];
    const trRows: Row[] = [];
    for (const [i, it] of items.entries()) {
      const id = String(it["id"]);
      rows.push({ id, sort_order: i, created_at: it["created_at"] ?? new Date() });
      const vals = pickLocales(
        { [o.trField]: it[o.field] },
        (trs.get(id) ?? []).map((t) => ({ ...t, [o.trField]: t[o.trField] })),
        [o.trField],
        { fillMissing: true },
      );
      for (const [loc, v] of vals)
        trRows.push({
          [o.trKey]: id,
          locale: loc,
          [o.trField]: v[o.trField] ?? String(it[o.field]),
        });
    }
    await insert(tx, o.table, rows);
    await insert(tx, o.trTable, trRows);
    count(o.label, items.length, rows.length);
  };
  await simpleCatalog({
    label: "Özellik",
    legacyTable: "villa_features",
    legacyTrTable: "villa_feature_translations",
    legacyTrKey: "feature_id",
    field: "name",
    table: "features",
    trTable: "feature_translations",
    trKey: "feature_id",
    trField: "name",
  });
  await simpleCatalog({
    label: "Ev kuralı",
    legacyTable: "rule_items",
    legacyTrTable: "rule_item_translations",
    legacyTrKey: "rule_id",
    field: "title",
    table: "house_rules",
    trTable: "house_rule_translations",
    trKey: "rule_id",
    trField: "title",
  });
  await simpleCatalog({
    label: "Fiyata dahil",
    legacyTable: "price_include_items",
    legacyTrTable: "price_include_item_translations",
    legacyTrKey: "include_id",
    field: "title",
    table: "price_inclusions",
    trTable: "price_inclusion_translations",
    trKey: "inclusion_id",
    trField: "title",
  });

  /* ── Mesafe yerleri: eski serbest metin başlıklar → katalog ── */
  const distances = await legacy<Row[]>`select * from villa_distances order by created_at`;
  const places = new Map<string, string>();
  const placeRows: Row[] = [];
  const placeTr: Row[] = [];
  for (const d of distances) {
    const title = str(d["title"]);
    if (!title || places.has(title.toLocaleLowerCase("tr"))) continue;
    const pid = crypto.randomUUID();
    places.set(title.toLocaleLowerCase("tr"), pid);
    placeRows.push({ id: pid, sort_order: placeRows.length });
    for (const loc of LOCALES) placeTr.push({ place_id: pid, locale: loc, title });
  }
  await insert(tx, "distance_places", placeRows);
  await insert(tx, "distance_place_translations", placeTr);
  note(
    `Mesafe yerleri eski serbest başlıklardan katalog olarak üretildi (${placeRows.length}); adlar Türkçe, panelden çevrilebilir.`,
  );

  /* ── Villalar ── */
  const villas = await legacy<Row[]>`select * from villa order by sort_order, created_at`;
  const villaTr = await groupBy("villa_translations", "villa_id");
  const villaRows: Row[] = [];
  const villaTrRows: Row[] = [];
  const pools: Row[] = [];
  const videos: Row[] = [];
  const usedVillaSlugs = new Set<string>();
  const layoutBed = (b: Row): string => {
    const t = String(b["type"] ?? "").toLowerCase();
    return t.includes("single") || t === "twin" ? "single" : "double";
  };
  for (const v of villas) {
    const id = String(v["id"]);
    const title = str(v["title"]) ?? str(v["real_title"]) ?? "Villa";
    let slug = validSlug(str(v["slug"])) ? String(v["slug"]) : slugify(title);
    if (!slug || usedVillaSlugs.has(slug)) {
      skip(
        `Villa "${title}": adres (slug) "${String(v["slug"])}" geçersiz/tekrarlı; "${slug}-${id.slice(0, 6)}" verildi.`,
      );
      slug = `${slug || "villa"}-${id.slice(0, 6)}`;
    }
    usedVillaSlugs.add(slug);

    let lat = str(v["latitude"]);
    let lng = str(v["longitude"]);
    if (lat && lng && !(Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180)) {
      skip(`Villa "${title}": koordinat geçersiz (${lat}, ${lng}); boş bırakıldı.`);
      lat = lng = null;
    }
    const bedrooms = Array.isArray(v["bedroom_layout"])
      ? (v["bedroom_layout"] as Row[]).map((room) => {
          const beds = Array.isArray(room["beds"]) ? (room["beds"] as Row[]) : [];
          const kinds = new Set(beds.map(layoutBed));
          const bed = kinds.size > 1 ? "double_single" : (kinds.values().next().value ?? "double");
          return { bed, count: 1 };
        })
      : null;
    const bathrooms = Array.isArray(v["bathroom_layout"])
      ? (v["bathroom_layout"] as Row[]).map((b) => ({
          bath: /en.?suite|ebeveyn/i.test(String(b["type"] ?? "")) ? "ensuite" : "shared",
          count: 1,
        }))
      : null;
    const months = Array.isArray(v["pool_heating_months"])
      ? (v["pool_heating_months"] as unknown[])
          .map(Number)
          .filter((m) => Number.isInteger(m) && m >= 1 && m <= 12)
      : null;
    const pct = (x: unknown) => {
      const n = Number(x);
      return x === null || x === undefined || !Number.isFinite(n) ? null : Math.round(n * 100);
    };
    const prepay = pct(v["custom_prepayment_rate"]);
    const commission = pct(v["commission_rate"]);
    villaRows.push({
      id,
      real_title: str(v["real_title"]),
      region_id: str(v["location_id"]),
      owner_id: str(v["owner_id"]),
      max_guests: Number(v["guests"]) > 0 ? Number(v["guests"]) : null,
      bedrooms: Number(v["bedrooms"]) >= 0 && v["bedrooms"] !== null ? Number(v["bedrooms"]) : null,
      bathrooms:
        Number(v["bathrooms"]) >= 0 && v["bathrooms"] !== null ? Number(v["bathrooms"]) : null,
      bedroom_layout: bedrooms && bedrooms.length ? tx.json(bedrooms) : null,
      bathroom_layout: bathrooms && bathrooms.length ? tx.json(bathrooms) : null,
      cleaning_fee_minor: minor(v["cleaning_fee"]) || null,
      cleaning_currency: str(v["cleaning_currency"]) ?? "TRY",
      cleaning_waived_from_nights:
        Number(v["cleaning_limit"]) > 0 ? Number(v["cleaning_limit"]) : null,
      deposit_minor: minor(v["deposit"]) || null,
      deposit_currency: "TRY",
      pool_heating_fee_minor: minor(v["pool_heating_fee"]) || null,
      pool_heating_currency: str(v["pool_heating_currency"]) ?? "TRY",
      pool_heating_months: months && months.length ? months : null,
      minimum_stay_nights:
        Number(v["minimum_stay_nights"]) >= 1 ? Number(v["minimum_stay_nights"]) : null,
      prepayment_rate_bp: prepay && prepay >= 1 && prepay <= 10000 ? prepay : null,
      commission_rate_bp:
        commission !== null && commission >= 0 && commission <= 10000 ? commission : 2000,
      latitude: lat,
      longitude: lng,
      map_embed: str(v["map_embed"]),
      map_type: str(v["map_type"]),
      tourism_document_number: str(v["tourism_document_number"]),
      is_active: v["deleted_at"] ? false : v["is_active"] === true,
      noindex: v["noindex"] === true,
      sort_order: Number(v["sort_order"] ?? 0),
      published_at:
        v["is_active"] === true && !v["deleted_at"] ? (v["created_at"] ?? new Date()) : null,
      deleted_at: v["deleted_at"] ?? null,
      created_at: v["created_at"] ?? new Date(),
    });
    if (v["private_access_token"])
      note(
        `Villa "${title}": gizli erişim bağlantısı yeni sistemde yeniden üretilmeli (eski token taşınmadı).`,
      );

    const vals = pickLocales(
      v,
      villaTr.get(id) ?? [],
      ["description", "badge", "seo_title", "seo_description"],
      { fillMissing: false },
    );
    for (const [loc, t] of vals) {
      villaTrRows.push({
        villa_id: id,
        locale: loc,
        title,
        slug,
        description: t["description"],
        badge: t["badge"],
        seo_title: t["seo_title"],
        seo_description: t["seo_description"],
      });
    }

    const poolType = str(v["pool_type"]);
    const addPool = (kind: string, w: unknown, l: unknown, d: unknown, sheltered = false) =>
      pools.push({
        villa_id: id,
        kind,
        pool_type: kind === "main" && poolType && poolType !== "ozel" ? poolType : null,
        width_m: meters(w),
        length_m: meters(l),
        depth_m: meters(d, 9.99),
        sheltered,
      });
    if (poolType || meters(v["pool_width"]) || meters(v["pool_length"]))
      addPool(
        "main",
        v["pool_width"],
        v["pool_length"],
        v["pool_depth"],
        v["pool_sheltered"] === true,
      );
    if (v["indoor_pool"] === true)
      addPool("indoor", v["indoor_pool_width"], v["indoor_pool_length"], v["indoor_pool_depth"]);
    if (v["child_pool"] === true)
      addPool("child", v["child_pool_width"], v["child_pool_length"], v["child_pool_depth"]);

    const yt = Array.isArray(v["youtube_videos"]) ? (v["youtube_videos"] as unknown[]) : [];
    const seen = new Set<string>();
    yt.forEach((x, i) => {
      const raw = typeof x === "string" ? x : str((x as Row)?.["url"] ?? (x as Row)?.["id"]);
      const m = raw?.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)?([A-Za-z0-9_-]{11})(?:[?&#]|$)/);
      if (m?.[1] && !seen.has(m[1])) {
        seen.add(m[1]);
        videos.push({ villa_id: id, youtube_id: m[1], sort_order: i });
      } else if (raw) skip(`Villa "${title}": YouTube bağlantısı tanınamadı (${raw}).`);
    });
  }
  await insert(tx, "villas", villaRows);
  await insert(tx, "villa_translations", villaTrRows);
  await insert(tx, "villa_pools", pools);
  await insert(tx, "villa_videos", videos);
  count("Villa", villas.length, villaRows.length);
  count(
    "Villa çevirisi (de/tr/en)",
    (await legacy<Row[]>`select count(*)::int n from villa_translations`)[0]?.["n"] as number,
    villaTrRows.length,
  );
  count("Havuz", 0, pools.length);

  /* Villa mesafeleri */
  const distRows: Row[] = [];
  for (const d of distances) {
    const title = str(d["title"]);
    const m = str(d["distance"])
      ?.replace(",", ".")
      .match(/^(\d+(?:\.\d+)?)\s*(km|m)\b/i);
    if (!title || !m) {
      skip(`Mesafe "${title ?? "?"}: ${String(d["distance"])}" sayı+birim değil; atlandı.`);
      continue;
    }
    distRows.push({
      villa_id: d["villa_id"],
      place_id: places.get(title.toLocaleLowerCase("tr")),
      value: Number(m[1]),
      unit: (m[2] ?? "km").toLowerCase(),
      sort_order: distRows.length,
    });
  }
  await insert(
    tx,
    "villa_distances",
    distRows.filter((r) => r["villa_id"]),
  );
  count("Villa mesafesi", distances.length, distRows.length);

  /* Bağlantılar (yinelenenler tekilleşir) */
  const links = async (
    label: string,
    legacyTable: string,
    legacyCol: string,
    table: string,
    col: string,
  ) => {
    const rows = await legacy.unsafe<Row[]>(
      `select distinct villa_id, ${legacyCol} as ref from public.${legacyTable} where villa_id is not null and ${legacyCol} is not null`,
    );
    await insert(
      tx,
      table,
      rows.map((r) => ({ villa_id: r["villa_id"], [col]: r["ref"] })),
    );
    const [all] = await legacy.unsafe<{ n: number }[]>(
      `select count(*)::int n from public.${legacyTable}`,
    );
    count(label, all?.n ?? 0, rows.length);
  };
  await links("Villa ↔ tip", "villa_type_relations", "type_id", "villa_type_links", "type_id");
  await links(
    "Villa ↔ özellik",
    "villa_feature_relations",
    "feature_id",
    "villa_feature_links",
    "feature_id",
  );
  await links("Villa ↔ kural", "villa_rule_relations", "rule_id", "villa_rule_links", "rule_id");
  await links(
    "Villa ↔ fiyata dahil",
    "villa_price_include_relations",
    "include_id",
    "villa_inclusion_links",
    "inclusion_id",
  );

  /* ── Fiyatlar: eski bitiş günü DAHİL → yeni [başlangıç, bitiş+1) ── */
  const prices = await legacy<Row[]>`select * from villa_prices order by villa_id, start_date`;
  const priceRows: Row[] = [];
  for (const p of prices) {
    const amount = minor(p["price"]);
    if (!p["villa_id"] || !p["start_date"] || !p["end_date"] || amount === null) {
      skip(`Fiyat dönemi ${String(p["id"])}: eksik alan; atlandı.`);
      continue;
    }
    if (str(p["weekend_price"]))
      note(
        `Fiyat ${String(p["id"])}: hafta sonu fiyatı yeni sistemde yok; yalnız gecelik fiyat alındı.`,
      );
    priceRows.push({
      id: p["id"],
      villa_id: p["villa_id"],
      period: `[${String(p["start_date"])},${addDays(String(p["end_date"]), 1)})`,
      nightly_minor: amount,
      currency: str(p["currency"]) ?? "TRY",
      created_at: p["created_at"] ?? new Date(),
    });
  }
  await insert(tx, "villa_prices", priceRows);
  count("Fiyat dönemi", prices.length, priceRows.length);

  const discounts = await legacy<Row[]>`select * from villa_discounts`;
  const discountRows: Row[] = [];
  for (const d of discounts) {
    const period = `[${String(d["start_date"])},${addDays(String(d["end_date"]), 1)})`;
    if (d["discount_type"] === "percent")
      discountRows.push({
        id: d["id"],
        villa_id: d["villa_id"],
        period,
        kind: "percent",
        percent_bp: Math.round(Number(d["discount_value"]) * 100),
      });
    else
      discountRows.push({
        id: d["id"],
        villa_id: d["villa_id"],
        period,
        kind: "fixed",
        fixed_minor: minor(d["discount_value"]),
        fixed_currency: str(d["currency"]) ?? "TRY",
      });
  }
  await insert(tx, "villa_discounts", discountRows);
  count("İndirim dönemi", discounts.length, discountRows.length);

  /* ── Elle kapatılan tarihler → owner blokları ([başlangıç, bitiş) eski sistemde de yarı açık) ── */
  const manual = await legacy<
    Row[]
  >`select * from manual_reservations order by villa_id, start_date`;
  const blockRows = manual.map((m) => ({
    id: m["id"],
    villa_id: m["villa_id"],
    period: `[${String(m["start_date"])},${String(m["end_date"])})`,
    kind: "owner",
    note: str(m["note"]),
    source: str(m["source"]) ?? "manual",
    created_at: m["created_at"] ?? new Date(),
  }));
  await insert(tx, "villa_blocks", blockRows);
  count("Elle kapatılan tarih", manual.length, blockRows.length);

  const res = await legacy<Row[]>`select count(*)::int n from reservations`;
  count("Rezervasyon", (res[0]?.["n"] as number) ?? 0, 0);
  if (((res[0]?.["n"] as number) ?? 0) > 0)
    throw new Error(
      "Eski sistemde rezervasyon var; rezervasyon taşıması bu araçta henüz yok. Durduruldu.",
    );

  /* ── Yorumlar ── */
  const reviews = await legacy<Row[]>`select * from villa_reviews`;
  await insert(
    tx,
    "villa_reviews",
    reviews.map((r) => ({
      id: r["id"],
      villa_id: r["villa_id"],
      guest_name: r["guest_name"],
      rating: Math.min(5, Math.max(1, Number(r["rating"]))),
      comment: r["comment"],
      is_approved: r["is_approved"] === true,
      is_featured: r["is_featured"] === true,
      approved_at: r["approved_at"],
      created_at: r["created_at"],
    })),
  );
  count("Yorum", reviews.length, reviews.length);

  /* ── Sayfalar ── */
  const pages = await legacy<Row[]>`select * from pages`;
  const pageTr = await groupBy("page_translations", "page_id");
  const pageRows: Row[] = [];
  const pageTrRows: Row[] = [];
  for (const p of pages) {
    const id = String(p["id"]);
    pageRows.push({
      id,
      is_active: p["is_active"] !== false,
      noindex: p["noindex"] === true,
      show_in_menu: p["show_in_menu"] === true,
      menu_order: Number(p["menu_order"] ?? 0),
      created_at: p["created_at"] ?? new Date(),
    });
    const trs = pageTr.get(id) ?? [];
    const baseSlug = validSlug(str(p["slug"]))
      ? String(p["slug"])
      : slugify(String(p["title"] ?? id));
    const vals = pickLocales(
      { ...p, body: p["body"] ?? p["content"] },
      trs,
      ["title", "excerpt", "body", "seo_title", "seo_description"],
      { fillMissing: false },
    );
    for (const [loc, t] of vals) {
      const own = trs.find((x) => x["locale"] === loc);
      const ownSlug = str(own?.["slug"]);
      const sections = Array.isArray(own?.["sections"])
        ? own?.["sections"]
        : Array.isArray(p["sections"])
          ? p["sections"]
          : [];
      pageTrRows.push({
        page_id: id,
        locale: loc,
        title: t["title"] ?? String(p["title"] ?? baseSlug),
        slug: validSlug(ownSlug) ? ownSlug : baseSlug,
        excerpt: t["excerpt"],
        body: t["body"],
        sections: tx.json(sections as never),
        seo_title: t["seo_title"],
        seo_description: t["seo_description"],
      });
    }
  }
  await insert(tx, "pages", pageRows);
  await insert(tx, "page_translations", pageTrRows);
  count("Sayfa", pages.length, pageRows.length);

  /* ── SSS ── */
  const faqs = await legacy<Row[]>`select * from faqs order by sort_order`;
  const faqTr = await groupBy("faq_translations", "faq_id");
  const faqRows: Row[] = [];
  const faqTrRows: Row[] = [];
  for (const f of faqs) {
    const id = String(f["id"]);
    faqRows.push({
      id,
      is_active: f["is_active"] === true,
      sort_order: Number(f["sort_order"] ?? 0),
      created_at: f["created_at"],
    });
    for (const [loc, t] of pickLocales(f, faqTr.get(id) ?? [], ["question", "answer"], {
      fillMissing: false,
    })) {
      if (t["question"] && t["answer"])
        faqTrRows.push({ faq_id: id, locale: loc, question: t["question"], answer: t["answer"] });
    }
  }
  await insert(tx, "faqs", faqRows);
  await insert(tx, "faq_translations", faqTrRows);
  count("SSS", faqs.length, faqRows.length);

  /* ── Menü ── */
  const menu = await legacy<Row[]>`select * from menu order by parent_id nulls first, "order"`;
  const menuTr = await groupBy("menu_translations", "menu_id");
  const typeIds = new Set(types.map((t) => String(t["id"])));
  const regionIds = new Set(locations.map((l) => String(l["id"])));
  const menuRows: Row[] = [];
  const menuTrRows: Row[] = [];
  for (const m of menu) {
    const id = String(m["id"]);
    const src = String(m["source_type"]);
    const sourceId = str(m["source_id"]);
    const href = str(m["href"]);
    let sourceType = "custom";
    let ref: string | null = null;
    if (src === "category" && sourceId && typeIds.has(sourceId))
      [sourceType, ref] = ["villa_type", sourceId];
    else if (src === "region" && sourceId && regionIds.has(sourceId))
      [sourceType, ref] = ["region", sourceId];
    else if (href === "/blog") sourceType = "blog";
    else if (href && href !== "#" && href !== "/")
      note(
        `Menü "${String(m["name"])}": özel bağlantı "${href}" aynen taşındı; yeni site adresine göre panelden düzeltilmeli.`,
      );
    menuRows.push({
      id,
      parent_id: str(m["parent_id"]),
      source_type: sourceType,
      source_id: ref,
      href: sourceType === "custom" ? (href ?? "#") : null,
      is_active: m["is_active"] !== false,
      sort_order: Number(m["order"] ?? 0),
    });
    for (const [loc, t] of pickLocales(m, menuTr.get(id) ?? [], ["name"], { fillMissing: true }))
      menuTrRows.push({ menu_item_id: id, locale: loc, name: t["name"] ?? "—" });
  }
  await insert(tx, "menu_items", menuRows);
  await insert(tx, "menu_item_translations", menuTrRows);
  count("Menü öğesi", menu.length, menuRows.length);

  /* ── Ana sayfa ve indirim koleksiyonları ── */
  const villaIds = new Set(villas.map((v) => String(v["id"])));
  const hc = (await legacy<Row[]>`select * from homepage_collections`).filter((c) =>
    villaIds.has(String(c["villa_id"])),
  );
  await insert(
    tx,
    "homepage_collections",
    hc.map((c) => ({
      id: c["id"],
      villa_id: c["villa_id"],
      is_active: c["is_active"] === true,
      sort_order: Number(c["sort_order"] ?? 0),
      created_at: c["created_at"],
    })),
  );
  await insert(
    tx,
    "homepage_collection_translations",
    hc
      .filter((c) => str(c["custom_title"]))
      .map((c) => ({
        collection_id: c["id"],
        locale: SOURCE_LOCALE,
        custom_title: str(c["custom_title"]),
      })),
  );
  count("Ana sayfa koleksiyonu", hc.length, hc.length);
  const dc = (await legacy<Row[]>`select * from discount_collections`).filter((c) =>
    villaIds.has(String(c["villa_id"])),
  );
  await insert(
    tx,
    "discount_collections",
    dc.map((c) => ({
      id: c["id"],
      villa_id: c["villa_id"],
      is_active: c["is_active"] === true,
      sort_order: Number(c["sort_order"] ?? 0),
      created_at: c["created_at"],
    })),
  );
  await insert(
    tx,
    "discount_collection_translations",
    dc
      .filter((c) => str(c["custom_title"]))
      .map((c) => ({
        collection_id: c["id"],
        locale: SOURCE_LOCALE,
        custom_title: str(c["custom_title"]),
      })),
  );
  count("Kısa konaklama koleksiyonu", dc.length, dc.length);

  /* ── Ödeme yöntemleri ve hesaplar ── */
  const pms = await legacy<Row[]>`select * from payment_methods order by created_at`;
  const pmTr = await groupBy("payment_method_translations", "payment_method_id");
  const pmRows: Row[] = [];
  const pmTrRows: Row[] = [];
  for (const [i, p] of pms.entries()) {
    const id = String(p["id"]);
    const name = String(p["name"] ?? "");
    const type = /western/i.test(name)
      ? "western_union"
      : ["credit_card", "bank_transfer", "western_union", "cash"].includes(String(p["type"]))
        ? String(p["type"])
        : "bank_transfer";
    if (type !== p["type"])
      note(`Ödeme yöntemi "${name}": türü "${String(p["type"])}" → "${type}" olarak düzeltildi.`);
    pmRows.push({
      id,
      type,
      is_active: p["is_active"] !== false,
      sort_order: i,
      created_at: p["created_at"] ?? new Date(),
    });
    for (const [loc, t] of pickLocales(p, pmTr.get(id) ?? [], ["name"], { fillMissing: true }))
      pmTrRows.push({ payment_method_id: id, locale: loc, name: t["name"] ?? name });
  }
  await insert(tx, "payment_methods", pmRows);
  await insert(tx, "payment_method_translations", pmTrRows);
  count("Ödeme yöntemi", pms.length, pmRows.length);
  const bankPm = pmRows.find((p) => p["type"] === "bank_transfer")?.["id"] ?? null;
  const accounts = await legacy<Row[]>`select * from payment_accounts order by created_at`;
  await insert(
    tx,
    "bank_accounts",
    accounts.map((a, i) => ({
      id: a["id"],
      payment_method_id: bankPm,
      bank_name: a["bank_name"],
      account_holder: a["account_holder"],
      iban: String(a["iban"]).replace(/\s+/g, "").toUpperCase(),
      currency: str(a["currency"]) ?? "TRY",
      notes:
        [
          str(a["branch_name"]) && `Şube: ${str(a["branch_name"])}`,
          str(a["branch_code"]) && `Şube kodu: ${str(a["branch_code"])}`,
          str(a["swift_code"]) && `SWIFT: ${str(a["swift_code"])}`,
        ]
          .filter(Boolean)
          .join(" · ") || null,
      is_active: a["is_active"] !== false,
      sort_order: i,
      created_at: a["created_at"] ?? new Date(),
    })),
  );
  count("Banka hesabı", accounts.length, accounts.length);
  const wu = await legacy<Row[]>`select * from western_union_accounts`;
  await insert(
    tx,
    "western_union_accounts",
    wu.map((w) => ({
      id: w["id"],
      recipient_name: w["recipient_name"],
      country: w["country"],
      city: w["city"],
      phone: w["phone"],
      instructions: w["instructions"],
      is_active: w["is_active"] !== false,
      created_at: w["created_at"],
    })),
  );
  count("Western Union hesabı", wu.length, wu.length);

  /* ── Kurlar (eski: elle/otomatik ayrımı yok → TCMB kaynaklı kabul; ilk TCMB işi günceller) ── */
  const rates = await legacy<Row[]>`select * from exchange_rates`;
  for (const r of rates) {
    const code = String(r["code"]).toUpperCase();
    if (code === "TRY") continue;
    await tx`insert into exchange_rates (currency, rate, source, fetched_at, tcmb_rate, tcmb_fetched_at)
             values (${code}, ${String(r["rate"])}, 'tcmb', ${(r["updated_at"] ?? r["created_at"]) as Date}, ${String(r["rate"])}, ${(r["updated_at"] ?? r["created_at"]) as Date})
             on conflict (currency) do update set rate = excluded.rate, source = excluded.source, fetched_at = excluded.fetched_at, tcmb_rate = excluded.tcmb_rate, tcmb_fetched_at = excluded.tcmb_fetched_at`;
  }
  count(
    "Döviz kuru",
    rates.length,
    rates.filter((r) => String(r["code"]).toUpperCase() !== "TRY").length,
  );

  /* ── İletişim mesajları, teklif talepleri ── */
  const msgs = await legacy<Row[]>`select * from contact_messages`;
  await insert(
    tx,
    "contact_messages",
    msgs.map((m) => ({
      id: m["id"],
      full_name: m["full_name"],
      email: m["email"],
      phone: m["phone"],
      message: m["message"],
      source_page: m["source_page"],
      is_read: m["is_read"] === true,
      archived_at: m["archived_at"],
      created_at: m["created_at"],
    })),
  );
  count("İletişim mesajı", msgs.length, msgs.length);
  const offers = await legacy<Row[]>`select * from offer_requests`;
  if (offers.length)
    throw new Error("Teklif talebi taşıması henüz yok; eski sistemde kayıt var. Durduruldu.");
  count("Teklif talebi", 0, 0);

  /* ── Paylaşılan listeler (token yeni sistemde SHA-256 ile saklanır; eski bağlantılar çalışmaya devam eder) ── */
  const favs = await legacy<Row[]>`select * from shared_favorite_lists`;
  const favRows = favs
    .map((f): Row & { villa_ids: string[] } => ({
      ...f,
      villa_ids: uuidArray(f["villa_ids"])
        .filter((x) => villaIds.has(x))
        .slice(0, 100),
    }))
    .filter((f) => f.villa_ids.length > 0)
    .map((f) => ({
      id: f["id"],
      token: sha256(String(f["token"])),
      villa_ids: f.villa_ids,
      expires_at: f["expires_at"],
      created_at: f["created_at"],
    }));
  await insert(tx, "shared_favorite_lists", favRows);
  count("Paylaşılan favori listesi", favs.length, favRows.length);
  const svl = await legacy<Row[]>`select * from shared_villa_lists`;
  const svlRows = svl
    .map((s): Row & { villa_ids: string[] } => ({
      ...s,
      villa_ids: uuidArray(s["villa_ids"])
        .filter((x) => villaIds.has(x))
        .slice(0, 200),
    }))
    .filter((s) => s.villa_ids.length > 0)
    .map((s) => ({
      id: s["id"],
      token_hash: sha256(String(s["token"])),
      title: s["title"],
      note: s["note"],
      villa_ids: s.villa_ids,
      search_params: s["search_params"] ? tx.json(s["search_params"] as never) : null,
      expires_at: s["expires_at"],
      revoked_at: s["revoked_at"],
      created_at: s["created_at"],
    }));
  await insert(tx, "shared_villa_lists", svlRows);
  count("Paylaşım listesi (müşteriye)", svl.length, svlRows.length);

  /* ── Site ayarları ve popup ── */
  const [s] = await legacy<Row[]>`select * from settings limit 1`;
  if (s) {
    const sTr = await legacy<Row[]>`select * from settings_translations`;
    const pageBySlug = new Map(pages.map((p) => [String(p["slug"]), String(p["id"])]));
    const gtm = str(s["gtm_container_id"]);
    const pos = String(s["watermark_position"] ?? "");
    await tx`update site_settings set
      site_name = ${str(s["site_name"])},
      contact_email = ${str(s["email"])}, contact_phone = ${str(s["phone"])}, contact_address = ${str(s["address"])},
      mail_from_address = ${str(s["mail_from"])}, mail_from_name = ${str(s["mail_from_name"])},
      default_locale = ${str(s["public_default_locale"]) ?? SOURCE_LOCALE},
      multilingual_enabled = ${s["multilingual_enabled"] === true},
      prepayment_rate_bp = ${Math.min(10000, Math.max(1, Math.round(Number(s["prepayment_rate"] ?? 20) * 100)))},
      orphan_gap_rule_enabled = ${s["orphan_gap_rule_enabled"] !== false},
      hero_enabled = ${s["hero_enabled"] !== false},
      hero_overlay_opacity = ${s["hero_overlay_opacity"] === null ? null : Math.min(1, Math.max(0, Number(s["hero_overlay_opacity"]) / 100))},
      hero_primary_cta_href = ${str(s["hero_primary_cta_href"])}, hero_secondary_cta_href = ${str(s["hero_secondary_cta_href"])},
      watermark_enabled = ${s["watermark_enabled"] === true},
      watermark_opacity = ${s["watermark_opacity"] === null ? null : Math.min(1, Math.max(0, Number(s["watermark_opacity"])))},
      watermark_position = ${["top-left", "top-right", "bottom-left", "bottom-right", "center"].includes(pos) ? pos : "center"},
      watermark_size_percent = ${s["watermark_size"] === null ? null : Math.min(100, Math.max(1, Math.round(Number(s["watermark_size"]))))},
      gtm_container_id = ${gtm && /^GTM-[A-Z0-9]{4,15}$/.test(gtm) ? gtm : null},
      privacy_page_id = ${pageBySlug.get("kvkk-ve-gizlilik-politikasi") ?? null},
      terms_page_id = ${pageBySlug.get("rezervasyon-ve-iptal-kosullari") ?? null},
      cookie_page_id = ${pageBySlug.get("cerez-politikasi") ?? null},
      updated_at = now()
      where id = 1`;
    const fields = [
      "hero_title",
      "hero_subtitle",
      "hero_badge_text",
      "hero_primary_cta_text",
      "hero_secondary_cta_text",
      "footer_copyright",
      "business_hours",
      "default_meta_title",
      "default_meta_description",
    ];
    for (const [loc, t] of pickLocales(s, sTr, fields, { fillMissing: false })) {
      await tx`insert into site_settings_translations ${tx({ settings_id: 1, locale: loc, ...t } as never)}
               on conflict (settings_id, locale) do update set ${tx(t as never, ...fields)}`;
    }
    for (const k of [
      "instagram",
      "facebook",
      "youtube",
      "tiktok",
      "whatsapp_link",
      "custom_head_scripts",
      "analytics_script",
      "google_site_verification",
      "business_hours",
    ]) {
      if (str(s[k]) && k !== "business_hours")
        note(
          `Site ayarı "${k}" yeni sistemde karşılığı olmadığı için taşınmadı (değer: ${String(s[k]).slice(0, 60)}).`,
        );
    }
    note(
      "Site logosu, alt bilgi logosu, favicon, vitrin ve sayfa başlığı görselleri görsel taşıma adımında yüklenecek.",
    );
  }
  const [popup] = await legacy<Row[]>`select * from site_popup where id = 1`;
  if (popup) {
    const scope = popup["display_scope"] === "all" ? "all" : "home";
    const dismiss = ["session", "day", "week", "forever"].includes(
      String(popup["dismiss_duration"]),
    )
      ? String(popup["dismiss_duration"])
      : "session";
    await tx`insert into site_popup (id, is_enabled, display_scope, dismiss_duration, show_button, button_url, starts_at, ends_at)
             values (1, ${popup["is_enabled"] === true}, ${scope}, ${dismiss}, ${popup["show_button"] !== false}, ${str(popup["button_url"])}, ${popup["starts_at"] as Date | null}, ${popup["ends_at"] as Date | null})
             on conflict (id) do update set is_enabled = excluded.is_enabled, display_scope = excluded.display_scope, dismiss_duration = excluded.dismiss_duration, show_button = excluded.show_button, button_url = excluded.button_url, starts_at = excluded.starts_at, ends_at = excluded.ends_at`;
    const pTr = await legacy<Row[]>`select * from site_popup_translations`;
    for (const [loc, t] of pickLocales(
      popup,
      pTr,
      ["title", "description", "highlight_text", "button_text"],
      { fillMissing: false },
    )) {
      const own = pTr.find((x) => x["locale"] === loc);
      const stats = Array.isArray(own?.["stats"])
        ? own?.["stats"]
        : Array.isArray(popup["stats"])
          ? popup["stats"]
          : [];
      await tx`insert into site_popup_translations ${tx({ popup_id: 1, locale: loc, title: t["title"]?.slice(0, 120) ?? null, description: t["description"]?.slice(0, 600) ?? null, highlight_text: t["highlight_text"], button_text: t["button_text"], stats: tx.json(stats as never) } as never)}`;
    }
    count("Popup", 1, 1);
  }

  /* ── Bilinçli olarak taşınmayanlar ── */
  note(
    "Yönetici hesapları taşınmadı: yeni sistemde 2 adımlı doğrulama zorunlu ve şifre biçimi farklı; yöneticiler yeniden davet edilir.",
  );
  note(
    "Oturumlar, eski denetim kayıtları, mail kayıtları, KTB lisans kontrol geçmişi, kısa boşluk önbelleği ve eski Supabase (auth/storage) tabloları taşınmadı.",
  );

  /* ── Doğrulama: hedefteki sayılar ── */
  const verify = async (label: string, q: string, expected: number) => {
    const [r] = await tx.unsafe<{ n: number }[]>(q);
    if ((r?.n ?? -1) !== expected)
      throw new Error(`Doğrulama başarısız: ${label} hedefte ${r?.n}, beklenen ${expected}.`);
  };
  await verify("villa", "select count(*)::int n from villas", villaRows.length);
  await verify(
    "villa de çevirisi",
    "select count(*)::int n from villa_translations where locale = 'de'",
    villaRows.length,
  );
  await verify("bölge", "select count(*)::int n from regions", regionRows.length);
  await verify("fiyat", "select count(*)::int n from villa_prices", priceRows.length);
  await verify(
    "fiyat toplamı",
    `select count(*)::int n from villa_prices where nightly_minor > 0`,
    priceRows.filter((p) => Number(p["nightly_minor"]) > 0).length,
  );
}

/* ───────────── giriş ───────────── */

async function main() {
  const [ro] = await legacy<{ transaction_read_only: string }[]>`show transaction_read_only`;
  if (ro?.transaction_read_only !== "on")
    throw new Error("Eski veritabanı oturumu salt-okunur açılamadı; güvenlik için durduruldu.");
  const [legacyName] = await legacy<{ db: string }[]>`select current_database() as db`;
  const [targetName] = await target<{ db: string }[]>`select current_database() as db`;
  out(
    `Kaynak (salt-okunur): ${legacyName?.db}  →  Hedef: ${targetName?.db}  [${APPLY ? "KALICI" : "DENEME — sonda geri alınır"}]`,
  );
  await assertEmptyTarget();

  const ROLLBACK = new Error("__dry_run_rollback__");
  try {
    await target.begin(async (tx) => {
      await run(tx);
      if (!APPLY) throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) throw e;
  }

  out("\n=== Sayılar (eski → yeni) ===");
  for (const [k, v] of report.counts)
    out(`${k.padEnd(32)} ${String(v.legacy).padStart(6)} → ${String(v.imported).padStart(6)}`);
  out(`\n=== Atlananlar / düzeltilenler (${report.skipped.length}) ===`);
  for (const s of report.skipped) out(`- ${s}`);
  out(`\n=== Notlar (${report.notes.length}) ===`);
  for (const s of [...new Set(report.notes)]) out(`- ${s}`);
  out(
    APPLY
      ? "\nTAMAM: veriler kalıcı olarak yazıldı."
      : "\nDENEME TAMAM: hiçbir şey yazılmadı (geri alındı). Kalıcı yazmak için --apply.",
  );
}

main()
  .catch((e: unknown) => {
    console.error(`\nHATA: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await legacy.end();
    await target.end();
  });
