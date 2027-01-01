import { z } from "zod";

/** WhatsApp gruplarından takvim kapatma: panel ve cihaz sözleşmeleri. */
const uuid = z.uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih seçin");

export const WhatsappDeviceSchema = z.object({
  name: z.string().trim().min(1).max(60),
  kind: z.enum(["mac", "phone"]).default("mac"),
});
export const WhatsappGroupSchema = z.object({ villaId: uuid.nullable() });
export const WhatsappPasteSchema = z.object({
  villaId: uuid,
  text: z.string().trim().min(1, "Mesajı yapıştırın").max(20_000),
});
export const WhatsappListQuerySchema = z.object({
  status: z.enum(["pending", "done", "ignored"]).default("pending"),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
/** Onay: kullanıcı mesajdan okunan tarihi ve işlemi değiştirebilir. */
export const WhatsappApplySchema = z.object({
  action: z.enum(["close", "open"]),
  firstNight: day,
  checkOut: day,
});
export const WhatsappApplyAllSchema = z.object({ ids: z.array(uuid).min(1).max(200) });

/** Cihazın gönderdiği paket. Kimlikler WhatsApp'ın kendi kimlikleridir. */
export const WhatsappSyncSchema = z.object({
  groups: z
    .array(
      z.object({
        id: z.string().regex(/^[\w.-]{5,80}@g\.us$/),
        name: z.string().max(200),
      }),
    )
    .max(500)
    .optional(),
  messages: z
    .array(
      z.object({
        id: z.string().min(1).max(200),
        groupId: z.string().max(100),
        sender: z.string().max(200).nullish(),
        text: z.string().max(4000),
        sentAt: z.iso.datetime(),
      }),
    )
    .max(50)
    .optional(),
});

export type WhatsappKindView = "close" | "open" | "option" | "unclear" | "ignore";
export type WhatsappStatus = "pending" | "applied" | "dismissed" | "undone" | "ignored";

export interface WhatsappRequestRow {
  id: string;
  villaId: string;
  villaTitle: string | null;
  groupName: string | null;
  sender: string | null;
  body: string;
  sentAt: string;
  kind: WhatsappKindView;
  status: WhatsappStatus;
  firstNight: string | null;
  checkOut: string | null;
  nights: number | null;
  /** Tarih açıkça yazılmış mı; değilse kullanıcı kontrol etmeli. */
  sure: boolean;
  /** Bekleyende takvimin bu tarihlerdeki hali. */
  calendar: "free" | "partly" | "closed" | "reservation" | null;
  /** "Geri al" takvimde bir şeyi değiştirir mi. */
  canUndo: boolean;
  /** Elle yapıştırıldı: silinebilir (gruptan geleni bilgisayar yeniden gönderir). */
  pasted: boolean;
  decidedAt: string | null;
  decidedBy: string | null;
}
export interface WhatsappList {
  items: WhatsappRequestRow[];
  total: number;
  counts: { pending: number; done: number; ignored: number };
}
export interface WhatsappSetup {
  devices: {
    id: string;
    name: string;
    kind: "mac" | "phone";
    lastSeenAt: string | null;
    online: boolean;
  }[];
  groups: {
    id: string;
    name: string;
    villaId: string | null;
    villaTitle: string | null;
    /** Grup adı bir villa adını içeriyorsa öneri. */
    suggestedVillaId: string | null;
  }[];
  /** Kayıtlı mesaj sayısı (temizleme düğmesi için). */
  messages: number;
}
