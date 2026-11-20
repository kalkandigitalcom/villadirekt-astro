import { mailOutbox } from "@villa/db/schema";
import type { Tx } from "../http/db.ts";

/**
 * Kimlik e-postaları outbox'a, iş akışıyla AYNI transaction'da yazılır (iş başarısızsa mail de yok;
 * mail servisi çökse mail kaybolmaz). Gönderim döngüsü Faz 5'te; gönderilen satırın bağlantı
 * içeren `payload`'ı gönderimden sonra temizlenir.
 */
export type AuthMailTemplate =
  | "auth.invite"
  | "auth.password_reset"
  | "auth.password_reset_super_admin_denied"
  | "auth.password_changed"
  | "auth.mfa_reset";

export async function enqueueAuthMail(
  tx: Tx,
  input: {
    template: AuthMailTemplate;
    to: string;
    userId: string;
    payload: Record<string, unknown>;
  },
) {
  await tx.insert(mailOutbox).values({
    template: input.template,
    toEmail: input.to,
    locale: "tr",
    payload: input.payload,
    entityType: "users",
    entityId: input.userId,
  });
}
