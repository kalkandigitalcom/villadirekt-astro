/** Entegrasyon ayarları (ortam değişkenlerinden; sırlar yalnız burada, veritabanında değil). */
export interface IntegrationConfig {
  /** Public sitenin origin'i (paylaşım/voucher bağlantıları). Yoksa bağlantı üretilmez. */
  publicSiteOrigin: string | null;
  /** API'nin internete açık origin'i (iCal dışa aktarma bağlantıları). */
  publicApiOrigin: string | null;
  mail: {
    /** Gönderen adres (site ayarı yoksa). */
    from: string | null;
    fromName: string | null;
    /** Yeni talep/mesaj bildirimlerinin gideceği adresler (yoksa site iletişim e-postası). */
    adminNotifyTo: string[];
  };
  /**
   * Paneldeki konum haritasının uydu katmanı (Esri World Imagery) için ArcGIS anahtarı. Tarayıcıya verilir
   * (anahtar ArcGIS'te panel adresine kısıtlanmalı). Yoksa harita yalnız OpenStreetMap ile çalışır.
   */
  mapSatelliteKey?: string | null;
  /** Fotoğraftan fiyat okuma (Google Gemini ücretsiz kota). Yalnız sunucuda kalır; yoksa özellik kapalı. */
  geminiKey?: string | null;
  /** Herkese açık Drive klasöründen fotoğraf aktarma. Yalnız sunucuda kalır; yoksa özellik çalışmaz. */
  driveKey?: string | null;
}

export const emptyIntegrations = (): IntegrationConfig => ({
  publicSiteOrigin: null,
  publicApiOrigin: null,
  mail: { from: null, fromName: null, adminNotifyTo: [] },
});
