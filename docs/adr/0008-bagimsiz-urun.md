# 0008 — Bağımsız ürün; veri taşıma yok

**Durum:** Kabul · **Tarih:** 2026-11-20 · **Yerini aldığı:** [0004](0004-veritabani-gecisi.md)

## Bağlam

İlk planda eski veritabanı ETL ile yeni şemaya taşınacak, kayıt id'leri korunacaktı. Ürün sahibi
kararı: bu bir veri taşıma projesi değildir. Yeni sistem sıfırdan, kendi veri modeliyle kurulur;
içerik yayın öncesinde yeni admin panelinden girilir.

## Karar

- Eski veritabanına bağlanılmaz, döküm alınmaz, veri aktarılmaz. Eski id'ler, tablo adları ve
  eski kolon semantiği korunmaz; şema yalnız yeni ürünün ihtiyacına göre tasarlanır.
- Eski proje yalnız **iş kuralı referansı**dır: doğru kurallar korunur, yanlış/riskli olanlar
  düzeltilir, eksikler eklenir; farklar `domain-kurallari.md` ve iyileştirme envanterinde belgelenir.
- Kaldırılanlar: `apps/legacy-import` (ETL dönüşümleri), `tools/legacy/db` (şema envanteri ve
  karşılaştırma), `docs/veritabani-gecisi.md`, Faz 9 "Veri aktarımı".
- Yeniden kullanılanlar (değerlendirme sonucu):
  - YouTube video id ayrıştırıcı ve slug üretici → `@villa/domain/catalog` (admin girişinde lazım).
  - Fiyat eşdeğerlik aracı (`tools/legacy/price-parity`) ve sabit senaryoları → domain testlerinde kalır;
    eski motordan sonuç üretir, eskiye bağlantı veya yazma yapmaz.
  - Eski test envanteri ve Faz 1 karşılama listesi → iş kuralı izlenebilirliği için kalır.
- Rezervasyon kodunu her zaman veritabanı üretir (dışarıdan kod verme yolu "aktarım" içindi; kaldırıldı).

## Sonuçlar

- Şema eski kısıtlardan bağımsız: bölge ağacı, RBAC, tekil site ayarı gibi modeller doğrudan doğru kurulur.
- Yayın öncesi içerik girişi (villalar, bölgeler, fiyatlar) admin panelinden yapılır; toplu içe aktarım
  (CSV) gerekip gerekmediği açık karardır (KRR-18).
- Eski sistemdeki geçmiş rezervasyonlar yeni sistemde olmaz; gerekirse eski sistem salt okunur arşiv olarak tutulur.
