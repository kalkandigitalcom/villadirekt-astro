# 0009 — Hiyerarşik bölgeler (materialized path)

**Durum:** Kabul · **Tarih:** 2026-11-20

## Bağlam

Eski sistemde konum tek seviyeliydi. Yeni üründe bölgeler ağaçtır (Antalya › Kaş › Kalkan …) ve
üst bölge araması alt bölgelerdeki villaları da bulmalıdır. Admin bölgeleri taşıyabilir, alt bölge ekleyebilir.

## Karar

- `regions.parent_id` (kendine FK, `RESTRICT`) + trigger'ın yazdığı `path uuid[]` (kökten kendisine) ve `depth`.
- Alt ağaç sorgusu: `path @> ARRAY[:id]` (GIN indeksi). Özyinelemeli sorgu gerekmez.
- Derinlik sınırı: en fazla **6 seviye** (`depth` 0–5). Sınır kontrollü; gerekirse tek migration'la artırılır.
- Bütünlük veritabanında: döngü, sınır aşımı, yolun elle değiştirilmesi reddedilir; taşımada alt ağacın
  yolu aynı transaction'da yenilenir; ağaç değişiklikleri tek bir işlem kilidiyle sıralanır (eşzamanlı
  çapraz taşıma döngü üretemez).
- Çeviri: `region_translations (region_id, locale)`; ad ve SEO alanları dil bazında; **slug dil içinde düz ve
  benzersiz** (`/tr/bolge/kalkan`). Bölge taşındığında URL değişmez. Her bölgenin varsayılan dilde adı zorunludur.
- Aktif/pasif: pasif bölge ve tüm alt bölgeleri sitede filtre ve sayfa olarak görünmez (`regions_effective`);
  bu bölgelerdeki villalar villa yayın durumuna göre görünmeye devam eder (KRR-14).
- Silme: alt bölgesi veya villası olan bölge silinemez (önce taşınmalı); villa tek bir bölgeye bağlıdır
  (en özel bölge; genelde yaprak ama zorunlu değil).

## Değerlendirilen alternatifler

- **Yalnız `parent_id` + recursive CTE:** her aramada özyineleme; indekslenemez. Reddedildi.
- **`ltree`:** etiket kısıtları (uuid'ler için dönüştürme), ek eklenti. Avantajı küçük. Reddedildi.
- **Closure table:** taşıma maliyeti O(alt ağaç × derinlik) satır; ek tablo. Bu boyutta gereksiz.

## Sonuçlar

- Arama, menü ve SEO sayfaları tek indeksli sorguyla alt ağaca erişir.
- Taşıma işlemi alt ağaç boyutunda satır günceller (bölge sayısı yüzler mertebesinde; sorun değil).
- Bölge taşındığında arama önbelleği ve site haritası geçersiz kılınmalıdır (Faz 4).
