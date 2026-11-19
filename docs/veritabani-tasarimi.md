# Veritabanı Tasarımı (Faz 2)

Yeni şemanın tek kaynağı `packages/db/src/schema` (Drizzle). Drizzle'ın ifade edemediği kurallar
`packages/db/migrations/0001_integrity_rules.sql` içinde, referans verisi `0002_reference_data.sql` içindedir.

> **Durum:** Tasarım eski projenin kaynak kodundan çıkarılan envantere dayanır
> (`tools/legacy/db/code-inventory.json`). Canlı şema dökümü geldiğinde bu belge ve şema
> dökümle uzlaştırılacak; aşağıda "dökümle doğrulanacak" işaretli maddeler o zaman kesinleşir.

## 1. Eski veritabanı envanteri (koddan)

| Ölçü                                           |                                                Değer |
| ---------------------------------------------- | ---------------------------------------------------: |
| SQL dosyası (aktif + arşiv + taslak)           |                                                  101 |
| Tablo                                          |                                                   68 |
| Tanımı depoda OLMAYAN çekirdek tablo           |                                                   22 |
| Index                                          |                                                   63 |
| Trigger                                        | 27 (+ dinamik SQL ile eklenenler, dökümde görülecek) |
| Fonksiyon                                      |                                            37 farklı |
| Uygulamanın doğrudan çağırdığı fonksiyon (RPC) |                                                   19 |
| Eklenti                                        |                              `btree_gist`, `pg_trgm` |

Envanterdeki kritik bulgular:

1. **Tanımsız çekirdek tablolar:** `villa`, `reservations`, `manual_reservations`, `villa_prices`, `settings`,
   `admin_users`, `pages`, `menu`, `faqs`, `payment_methods`, `payment_accounts`, `exchange_rates`,
   `villa_images`, `villa_locations`, `villa_types`, `villa_features`, `villa_reviews`, `villa_distances`
   ve dört ilişki tablosu yalnız canlı veritabanında tanımlı.
2. **Hiç tanımlanmamış tablo:** `mail_logs` kodda kullanılıyor; ne migration ne tip tanımı var.
3. **Kod ↔ tip kayması:** tip dosyası `villa_rules`, kod `rule_items` diyor.
4. **Dinamik SQL:** 102 (dil slug'ları), 105–107 (simetrik içerik + ayna trigger'ları) döngüyle birçok
   tabloya kolon/trigger ekliyor; ayrıntıları dökümde.
5. **Depoda olmayan trigger:** rezervasyon kodunu (`reservation_no`) üreten trigger.
6. **Yarım kalmış içerik geçişi:** TR içerik ana tablolarda, EN/DE çeviri tablolarında; `content_mirror_mode()`
   modu belirliyor. Aktarımda TR'nin hangi kaynaktan okunacağı bu moda bağlı (dökümle doğrulanacak).
7. `SECURITY DEFINER` fonksiyonlar ve `auth.uid()` kalıntısı (070).

## 2. Tasarım ilkeleri

| Konu                  | Karar                                                                                   | Neden                                        |
| --------------------- | --------------------------------------------------------------------------------------- | -------------------------------------------- |
| Kimlik                | `uuid`; eski id'ler aynen korunur                                                       | Kullanıcı şartı; URL ve bağlantılar bozulmaz |
| Para                  | `bigint` kuruş + `currency` enum                                                        | PRA-01                                       |
| Tarih aralığı         | `daterange` yarı açık; boş/sonsuz aralık CHECK ile yasak                                | TRH-03                                       |
| Çakışma               | `EXCLUDE USING gist` (fiyat, indirim, doluluk)                                          | FYT-06, DLL-02                               |
| Çeviri                | `<varlık>_translations (varlık_id, locale)` bileşik anahtar; `locale` → `locales(code)` | VRT-04/05                                    |
| Durum alanları        | PostgreSQL enum                                                                         | Geçersiz değer yazılamaz                     |
| `updated_at`          | Tüm tablolarda tek tip trigger                                                          | VRT-08                                       |
| Sırlar                | Veritabanında sır kolonu yok                                                            | GVN-04                                       |
| Kişisel/finansal veri | Kimlik no, mülk sahibi IBAN'ı, TOTP secret: uygulama seviyesinde şifreli (`bytea`)      | RZV-07                                       |
| Yetki                 | Uygulamada; DB'de DEFINER fonksiyon yok                                                 | VRT-07                                       |
| Silme                 | Villa: soft delete; rezervasyonu olan villa fiziksel silinemez (FK RESTRICT)            | Veri bütünlüğü                               |

## 3. Veritabanı seviyesinde garantiler

