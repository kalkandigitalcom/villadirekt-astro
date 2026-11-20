import type { Database } from "@villa/db";
import { encryptionKeys } from "@villa/db/schema";
import { eq } from "drizzle-orm";
import type { DataCipher } from "./crypto.ts";

export class EncryptionKeyMismatch extends Error {
  override readonly name = "EncryptionKeyMismatch";
}

/**
 * Açılış kontrolü: ortamdaki her anahtarın parmak izi veritabanındakiyle aynı olmalı.
 * Yanlış/eksik anahtarla açılan API okunamayacak veri yazmaya başlamadan önce durur.
 * İlk kez görülen anahtar kimliği kaydedilir (aynı anda açılan iki sunucu da aynı sonuca varır).
 */
export async function verifyEncryptionKeys(db: Database, cipher: DataCipher): Promise<void> {
  for (const keyId of cipher.keyIds) {
    const fingerprint = cipher.fingerprint(keyId);
    await db.insert(encryptionKeys).values({ keyId, fingerprint }).onConflictDoNothing();
    const [row] = await db
      .select({ fingerprint: encryptionKeys.fingerprint })
      .from(encryptionKeys)
      .where(eq(encryptionKeys.keyId, keyId));
    if (row?.fingerprint !== fingerprint)
      throw new EncryptionKeyMismatch(
        `Şifreleme anahtarı uyuşmuyor (anahtar kimliği ${keyId}). API yanlış anahtarla başlatılamaz; ` +
          "docs/sifreleme-anahtari.md'deki kurtarma adımlarını izleyin.",
      );
  }
}
