/** Sunucunun verdiği imzalı yükleme hedefi (R2 imzalı PUT veya yerel geliştirmede API'nin yerel deposu). */
export interface UploadTarget {
  url: string;
  method: string;
  headers: Record<string, string>;
}

/**
 * Dosyayı imzalı adrese gönderir. Hata asla sessiz kalmaz: tarayıcının "Failed to fetch" gibi anlaşılmaz
 * iletisi, ne olduğunu ve görselin YÜKLENMEDİĞİNİ söyleyen bir mesaja çevrilir.
 */
export async function putToStorage(target: UploadTarget, file: Blob): Promise<void> {
  let res: Response;
  try {
    res = await fetch(target.url, { method: target.method, headers: target.headers, body: file });
  } catch {
    throw new Error(
      "Dosya görsel deposuna gönderilemedi (depo adresine ulaşılamadı). Görsel yüklenmedi. " +
        "Yerel geliştirmede API'nin depo ayarını (STORAGE_DRIVER=local), üretimde depo (R2) erişim ayarlarını kontrol edin.",
    );
  }
  if (res.status === 403)
    throw new Error(
      "Depo yüklemeyi reddetti (bağlantının süresi dolmuş ya da dosya değişmiş olabilir). Görsel yüklenmedi; yeniden deneyin.",
    );
  if (!res.ok) throw new Error(`Depoya yüklenemedi (HTTP ${res.status}). Görsel yüklenmedi.`);
}