| #   | Garanti                                                                      | Mekanizma                                | Test                               |
| --- | ---------------------------------------------------------------------------- | ---------------------------------------- | ---------------------------------- |
| G1  | Aynı villada rezervasyon/sahip blokları çakışamaz (eşzamanlı istekler dahil) | `villa_blocks` EXCLUDE                   | `availability.integration.test.ts` |
| G2  | Rezervasyon/sahip bloğu aktif harici olayla çakışamaz                        | trigger + villa bazlı işlem kilidi       | aynı                               |
| G3  | Rezervasyon durumu/tarihi değişince takvim aynı transaction'da güncellenir   | `reservations_sync_block`                | aynı                               |
| G4  | Uygulama takvime sahte rezervasyon/harici blok yazamaz                       | `villa_blocks_guard` tutarlılık kontrolü | aynı                               |
| G5  | Fiyat ve indirim dönemleri çakışamaz                                         | EXCLUDE                                  | `schema.integration.test.ts`       |
| G6  | İzinsiz durum geçişi yapılamaz; onay için ödeme şart                         | trigger + CHECK                          | `availability.integration.test.ts` |
| G7  | Durum geçmişi her değişiklikte, işlemi yapanla kaydedilir                    | trigger (`app.actor_id`)                 | aynı                               |
| G8  | Rezervasyon kodu benzersiz, yıl bazlı sıralı                                 | trigger + sayaç tablosu                  | aynı                               |
| G9  | Varsayılan dil kapatılamaz/silinemez; yalnız aktif dil varsayılan olur       | trigger                                  | `schema.integration.test.ts`       |
| G10 | Denetim kaydı değiştirilemez                                                 | trigger                                  | aynı                               |
| G11 | Sistem parametreleri sınırlı (azami gece 1–365, oranlar)                     | CHECK                                    | aynı                               |

## 4. Eski → yeni tablo eşlemesi

