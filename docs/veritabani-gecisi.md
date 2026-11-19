# PostgreSQL Veritabanı Geçiş Stratejisi

## Özet karar

**Yeni şema + kontrollü veri aktarımı (ETL).** Eski veritabanı yerinde dönüştürülmez.
Yeni şema Drizzle ile sıfırdan tasarlanır; eski veriler tekrar çalıştırılabilir bir aktarım
aracıyla dönüştürülerek taşınır. Eski sistem, geçiş tamamlanana ve doğrulanana kadar canlı kalır.

### Neden yerinde dönüşüm değil?

- Çekirdek tabloların tanımı repoda yok; şemanın gerçek hali yalnız canlı veritabanında.
- 100+ elle uygulanmış migration, trigger katmanları, taslaklar ve kalıntılar (ör. `auth.uid()`) var.
- Yeni tasarım veri tiplerini değiştiriyor (para → kuruş, kapalı aralık → yarı açık aralık,
  dizi kolon → ilişki tablosu). Bunları canlı tabloda yapmak geri dönüşü zor işlemler gerektirir.
- Ayrı veritabanı, geçişin tekrar tekrar prova edilmesine ve **sıfır riskli geri dönüşe** izin verir.

## Adımlar

### 1. Eski şemanın kesin fotoğrafı (Faz 2 başlangıcı)

Canlı veritabanından **yalnız şema** dökümü alınır (veri değil):

```bash
pg_dump --schema-only --no-owner --no-privileges "$LEGACY_DATABASE_URL" > tools/legacy/legacy-schema.sql
```

Bu döküm için **salt okunur** bir veritabanı kullanıcısı açılmalıdır. Döküm repoya eklenir;
eski tablo/kolon/constraint/trigger listesi bu dosyadan çıkarılır ve yeni şemayla eşleme tablosu
(`tools/legacy/mapping.md`) hazırlanır. Ayrıca PostgreSQL sürümü not edilir (yeni ortam ≥ 17).

> Bu adım sizden bilgi gerektirir: canlı veritabanına salt okunur erişim veya şema dökümü.

### 2. Yeni şema tasarımı

İlkeler:

| Konu          | Karar                                                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Kimlikler     | `uuid`. Eski kayıtların id'leri **korunur** (URL'ler, token'lar, paylaşım linkleri bozulmasın). Yeni kayıtlar UUIDv7 (zaman sıralı).   |
| Para          | `bigint` kuruş (minor unit) + `char(3)` para birimi. Kur: `numeric(18,8)`.                                                             |
| Takvim günü   | `date`; konaklama ve tüm tarih aralıkları **yarı açık** `[başlangıç, bitiş)`. Eski kapalı aralıklar aktarımda `bitiş + 1 gün` yapılır. |
| Zaman damgası | `timestamptz`, UTC.                                                                                                                    |
| Durumlar      | PostgreSQL `enum` (ör. `reservation_status`).                                                                                          |
| Çeviriler     | Varlık başına `<varlık>_translations (entity_id, locale, …)`; `(entity_id, locale)` birincil anahtar. Varsayılan dil satırı zorunlu.   |
| Silme         | Yalnız iş ihtiyacı olan yerde soft delete (villa). Diğerleri gerçek silme + audit kaydı.                                               |
| İzinler       | `admin_user_permissions (user_id, permission)`; izin kataloğu kodda.                                                                   |
| Bütünlük      | Mümkün olan her kural veritabanında da: `CHECK`, `FOREIGN KEY`, `EXCLUDE`, `UNIQUE`.                                                   |

#### Doluluk modeli (en kritik değişiklik)

Eski: `reservations` + `manual_reservations` + `external_calendar_events`, iki EXCLUDE ve iki
trigger + advisory lock ile birbirine bağlı.

Yeni: tek **`villa_blocks`** tablosu.

```
villa_blocks
  id, villa_id, stay daterange [) , kind (reservation | owner | external | maintenance),
  reservation_id (kind = reservation ise), external_event_id (kind = external ise),
  is_blocking boolean, created_at …

  EXCLUDE USING gist (villa_id WITH =, stay WITH &&) WHERE (is_blocking AND kind <> 'external')
```

