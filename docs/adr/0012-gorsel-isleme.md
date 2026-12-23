# 0012 — Görsel yükleme ve işleme

**Durum:** Kabul · **Tarih:** 2026-11-20

## Bağlam

Eski sistemde görsel tarayıcıda WebP'ye çevriliyor, sunucu dosyanın gerçekten görsel olduğunu doğrulamıyor,
tek boyut (1920 px) üretiliyor ve fotoğraflardaki meta veri (GPS konumu dahil) korunabiliyordu. Silinen
görsellerin dosyaları depoda kalabiliyordu.

## Karar

- **İki kova:** `private` (ham yüklemeler, doğrulanmış orijinaller) ve `public` (işlenmiş WebP, CDN). Doğrulanmamış
  dosya hiçbir zaman herkese açık adresten sunulmaz.
- **Doğrudan yükleme:** API, özel kovaya 10 dakikalık imzalı PUT bağlantısı verir; içerik tipi ve **boyut imzaya
  dahildir**. Dosya API'den geçmez. Depo anahtarlarını her zaman sunucu üretir.
- **Sunucu işleme (sharp/libvips):** biçim içerikten okunur (JPEG, PNG, WebP, AVIF); en az 600 px, en fazla
  12.000 px ve 100 MP; EXIF yönü uygulanır, **tüm meta veri silinir**; 2048/1280/800/400 genişliklerinde WebP
  (kalite 82, büyütme yok); site ayarlarında açıksa filigran. Aynı anda en fazla 2 görsel işlenir.
- **Yaşam döngüsü:** `pending → ready | failed`. Yalnız `ready` görsel kapak olabilir (CHECK) ve sitede görünür;
  ilk hazır görsel otomatik kapak olur; kapak silinirse sıradaki olur. Yayındaki villanın son görseli silinemez.
- **SEO dosya adı:** villa slug'ı + sıra (`kalkan-deniz-villasi-0003-800.webp`; eski sistemden korundu).
  Alt metin dil bazında (`villa_image_translations`).
- **Silme bütünlüğü:** görsel kaydı silinince (tek tek veya villa ile) bir trigger tüm dosya anahtarlarını aynı
  transaction'da `storage_deletions` kuyruğuna yazar; API commit sonrası kuyruğu boşaltır, başarısızlar kuyrukta
  kalır ve temizlik işi (Faz 6) tekrar dener. Yetim dosya veya dosyası olmayan kayıt oluşmaz.
- **Sınırlar:** dosya ≤ 25 MB, villa başına ≤ 80 görsel (aynı anda başlatılan yüklemeler villa satırı kilidiyle sıralanır).

## Sonuçlar

- R2 kovasında CORS: yalnız admin origin'inden `PUT` (bkz. güvenlik ve deployment belgesi).
- Özel kovada `uploads/` önekine 1 günlük yaşam döngüsü kuralı: tamamlanmayan yüklemeler kendiliğinden silinir;
  bekleyen (`pending`) kayıtları temizlik işi siler (Faz 6).
- İşleme API sürecinde yapılır; yük artarsa ayrı bir işçiye taşınabilir (sözleşme değişmez).

## Ek (Faz 8.4 doğrulaması): Yerel geliştirme dosya deposu (`STORAGE_DRIVER=local`)

**Sorun.** Yerelde `STORAGE_DRIVER=memory` ile imzalı yükleme adresi `memory://…` dönüyordu; tarayıcı bu adrese
gönderemediği için ("Failed to fetch") görsel yüklenmiyor, bekleyen kayıt kalıyor ve villa "Hazır görsel yok"
eksiğiyle sessizce taslakta kalıyordu. Bellek deposu API yeniden başlayınca da boşalıyordu.

**Karar.**

- Aynı `ObjectStorage` sözleşmesiyle üçüncü sürücü: `LocalStorage` (yalnız geliştirme; `NODE_ENV=production`'da
  açılış reddedilir — üretimde yalnız R2). R2 değişkenleri yerelde gerekmez.
- Klasör yapısı `var/storage/{private,public}/<anahtar>` (git dışı). İçerik tipi `<dosya>.meta.json` yan
  dosyasında; yazım geçici dosya + `rename` ile atomik.
- Tarayıcı yüklemesi R2 modelinin karşılığıdır: API kısa ömürlü (10 dk) HMAC-SHA256 imzalı bir belirteç üretir
  (kova + anahtar + içerik tipi + boyut + son geçerlilik; anahtar `DATA_ENCRYPTION_KEY`'den HKDF ile türetilir).
  PUT, admin'in aynı-origin `/api` köprüsünden `API /local-storage/upload/:token`'a gider (CORS gerekmez).
  Tip/boyut imzadakiyle birebir aynı olmalı; belirteç **yalnız kapalı kovaya** yazabilir; bozuk/süresi geçmiş → 403.
- Açık kova `API /local-storage/public/*` ile, site tarafında `/media/*` köprüsünden aynı origin'den sunulur
  (site CSP'si `img-src 'self'` gevşetilmez; `nosniff`, `default-src 'none'`). **Kapalı kovayı okuyan bir uç
  yoktur**; `..`, mutlak yol, biçimsiz anahtar, `.meta.json`/`.tmp` yardımcı dosyaları reddedilir (404).
- Bu uçlar yalnız local sürücüde bağlanır; R2/memory'de yoktur (404).
- `memory` sürücüsü (otomatik testler) geliştirme sunucusunda `browserUploads=false` ile açılır: yükleme
  başlatma isteği yarım kayıt oluşturmadan açıklayıcı 409 döner.
- WebP işleme, boyutlar, sıralama, kapak, silme kuyruğu değişmedi (aynı sözleşme).

**Admin.** Depoya gönderilemeyen dosya için anlaşılır hata ("Görsel yüklenmedi…") ve hazır görsel yoksa villanın
yayına alınamayıp taslakta kalacağı açıkça yazılır. Taslak villa her sekmede eksikleriyle belirtilir; kaydetme
bildirimi de taslak durumunu söyler. Yükleme bağlantısının süresi (+1 dk) geçmiş tamamlanmamış kayıtlar API'de
`uploadAbandoned` olarak işaretlenir ve "Yarım kalmış yükleme" diye gösterilir. **Otomatik silinmez**; admin "Sil"
ile kaldırır (otomatik temizlik ayrı bir karar olarak sonraya bırakıldı).