| Eski tablo                                                | Yeni tablo                                                                                                                         | Not                                                                                     |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `villa`                                                   | `villas` + `villa_translations` + `villa_pools` + `villa_videos`                                                                   | Çevrilebilir alanlar çeviri tablosuna; havuz kolonları satıra; `youtube_videos` tabloya |
| `villa_translations`                                      | `villa_translations`                                                                                                               | EN/DE satırları + TR (ana tablodan veya `tr` satırından)                                |
| `villa_images`                                            | `villa_images`                                                                                                                     | `image_url` → `storage_key`; villa başına tek kapak                                     |
| `villa_prices`                                            | `villa_prices`                                                                                                                     | Kapalı aralık → yarı açık; tutar → kuruş                                                |
| `villa_discounts`                                         | `villa_discounts`                                                                                                                  | Aynı; yüzde → baz puan                                                                  |
| `villa_distances`                                         | `villa_distances`                                                                                                                  | Aynen                                                                                   |
| `villa_locations` (+ çeviri)                              | `locations` (+ `location_translations`)                                                                                            |                                                                                         |
| `villa_types` (+ çeviri)                                  | `villa_types` (+ `villa_type_translations`, slug dil bazında)                                                                      |                                                                                         |
| `villa_features` (+ çeviri)                               | `features` (+ `feature_translations`)                                                                                              |                                                                                         |
| `rule_items` / `villa_rules` (+ çeviri)                   | `house_rules` (+ `house_rule_translations`)                                                                                        | Tablo adı dökümle doğrulanacak                                                          |
| `price_include_items` (+ çeviri)                          | `price_inclusions` (+ çeviri)                                                                                                      |                                                                                         |
| `villa_*_relations` (4)                                   | `villa_type_links`, `villa_feature_links`, `villa_rule_links`, `villa_inclusion_links`                                             |                                                                                         |
| `property_owners`                                         | `property_owners`                                                                                                                  | IBAN şifrelenir                                                                         |
| `reservations`                                            | `reservations` (+ `villa_blocks` otomatik)                                                                                         | Tutarlar kuruş; kimlik no şifreli; kod korunur                                          |
| `manual_reservations`                                     | `villa_blocks` (kind = owner)                                                                                                      | **id'ler korunur**                                                                      |
| `external_calendar_sources` / `_events`                   | aynı adlar (+ `villa_blocks` otomatik)                                                                                             | Olay tarihleri `period`                                                                 |
| `kiraligim_*` (3)                                         | aynı adlar                                                                                                                         |                                                                                         |
| `villa_short_gaps`                                        | `short_gaps`                                                                                                                       | Önbellek; aktarılmaz, yeniden hesaplanır                                                |
| `settings` (+ çeviri)                                     | `site_settings` (+ `site_settings_translations`)                                                                                   | Sırlar taşınmaz; oranlar baz puan                                                       |
| `site_locales`                                            | `locales`                                                                                                                          |                                                                                         |
| `admin_users`                                             | `admin_users` + `admin_user_permissions`                                                                                           | İzin dizisi → ilişki tablosu; `auth_user_id` taşınmaz                                   |
| `admin_sessions`                                          | —                                                                                                                                  | Taşınmaz: geçişte herkes yeniden giriş yapar (güvenli)                                  |
| `admin_totp_recovery_codes`                               | `admin_totp_recovery_codes`                                                                                                        | Hash'ler aynen                                                                          |
| `admin_activity_logs`                                     | `audit_events`                                                                                                                     |                                                                                         |
| `mail_logs`                                               | `mail_outbox` (status = sent/failed)                                                                                               | Şema dökümle doğrulanacak                                                               |
| `payment_methods` (+ çeviri)                              | `payment_methods` (+ çeviri)                                                                                                       | `type` zorunlu                                                                          |
| `payment_accounts`                                        | `bank_accounts`                                                                                                                    |                                                                                         |
| `western_union_accounts`                                  | aynı ad                                                                                                                            |                                                                                         |
| `reservation_share_links`                                 | aynı ad                                                                                                                            |                                                                                         |
| `exchange_rates`                                          | `exchange_rates` + `exchange_rate_history`                                                                                         | Kur metin olarak kesin                                                                  |
| `pages` (+ çeviri)                                        | `pages` (+ `page_translations`)                                                                                                    |                                                                                         |
| `menu` (+ çeviri)                                         | `menu_items` (+ `menu_item_translations`)                                                                                          | Üst öğe FK                                                                              |
| `blog_posts` (+ çeviri)                                   | `blog_posts` (+ `blog_post_translations`)                                                                                          |                                                                                         |
| `faqs` (+ çeviri)                                         | `faqs` (+ `faq_translations`)                                                                                                      |                                                                                         |
| `homepage_collections`, `discount_collections` (+ çeviri) | aynı adlar                                                                                                                         | `selected_discount_ranges` → `selected_discount_ids` (dökümle doğrulanacak)             |
| `site_popup` (+ çeviri)                                   | aynı adlar                                                                                                                         |                                                                                         |
| `url_redirects`                                           | aynı ad                                                                                                                            |                                                                                         |
| `villa_reviews`                                           | aynı ad                                                                                                                            | Puan 1–5 CHECK                                                                          |
| `shared_favorite_lists`, `shared_villa_lists`             | aynı adlar                                                                                                                         |                                                                                         |
| `villa_zip_links`                                         | aynı ad                                                                                                                            |                                                                                         |
| `offer_requests`, `contact_messages`                      | aynı adlar                                                                                                                         |                                                                                         |
| `villa_license_*` (3)                                     | aynı adlar                                                                                                                         | Durumlar enum                                                                           |
| `app_meta`                                                | `app_meta`                                                                                                                         |                                                                                         |
| — (yeni)                                                  | `job_runs`, `mail_outbox`, `reservation_status_history`, `reservation_code_counters`, `admin_permissions`, `exchange_rate_history` |                                                                                         |

### Taşınmayan / değişen eski nesneler

| Eski nesne                                                                               | Yeni sistemde                                                 | Gerekçe                                |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------- | -------------------------------------- |
| `replace_villa_*` fonksiyonları (7)                                                      | Servis transaction'ı                                          | İş mantığı uygulamada, test edilebilir |
| `get_blocked_villa_ids`, `check_villa_availability_conflict`, `get_villa_blocked_ranges` | `villa_blocks` sorgusu                                        | Tek tablo; DEFINER gerekmez            |
| `refresh_villa_short_gaps`, `get_short_gap_counts`                                       | Zamanlanmış iş + domain `findShortGaps`                       |                                        |
| `content_mirror_mode`, `trg_content_*` (ayna)                                            | —                                                             | Simetrik model baştan; ayna gerekmez   |
| `trg_record_slug_history`                                                                | Servis katmanında yönlendirme kaydı                           | Tasarım Faz 4'te; davranış korunur     |
| `set_site_locales_enabled`, `change_public_root_locale`                                  | Servis + G9 trigger'ları                                      |                                        |
| `cleanup_*` fonksiyonları                                                                | Zamanlanmış işler                                             |                                        |
| `resolve_reservation_share_token`, `consume_villa_zip_token`                             | Servis                                                        |                                        |
| `settings.resend_api_key`                                                                | Ortam değişkeni                                               | GVN-04                                 |
| `villa.search_title`, `real_title_search` (üretilen kolonlar)                            | `villa_translations.title_search`, `villas.real_title_search` | Dil bazlı arama                        |

## 5. Karar bekleyen konular

Bkz. [iyileştirme envanteri → karar bekleyen konular](iyilestirme-envanteri.md#karar-bekleyen-konular).
