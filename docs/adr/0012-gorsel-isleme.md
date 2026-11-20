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
