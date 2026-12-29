import { z } from "zod";

/**
 * MİSAFİR YORUMLARI. Misafir villa sayfasındaki formdan yorum bırakır (onay bekler); yönetici onaylar,
 * yayından kaldırır, öne çıkarır (villa başına bir), düzenler veya siler. Yönetici geçmiş misafirlerin
 * yorumlarını elle de ekleyebilir. Yorum düz metindir.
 */
export const REVIEW_NAME_MIN = 2;
export const REVIEW_NAME_MAX = 80;
export const REVIEW_COMMENT_MIN = 10;
export const REVIEW_COMMENT_MAX = 1500;

const guestName = z.string().trim().min(REVIEW_NAME_MIN).max(REVIEW_NAME_MAX);
const rating = z.number().int().min(1).max(5);
// Satır sonları korunur; 3+ boş satır ikiye indirilir.
const comment = z
  .string()
  .trim()
  .transform((s) => s.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n"))
  .pipe(z.string().min(REVIEW_COMMENT_MIN).max(REVIEW_COMMENT_MAX));
const date = z.iso.date();

/** Sitedeki yorum formu. `website` bot tuzağıdır (insanlar görmez; doluysa kayıt yapılmaz). */
export const PublicReviewSchema = z.object({
  guestName,
  rating,
  comment,
  website: z.string().max(200).optional(),
});

/** Yönetici: yorum ekleme/düzenleme. */
export const ReviewSaveSchema = z.object({
  villaId: z.uuid(),
  guestName,
  rating,
  comment,
  stayDate: date.nullable().default(null),
  isApproved: z.boolean().default(true),
  isFeatured: z.boolean().default(false),
});

export const REVIEW_STATUSES = ["pending", "approved", "all"] as const;
export const ReviewListQuerySchema = z.object({
  status: z.enum(REVIEW_STATUSES).default("pending"),
  villaId: z.uuid().optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  offset: z.coerce.number().int().min(0).default(0),
});
