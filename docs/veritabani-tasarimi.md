# Veritabanı Tasarımı

Yeni ürün için bağımsız olarak tasarlanmıştır (ADR 0008): eski veritabanına bağlantı, veri aktarımı,
eski id veya tablo uyumu yoktur. Eski sistem yalnız iş kuralı referansıdır.

| Kaynak                                | İçerik                                                                                                                               |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/db/src/schema/*.ts`         | Tabloların tek kaynağı (Drizzle); tipler buradan türetilir                                                                           |
| `migrations/0000_initial_schema.sql`  | Üretilen şema (82 tablo) + eklentiler (`citext`, `btree_gist`, `pg_trgm`)                                                            |
| `migrations/0001_integrity_rules.sql` | Drizzle'ın ifade edemediği kurallar: EXCLUDE, trigger'lar, RBAC, bölge ağacı                                                         |
| `migrations/0002_reference_data.sql`  | Diller, tekil site ayarı, izin kataloğu, başlangıç rolleri — **koddan üretilir** (`pnpm --filter @villa/db generate:reference-data`) |

## 1. Tasarım ilkeleri

| Konu                  | Karar                                                                                                       |
| --------------------- | ----------------------------------------------------------------------------------------------------------- |
| Kimlik                | `uuid` (`gen_random_uuid()`); dışa açık kısa kod gerekiyorsa ayrı kolon (rezervasyon kodu)                  |
| Para                  | `bigint` kuruş + para birimi enum'u (ADR 0003)                                                              |
| Tarih aralığı         | `daterange` yarı açık; boş/sonsuz aralık CHECK ile yasak                                                    |
| Çakışma               | `EXCLUDE USING gist` (fiyat, indirim, doluluk)                                                              |
| Çeviri                | `<varlık>_translations (varlık_id, locale)`; `locale` → `locales(code)`; slug zorunlu, dil içinde benzersiz |
| Durumlar              | PostgreSQL enum                                                                                             |
| `updated_at`          | Tüm tablolarda tek tip trigger                                                                              |
| Sırlar                | Veritabanında sır kolonu yok; yalnız ortam değişkeni                                                        |
| Kişisel/finansal veri | Kimlik no, IBAN, TOTP secret: uygulama seviyesinde şifreli (`bytea`)                                        |
| Yetki                 | API'de kontrol + veritabanında savunma derinliği trigger'ları; `SECURITY DEFINER` fonksiyon yok             |
| Silme                 | İş kaydı olan varlık fiziksel silinemez (FK `RESTRICT`); villa soft delete                                  |
| İşlemi yapan          | API her transaction'da `SET LOCAL app.actor_id`; trigger'lar denetim/geçmiş için okur                       |

## 2. Modüller ve tablolar

| Modül           | Tablolar                                                                                                                                                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kimlik ve yetki | `users`, `sessions`, `totp_recovery_codes`, `permissions`, `roles`, `role_permissions`, `user_roles`, `user_permission_overrides`                                                                                                     |
| Bölgeler        | `regions`, `region_translations`                                                                                                                                                                                                      |
| Katalog         | `villa_types`, `features`, `house_rules`, `price_inclusions` (+ çevirileri), `property_owners`                                                                                                                                        |
| Villa           | `villas`, `villa_translations`, `villa_images`, `villa_image_translations`, `villa_videos`, `villa_pools`, `villa_distances`, `villa_*_links` (4)                                                                                     |
| Fiyat ve kur    | `villa_prices`, `villa_discounts`, `exchange_rates`, `exchange_rate_history`                                                                                                                                                          |
| Doluluk         | `villa_blocks`, `external_calendar_sources`, `external_calendar_events`, `short_gaps`, `kiraligim_*` (3)                                                                                                                              |
| Rezervasyon     | `reservations`, `reservation_status_history`, `reservation_code_counters`, `reservation_share_links`, `payment_methods` (+ çeviri), `bank_accounts`, `western_union_accounts`                                                         |
| İçerik          | `pages`, `menu_items`, `blog_posts`, `faqs`, `homepage_collections`, `discount_collections`, `site_popup` (+ çevirileri), `url_redirects`, `villa_reviews`, `shared_*_lists`, `villa_zip_links`, `offer_requests`, `contact_messages` |
| Uyum (KTB)      | `villa_license_states`, `villa_license_checks`, `villa_license_check_runs`                                                                                                                                                            |
| Sistem          | `locales`, `site_settings` (+ çeviri; tek satır, `id = 1`), `audit_events`, `mail_outbox`, `job_runs`, `storage_deletions`, `encryption_keys`                                                                                         |

## 3. Hiyerarşik bölgeler (ADR 0009)

```
regions
  id, parent_id → regions (RESTRICT)
  path uuid[]   -- kökten kendisine; yalnız trigger yazar     GIN indeks
  depth 0–5     -- en fazla 6 seviye
  sort_order, is_active, show_in_filter, cover_image_key, latitude, longitude
region_translations (region_id, locale) PK
  name, slug (dil içinde benzersiz), description, seo_title, seo_description
```

| Kural                                   | Mekanizma                                                                        |
| --------------------------------------- | -------------------------------------------------------------------------------- |
| Yol/derinlik tutarlı                    | `regions_maintain_tree` (BEFORE) hesaplar; elle değiştirme `42501`               |
| Döngü yok                               | Yeni üst bölgenin yolunda kendisi varsa `23514`                                  |
| En fazla 6 seviye                       | Yeni derinlik + alt ağaç yüksekliği > 5 → `23514`; ayrıca CHECK                  |
| Taşımada alt ağaç güncel                | `regions_reparent_subtree` (AFTER) aynı transaction'da                           |
| Eşzamanlı taşıma güvenli                | Ağaç değişiklikleri tek işlem kilidiyle sıralanır                                |
| Varsayılan dilde ad zorunlu             | Ertelenmiş kısıt trigger'ları; varsayılan dil değişimi eksik ad varsa reddedilir |
| Yetim kayıt yok                         | Alt bölge ve villa FK'leri `RESTRICT`                                            |
| Alt ağaç araması                        | `WHERE r.path @> ARRAY[:bolge]` (indeksli)                                       |
| Pasif üst bölge alt bölgeleri de gizler | `regions_effective.effectively_active`                                           |

Villa tek bir bölgeye (`villas.region_id`, en özel bölge) bağlanır; "Kaş" araması Kalkan, Bezirgan,
Patara'daki villaları da getirir.

## 4. Yetkilendirme (ADR 0010)

```
permissions (key PK = module.action, module, action, description, is_critical)
roles (id, key, name, description, is_system, grants_all)   -- tek grants_all rolü
role_permissions (role_id, permission_key)
user_roles (user_id, role_id)                              -- çoklu rol
user_permission_overrides (user_id, permission_key, effect grant|deny, reason, expires_at)
users.authz_version                                         -- her yetki değişikliğinde artar
```

**Etkin izin** (`user_has_permission` = domain `evaluateAuthorization`): pasif kullanıcı → hiçbir izin;
Super Admin → tüm izinler; diğerleri → (rol izinleri ∪ geçerli ek izinler) − geçerli kısıtlamalar.

| Veritabanı kuralı                                                                                                                                            | Hata                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| Yetki tablosuna yazmak için işlemi yapan kişi zorunlu                                                                                                        | `authz_actor_required`      |
| Gerekli izin: `users.assign_roles`, `users.manage_permissions`, `roles.create/update/delete`                                                                 | `authz_permission_denied`   |
| Hesap: oluşturma `users.create`; e-posta `users.update`; pasife alma `users.deactivate`; şifre/2FA sıfırlama `users.reset_credentials`; silme `users.delete` | `authz_permission_denied`   |
| Super Admin hesabını yalnız başka bir Super Admin yönetir; Super Admin "şifremi unuttum" kullanamaz (KRR-20)                                                 | `authz_super_admin_only`    |
| Kendi rolünü, ek iznini, hesabının e-posta ve aktifliğini değiştirme yasak                                                                                   | `authz_self_modification`   |
| Sahip olunmayan izni verme/alma yasak                                                                                                                        | `authz_escalation`          |
| Super Admin rolünü yalnız Super Admin atar/kaldırır                                                                                                          | `authz_super_admin_only`    |
| Super Admin'e kısıtlama yok                                                                                                                                  | `authz_deny_on_super_admin` |
| Super Admin (sistem) rolü değiştirilemez, silinemez, izin satırı almaz                                                                                       | `authz_protected_role`      |
| Son aktif Super Admin silinemez/pasife alınamaz/rolü alınamaz                                                                                                | `authz_last_super_admin`    |

Ayrıca: pasife alma, e-posta, şifre veya 2FA değişikliği kullanıcının yetki sürümünü artırır ve tüm
oturumlarını kapatır; şifre değişince bekleyen sıfırlama bağlantıları da geçersiz olur. Hesap değişiklikleri
`user.*` olarak denetime yazılır (şifre hash'i ve 2FA secret'ı asla).

Hepsi `42501`. Tek istisna kurulum CLI'ının `app.authz_system = 'on'` modu (yalnız ilk Super Admin ve
referans verisi); bu modda da son Super Admin kuralı geçerlidir. Her değişiklik `audit_events`'e
`authz.<tablo>.<işlem>` olarak işlemi yapan ve önceki/sonraki değerle yazılır.

## 5. Başlangıç rol-izin matrisi (KRR-16: onaylandı 2026-11-20)

70 izin, 23 modül; oluşturma, düzenleme, silme, yayınlama/onaylama ayrı izinlerdir (toplu "yönet" izni yok).
⚠ = kritik izin. Super Admin tüm izinlere örtük sahiptir (sonradan eklenecekler dahil). Kaynak:
`packages/domain/src/authorization/` — test, veritabanındaki rollerin buna eşit olduğunu doğrular.
Roller Super Admin tarafından panelden değiştirilebilir; bu tablo yalnız başlangıç durumudur.

Onaylanan kurallar: Admin rol oluşturamaz/düzenleyemez/silemez · Editör hazırlar, yayınlamaz ve silmez ·
ödemeyi yalnız Finans ve Admin onaylar, Rezervasyon Yöneticisi ödeme durumunu görür · Görüntüleyici yalnız
operasyonel ekranları görür (finans, kullanıcı, ayar, sistem, kişisel veri yok) · Super Admin hesabını yalnız
başka bir Super Admin yönetir (KRR-20).

| İzin                             | Admin | Editör | Rez. Yön. | Finans | Görüntüleyici |
| -------------------------------- | :---: | :----: | :-------: | :----: | :-----------: |
| `dashboard.view`                 |   ✓   |   ✓    |     ✓     |   ✓    |       ✓       |
| `villas.view`                    |   ✓   |   ✓    |     ✓     |   ✓    |       ✓       |
| `villas.create`                  |   ✓   |   ✓    |           |        |               |
| `villas.update`                  |   ✓   |   ✓    |           |        |               |
| `villas.publish`                 |   ✓   |        |           |        |               |
| `villas.delete` ⚠                |   ✓   |        |           |        |               |
| `media.create`                   |   ✓   |   ✓    |           |        |               |
| `media.update`                   |   ✓   |   ✓    |           |        |               |
| `media.delete`                   |   ✓   |        |           |        |               |
| `regions.view`                   |   ✓   |   ✓    |     ✓     |        |       ✓       |
| `regions.create`                 |   ✓   |   ✓    |           |        |               |
| `regions.update`                 |   ✓   |   ✓    |           |        |               |
| `regions.delete`                 |   ✓   |        |           |        |               |
| `catalog.view`                   |   ✓   |   ✓    |           |        |       ✓       |
| `catalog.create`                 |   ✓   |   ✓    |           |        |               |
| `catalog.update`                 |   ✓   |   ✓    |           |        |               |
| `catalog.delete`                 |   ✓   |        |           |        |               |
| `owners.view` ⚠                  |   ✓   |        |           |   ✓    |               |
| `owners.create` ⚠                |   ✓   |        |           |        |               |
| `owners.update` ⚠                |   ✓   |        |           |        |               |
| `owners.delete` ⚠                |   ✓   |        |           |        |               |
| `prices.view`                    |   ✓   |   ✓    |     ✓     |   ✓    |       ✓       |
| `prices.create`                  |   ✓   |        |           |        |               |
| `prices.update`                  |   ✓   |        |           |        |               |
| `prices.delete`                  |   ✓   |        |           |        |               |
| `availability.view`              |   ✓   |   ✓    |     ✓     |        |       ✓       |
| `availability.create`            |   ✓   |        |     ✓     |        |               |
| `availability.update`            |   ✓   |        |     ✓     |        |               |
| `availability.delete`            |   ✓   |        |     ✓     |        |               |
| `reservations.view`              |   ✓   |        |     ✓     |   ✓    |       ✓       |
| `reservations.create`            |   ✓   |        |     ✓     |        |               |
| `reservations.update`            |   ✓   |        |     ✓     |        |               |
| `reservations.cancel`            |   ✓   |        |     ✓     |        |               |
| `reservations.confirm_payment` ⚠ |   ✓   |        |           |   ✓    |               |
| `guests.view_pii` ⚠              |   ✓   |        |     ✓     |        |               |
| `payments.view`                  |   ✓   |        |     ✓     |   ✓    |               |
| `payments.create` ⚠              |   ✓   |        |           |   ✓    |               |
| `payments.update` ⚠              |   ✓   |        |           |   ✓    |               |
| `payments.delete` ⚠              |   ✓   |        |           |   ✓    |               |
| `finance.view`                   |   ✓   |        |           |   ✓    |               |
| `reports.view`                   |   ✓   |        |           |   ✓    |               |
| `content.view`                   |   ✓   |   ✓    |           |        |       ✓       |
| `content.create`                 |   ✓   |   ✓    |           |        |               |
| `content.update`                 |   ✓   |   ✓    |           |        |               |
| `content.publish`                |   ✓   |        |           |        |               |
| `content.delete`                 |   ✓   |        |           |        |               |
| `reviews.view`                   |   ✓   |   ✓    |           |        |       ✓       |
| `reviews.approve`                |   ✓   |        |           |        |               |
| `reviews.delete`                 |   ✓   |        |           |        |               |
| `inquiries.view`                 |   ✓   |   ✓    |     ✓     |        |       ✓       |
| `inquiries.update`               |   ✓   |        |     ✓     |        |               |
| `inquiries.delete`               |   ✓   |        |           |        |               |
| `users.view`                     |   ✓   |        |           |        |               |
| `users.create` ⚠                 |   ✓   |        |           |        |               |
| `users.update` ⚠                 |   ✓   |        |           |        |               |
| `users.deactivate` ⚠             |   ✓   |        |           |        |               |
| `users.delete` ⚠                 |   ✓   |        |           |        |               |
| `users.assign_roles` ⚠           |   ✓   |        |           |        |               |
| `users.manage_permissions` ⚠     |   ✓   |        |           |        |               |
| `users.reset_credentials` ⚠      |   ✓   |        |           |        |               |
| `roles.view`                     |   ✓   |        |           |        |               |
| `roles.create` ⚠                 |       |        |           |        |               |
| `roles.update` ⚠                 |       |        |           |        |               |
| `roles.delete` ⚠                 |       |        |           |        |               |
| `settings.view`                  |   ✓   |        |           |        |               |
| `settings.update` ⚠              |   ✓   |        |           |        |               |
| `integrations.view`              |   ✓   |        |           |        |               |
| `integrations.update` ⚠          |   ✓   |        |           |        |               |
| `audit.view` ⚠                   |   ✓   |        |           |        |               |
| `system.view`                    |   ✓   |        |           |        |               |

## 6. Modüller arası ilişkiler

| Modül           | Bölgelerle                                                                      | Yetkiyle                                                                             |
| --------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Villa           | `villas.region_id` (zorunlu olacak: yayın öncesi kontrol); bölge silinemez      | `villas.*`; yayınlama ayrı izin; silme kritik                                        |
| Arama           | Bölge filtresi alt ağacı kapsar; yalnız etkin aktif + `show_in_filter` bölgeler | Public; yetki yok                                                                    |
| Site (SEO)      | Bölge sayfası `/{dil}/bolge/{slug}`; slug değişince `url_redirects` (Faz 4)     | —                                                                                    |
| Menü            | `menu_items` kaynağı `region` olabilir                                          | `content.manage`                                                                     |
| Fiyat / doluluk | —                                                                               | `prices.*`, `availability.*`                                                         |
| Rezervasyon     | Bildirim ve raporlarda bölge kırılımı                                           | `reservations.*`; kişisel veri `guests.view_pii` olmadan maskeli; ödeme onayı kritik |
| Finans / rapor  | Bölge bazlı rapor                                                               | `finance.view`, `reports.view`, `payments.*`                                         |
| Mülk sahipleri  | —                                                                               | `owners.*` (IBAN kritik)                                                             |
| Denetim kaydı   | Bölge taşıma kaydedilir                                                         | `audit.view`; yetki değişiklikleri otomatik                                          |
| Admin arayüzü   | Ağaç görünümü, taşıma, alt bölge ekleme                                         | `/me` etkin izinler → menü/buton                                                     |
| API önbelleği   | Bölge değişince arama/menü/site haritası anahtarları geçersiz                   | Etkin izinler `authz_version` anahtarıyla                                            |

## 7. Veritabanı seviyesinde garantiler

| #   | Garanti                                                                                                          | Mekanizma                            | Test                               |
| --- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ---------------------------------- |
| G1  | Aynı villada rezervasyon/sahip blokları çakışamaz (eşzamanlı istekler dahil)                                     | `villa_blocks` EXCLUDE               | `availability.integration.test.ts` |
| G2  | Rezervasyon/sahip bloğu aktif harici olayla çakışamaz                                                            | trigger + villa bazlı işlem kilidi   | aynı                               |
| G3  | Rezervasyon durumu/tarihi değişince takvim aynı transaction'da güncellenir                                       | `reservations_sync_block`            | aynı                               |
| G4  | Uygulama takvime sahte rezervasyon/harici blok yazamaz                                                           | `villa_blocks_guard`                 | aynı                               |
| G5  | Fiyat ve indirim dönemleri çakışamaz                                                                             | EXCLUDE                              | `schema.integration.test.ts`       |
| G6  | İzinsiz durum geçişi yapılamaz; onay için ödeme şart                                                             | trigger + CHECK                      | `availability.integration.test.ts` |
| G7  | Durum geçmişi her değişiklikte, işlemi yapanla kaydedilir                                                        | trigger (`app.actor_id`)             | aynı                               |
| G8  | Rezervasyon kodu DB'de üretilir, benzersiz, yıl bazlı sıralı, değiştirilemez                                     | trigger + sayaç tablosu              | aynı                               |
| G9  | Varsayılan dil kapatılamaz/silinemez; yalnız aktif dil varsayılan olur                                           | trigger                              | `schema.integration.test.ts`       |
| G10 | Denetim kaydı değiştirilemez                                                                                     | trigger                              | aynı                               |
| G11 | Sistem parametreleri sınırlı (azami gece 1–365, oranlar); site ayarı tek satır                                   | CHECK                                | aynı                               |
| G12 | Bölge ağacı tutarlı: döngü yok, ≤ 6 seviye, taşımada alt ağaç güncel                                             | trigger + kilit + CHECK              | `regions.integration.test.ts`      |
| G13 | Yetki yükseltme, kendi yetkisini değiştirme, korunan rol ihlali yok                                              | trigger                              | `authz.integration.test.ts`        |
| G14 | En az bir aktif Super Admin her zaman vardır (eşzamanlı istekler dahil)                                          | trigger + kilit                      | aynı                               |
| G15 | Her yetki değişikliği denetlenir; etkilenen kullanıcıların yetki sürümü artar                                    | trigger                              | aynı                               |
| G16 | Kod ile veritabanındaki izin kataloğu/başlangıç rolleri aynı                                                     | koddan üretilen migration            | aynı                               |
| G17 | Super Admin hesabını yalnız başka bir Super Admin yönetir; kimse kendi hesabını yönetimden değiştiremez          | trigger                              | `accounts.integration.test.ts`     |
| G18 | Hesap güvenlik değişikliğinde oturumlar kapanır, yetki sürümü artar                                              | trigger                              | aynı                               |
| G19 | Yayındaki villanın varsayılan dilde çevirisi vardır; silinmiş villa yayında olamaz                               | ertelenmiş trigger + CHECK           | `villas.integration.test.ts`       |
| G20 | Yalnız hazır görsel kapak olur; villa başına tek kapak                                                           | CHECK + benzersiz indeks             | aynı                               |
| G21 | Silinen görselin dosyaları aynı transaction'da silme kuyruğuna girer                                             | trigger                              | aynı                               |
| G22 | Alınan tutar ve depozito yalnız ödeme defterinden hesaplanır; uygulama bu alanlara yazamaz                       | trigger (rezervasyon satırı kilitli) | `ledger.integration.test.ts`       |
| G23 | Defter ekleme-yalnız: silinemez, değiştirilemez, yalnız bir kez gerekçeyle iptal                                 | trigger + CHECK                      | aynı                               |
| G24 | İade alınanı, depozito iadesi + kesintisi alınan depozitoyu aşamaz; onaylıda alınan > 0                          | CHECK                                | aynı                               |
| G25 | Eşzamanlı defter yazımları kaybolmaz ve kilitlenmez (FK kontrolünden önce satır kilidi)                          | trigger                              | aynı                               |
| G26 | Silinmiş villaya rezervasyon girilemez/taşınamaz                                                                 | trigger                              | aynı                               |
| G27 | Sonradan gelen harici olay, tarihi değişmeyen rezervasyonun onayını engellemez; tarih değişikliği kontrol edilir | `reservations_sync_block`            | `availability.integration.test.ts` |
| G28 | Otomatik ret süresi yalnız public talepte tanımlanabilir (KRR-22)                                                | CHECK                                | `availability.integration.test.ts` |
| G29 | Kiraligim webhook sırrı uygulama anahtarıyla şifreli; anahtar değişimi ve doğrulamasına dahil                    | şifreli bytea + `ENCRYPTED_COLUMNS`  | `encryption.test.ts`               |

## 8. Migration kuralı

İlk yayına kadar `0000`–`0002` temel (baseline) migration'lardır ve şema değişikliğinde yeniden üretilir
(henüz hiçbir ortamda veri yok). **İlk yayından sonra** yalnız yeni migration eklenir; mevcutlar asla
değiştirilmez. Yeni izinler yayından sonra yalnız ekleyen bir migration'la gelir (rollerin mevcut izinlerine
dokunmaz; yeni izni hangi role vereceğine Super Admin karar verir).

## 9. Bilinçli olarak yapılmayanlar

- Satır seviyesi güvenlik (RLS): tek uygulama kullanıcısı ile bağlanılır; yetki API + trigger'larda.
  Çok kiracılı yapı gerekirse yeniden değerlendirilir.
- `SECURITY DEFINER` fonksiyonlar, ayna/senkron içerik trigger'ları, `replace_*` PL/pgSQL fonksiyonları
  (eski sistemde vardı; iş mantığı servis katmanında ve testli).