- Rezervasyon `pending`/`confirmed` olduğunda bloğu vardır; `rejected`/`cancelled` olunca blok kaldırılır
  (aynı transaction'da). Böylece "hangi durumlar takvimi kapatır" kuralı tek yerde yaşar.
- Harici takvim olayları birbirleriyle çakışabilir (aynı villa iki kanala listelenmiş olabilir),
  bu yüzden EXCLUDE dışında tutulur. Rezervasyon oluşturulurken servis, villa satırını
  `SELECT … FOR UPDATE` ile kilitler ve harici blokları da kontrol eder. Bu, eski trigger + advisory lock
  ikilisinin yaptığı işi tek ve okunabilir bir noktada yapar.
- Kesin tasarım Faz 2'de, eski 097/031 çakışma testlerinin karşılıkları yazılarak doğrulanır.

### 3. Migration yönetimi

- Şema değişikliği → `pnpm db:generate` → oluşan SQL gözden geçirilir → commit.
- Drizzle'ın ifade edemediği nesneler (EXCLUDE, trigger, `btree_gist`) özel SQL migration'larında.
- Deploy'da API başlamadan önce `pnpm db:migrate` çalışır; migration başarısızsa yeni sürüm açılmaz.
- Üretimde elle SQL çalıştırılmaz. Geri alınamaz değişiklikler (kolon silme) iki aşamada yapılır:
  önce kod kolonu kullanmayı bırakır, sonraki sürümde kolon silinir.

### 4. Veri aktarımı (ETL) — `tools/legacy/import`

- Eski veritabanından **okur**, dönüştürür, yeni veritabanına **yazar**. Eskiye asla yazmaz.
- Tablo tablo, bağımlılık sırasıyla: ayarlar → sınıflandırmalar → villa → fiyat/indirim → doluluk →
  rezervasyon → içerik → loglar (isteğe bağlı, son N ay).
- **Tekrar çalıştırılabilir (idempotent):** id'ler korunduğu için `upsert` ile çalışır; prova sayısı sınırsız.
- Dönüşüm kuralları birim testli saf fonksiyonlardır (ör. `closedRangeToHalfOpen`, `toMinorUnits`).
- Dönüştürülemeyen kayıt sessizce atlanmaz; rapora yazılır ve aktarım başarısız sayılır.

### 5. Doğrulama raporu (her provada)

| Kontrol             | Yöntem                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------ |
| Satır sayıları      | tablo bazında eski = yeni (+ bilinçli dışlananlar listesi)                                 |
| Para toplamları     | rezervasyon başına toplam, ön ödeme, alınan tutar: eski (2 hane yuvarlı) = yeni / 100      |
| Doluluk eşdeğerliği | her villa için sonraki 18 ayın dolu geceleri: eski 3 tablo birleşimi = yeni `villa_blocks` |
| Fiyat eşdeğerliği   | örnek villa × tarih aralığı matrisi: eski motorun sonucu = yeni motorun sonucu             |
| Çakışma             | yeni tabloda EXCLUDE ihlali yok; eski veride var olan çakışmalar rapora                    |
| Referans bütünlüğü  | tüm FK'lar geçerli, sahipsiz kayıt yok                                                     |
| URL eşdeğerliği     | eski sitemap'teki her URL yeni sistemde 200 veya 301 dönüyor                               |

### 6. Geçiş günü (cutover)

1. Son provadan sonra doğrulama raporu temiz.
2. Eski admin paneli **salt okunur** moda alınır (yeni rezervasyon talepleri kuyruğa/maile düşer).
3. Son aktarım çalışır (birkaç dakika), doğrulama raporu tekrar alınır.
4. DNS / proxy yeni sisteme çevrilir. Eski sistem kapatılmaz, salt okunur bekler.
5. Geri dönüş planı: proxy eski sisteme döndürülür. Geçiş penceresinde yeni sistemde oluşan
   kayıtlar raporlanır ve elle aktarılır.

Önerilen zaman: sezon dışı, hafta içi, düşük trafik saati.
