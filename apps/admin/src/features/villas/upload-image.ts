import { post } from "../../lib/api.ts";
import { putToStorage, type UploadTarget } from "../../lib/upload.ts";

/** Bir fotoğrafı depoya gönderir ve işletir: kayıt → imzalı adrese yükleme → sunucuda doğrulama ve boyutlar. */
export async function uploadImage(
  villaId: string,
  file: Blob,
  on: { onStored?: () => void; onLost?: (imageId: string) => void } = {},
): Promise<void> {
  const { imageId, upload } = await post<{ imageId: string; upload: UploadTarget }>(
    `/villas/${villaId}/images/uploads`,
    { contentType: file.type, byteSize: file.size },
  );
  try {
    await putToStorage(upload, file);
  } catch (err) {
    on.onLost?.(imageId);
    throw err;
  }
  on.onStored?.();
  await post(`/villas/${villaId}/images/${imageId}/complete`);
}
