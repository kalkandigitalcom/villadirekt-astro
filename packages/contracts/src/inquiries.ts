import { z } from "zod";
import { CalendarDateSchema, CurrencySchema } from "./catalog.ts";

/** Teklif talepleri, iletişim mesajları ve misafirin rezervasyon kontrol sayfası (Faz 6). */
const text = (max: number) => z.string().trim().max(max).nullable().default(null);
const tokens = z.array(z.string().trim().min(1).max(80)).max(30).default([]);
const honeypot = z.string().max(0).optional();

export const OfferRequestSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(5).max(30),
  email: z.email().max(254).nullable().default(null),
  startDate: CalendarDateSchema.nullable().default(null),
  endDate: CalendarDateSchema.nullable().default(null),
  adults: z.number().int().min(1).max(100).default(1),
  children: z.number().int().min(0).max(100).default(0),
  travelGroup: text(80),
  budgetMin: z.number().int().min(0).max(100_000_000).nullable().default(null),
  budgetMax: z.number().int().min(0).max(100_000_000).nullable().default(null),
  budgetCurrency: CurrencySchema.default("TRY"),
  regionTokens: tokens,
  villaTypeTokens: tokens,
  featureTokens: tokens,
  note: text(2000),
  website: honeypot,
});

export const ContactMessageSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.email().max(254).nullable().default(null),
  phone: z.string().trim().min(5).max(30).nullable().default(null),
  message: z.string().trim().min(10).max(5000),
  sourcePage: text(300),
  website: honeypot,
});

export const ReservationCheckSchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{20,100}$/),
});

export const OfferStatusSchema = z.object({ status: z.enum(["pending", "contacted", "closed"]) });
export const MessageUpdateSchema = z.object({
  isRead: z.boolean().optional(),
  archived: z.boolean().optional(),
});
export const InquiryListQuerySchema = z.object({
  status: z.enum(["pending", "contacted", "closed"]).optional(),
  unread: z.enum(["true", "false"]).optional(),
  archived: z.enum(["true", "false"]).default("false"),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
