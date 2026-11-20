# 0004 — Yeni şema + ETL ile veritabanı geçişi

**Durum:** Yerini aldı: [0008](0008-bagimsiz-urun.md) · **Tarih:** 2026-11-20

> Veri taşıma kapsamdan çıkarıldı. Bu kayıt tarihçe için tutulur.

## Bağlam

Çekirdek tabloların tanımı repoda yok, migration'lar elle uygulanıyor, şema katman katman yamanmış.

## Karar

Eski veritabanı yerinde dönüştürülmez. Drizzle ile yeni şema tasarlanır; tekrar çalıştırılabilir
bir ETL aracı eski veriyi okuyup dönüştürerek yeni veritabanına yazar. Kayıt id'leri korunur.
Geçiş staging'de defalarca prova edilir, her provada doğrulama raporu alınır.
Ayrıntı: [veritabani-gecisi.md](../veritabani-gecisi.md).

## Sonuçlar

- Eski sistem geçiş boyunca dokunulmadan çalışır; geri dönüş proxy değişikliği kadar kolaydır.
- ETL aracı yazmak ve sürdürmek ek iştir (Faz 9).
- Canlı veritabanına salt okunur erişim gerekir.
