import { z } from "zod";

/**
 * PUBLIC VİLLA ARAMASI (Faz 8.2) — `GET /public/v1/search/:locale?…` sorgu dizesi.
 *
 * Arama adresi paylaşılır, elle düzenlenir ve arama motorlarınca taranır; bu yüzden geçersiz bir parametre
 * 400 hatası değil, **yok sayılan** filtredir (`.catch`). API uygulanan ölçütleri yanıtta geri döner; arayüz
 * yalnız onları gösterir. Tarihlerin iş kuralı denetimi (geçmiş, azami gece) API'de domain politikasıyla yapılır.
 */
const optional = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);
const SLUG = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .max(160);
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const UUID = z.uuid();
const flag = z
  .enum(["1", "true", "on"])
  .transform(() => true as const)
  .optional()
  .catch(undefined);

export const SEARCH_SORT_VALUES = [
  "recommended",
  "price_asc",
  "price_desc",
  "capacity_asc",
  "capacity_desc",
] as const;
/** Sayfa başına villa: izinli değerler; varsayılan adreste yazılmaz. */
export const SEARCH_PAGE_SIZES = [12, 30, 50, 100] as const;
export const SEARCH_PER_PAGE = 12;

export const PublicSearchQuerySchema = z.object({
  checkIn: optional(DATE),
  checkOut: optional(DATE),
  guests: optional(z.coerce.number().int().min(1).max(50)),
  /** Toplam kişinin kaçı çocuk (bilgi; kapasite `guests` ile denetlenir). Formda yetişkin/çocuk ayrı seçilir. */
  children: optional(z.coerce.number().int().min(0).max(49)),
  /** Esnek tarih: aynı gece sayısıyla 3 gün önce/sonra başlayan uygun konaklamalar da gösterilir. */
  flex: flag,
  bedrooms: optional(z.coerce.number().int().min(1).max(20)),
  /** Virgülle ayrılmış bölge slug'ları (çoklu seçim); herhangi birinde (alt bölgeler dahil) olan villalar. */
  region: z
    .string()
    .max(2000)
    .optional()
    .catch(undefined)
    .transform((v) =>
      [...new Set((v ?? "").split(",").filter((x) => SLUG.safeParse(x).success))].slice(0, 10),
    ),
  /** Virgülle ayrılmış villa tipi slug'ları (çoklu seçim); tiplerden herhangi birine sahip villalar. */
  type: z
    .string()
    .max(2000)
    .optional()
    .catch(undefined)
    .transform((v) =>
      [...new Set((v ?? "").split(",").filter((x) => SLUG.safeParse(x).success))].slice(0, 10),
    ),
  /** Virgülle ayrılmış özellik kimlikleri; hepsine sahip villalar. Geçersiz kimlikler atılır. */
  features: z
    .string()
    .max(400)
    .optional()
    .catch(undefined)
    .transform((v) =>
      [...new Set((v ?? "").split(",").filter((x) => UUID.safeParse(x).success))].slice(0, 10),
    ),
  heatedPool: flag,
  childPool: flag,
  indoorPool: flag,
  shelteredPool: flag,
  /** Gecelik TRY (tam lira). */
  priceMin: optional(z.coerce.number().int().min(0).max(10_000_000)),
  priceMax: optional(z.coerce.number().int().min(0).max(10_000_000)),
  sort: z.enum(SEARCH_SORT_VALUES).default("recommended").catch("recommended"),
  page: z.coerce.number().int().min(1).max(500).default(1).catch(1),
  pageSize: z.coerce
    .number()
    .int()
    .refine((n) => (SEARCH_PAGE_SIZES as readonly number[]).includes(n))
    .default(SEARCH_PER_PAGE)
    .catch(SEARCH_PER_PAGE),
});
export type PublicSearchQuery = z.infer<typeof PublicSearchQuerySchema>;

/** Kısa süreli tarihler (`GET /public/v1/short-stays/:locale`): ay + gece sayısı ve arama sayfasıyla aynı süzgeçler. */
export const PublicShortStaysQuerySchema = PublicSearchQuerySchema.pick({
  region: true,
  type: true,
  guests: true,
  page: true,
}).extend({
  /** 1–12; yılı sunucu bulur (bugünden sonraki ilk o ay). */
  month: optional(z.coerce.number().int().min(1).max(12)),
  nights: optional(z.coerce.number().int().min(2).max(6)),
});
export type PublicShortStaysQuery = z.infer<typeof PublicShortStaysQuerySchema>;
