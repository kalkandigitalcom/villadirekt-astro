# İyileştirme Envanteri

Yeni sistem eski sistemin kopyası değildir: doğru çalışan iş kuralları **korunur**, hatalı veya riskli
davranışlar **düzeltilir**, eksikler **geliştirilir**. Bu dosya her modül için bu üç değerlendirmenin
kaydıdır ve her faz sonunda güncellenir.

**Bir madde ancak çözümü uygulanmış, hata senaryoları ve güvenliği düşünülmüş ve testi yazılmış
olduğunda "Tamamlandı" sayılır.** Yalnız çalışıyor olması yeterli değildir.

## Alanlar

| Alan  | Değerler                                                                                                                                        |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Tür   | **K** korunacak · **D** düzeltilecek · **G** geliştirilecek                                                                                     |
| Önem  | **Kritik** (para/veri kaybı, güvenlik açığı) · **Yüksek** (yanlış davranış, bütünlük riski) · **Orta** (bakım, performans, deneyim) · **Düşük** |
| Durum | ✅ Tamamlandı · 🔨 Devam ediyor · 📋 Planlandı (Faz N) · ❓ Karar bekliyor                                                                      |

Davranışın eski sistemden farklı olduğu her madde **D** veya **G** olarak işaretlenir ve
"Eski davranış" bilgisini içerir; böylece bu dosya aynı zamanda davranış farkları kaydıdır.

---

## 1. Takvim ve tarih

| ID     | Tür | Önem   | Madde                                                                                                                        | Çözüm                                                                      | Test                                               | Durum                           |
| ------ | --- | ------ | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------- |
| TRH-01 | K   | Yüksek | Konaklama yarı açık `[giriş, çıkış)`; çıkış günü yeni girişe açık                                                            | `DateRange`, `overlaps`                                                    | `calendar/date-range.test.ts`                      | ✅                              |
| TRH-02 | D   | Kritik | Eski: takvim günleri yerel saat dilimli `Date`'e çevriliyor; doğruluk sunucunun `Europe/Istanbul` saatinde çalışmasına bağlı | `CalendarDate` metin + UTC gün aritmetiği; testler UTC'de koşar            | `calendar/calendar-date.test.ts` (yaz saati dahil) | ✅                              |
| TRH-03 | D   | Yüksek | Eski: fiyat/indirim aralıkları kapalı `[başlangıç, bitiş]`, konaklamalar yarı açık — iki farklı semantik                     | Tüm aralıklar yarı açık; arayüz "son gün dahil" gösterir (`fromInclusive`) | `date-range.test.ts`, `schema.integration.test.ts` | ✅ (domain + DB) · 📋 ETL Faz 9 |
| TRH-04 | D   | Orta   | Eski: "2027/09/27", "20270918" gibi değerler veritabanında geçerli tarih olarak kaydedilebiliyordu                           | Sıkı `parseCalendarDate`; DB'de `date`/`daterange` tipleri                 | `calendar-date.test.ts`                            | ✅                              |

## 2. Para ve kur

| ID     | Tür | Önem   | Madde                                                                      | Çözüm                                                                                   | Test                          | Durum                           |
| ------ | --- | ------ | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------- |
| PRA-01 | D   | Kritik | Eski: tutarlar float; her gece ayrı `toFixed(2)`                           | Kuruş cinsinden tam sayı `Money`; DB'de `bigint`                                        | `money.test.ts`               | ✅ (domain + DB) · 📋 ETL Faz 9 |
| PRA-02 | D   | Kritik | Eski: kur yoksa/0 ise **sessizce 1:1** çeviri → makul görünen yanlış fiyat | Kur yoksa `MISSING_EXCHANGE_RATE` hatası; tahmini/0 değer üretilmez (karar: 2026-11-20) | `money/exchange.test.ts`      | ✅                              |
| PRA-03 | K   | Yüksek | Çapraz kur TRY üzerinden                                                   | `convert` (BigInt, tek yuvarlama)                                                       | `exchange.test.ts`            | ✅                              |
| PRA-04 | G   | Orta   | Kur geçmişi tutulmuyor; rezervasyondaki kurun kaynağı izlenemiyor          | `exchange_rate_history` tablosu + rezervasyonda kur snapshot'ı                          | DB testi                      | ✅ (tablo) · 📋 kayıt Faz 6     |
| PRA-05 | D   | Yüksek | Eski: depozitonun TRY karşılığı kur yoksa 0 yazılıyordu                    | `inTry: null`; gösterim "kur yok"                                                       | `reservation/payment.test.ts` | ✅                              |

## 3. Fiyatlandırma

| ID     | Tür | Önem   | Madde                                                                                 | Çözüm                                                             | Test                                          | Durum    |
| ------ | --- | ------ | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | --------------------------------------------- | -------- |
| FYT-01 | K   | Kritik | Fail-closed: fiyatsız tek gece varsa hiç tutar üretilmez                              | `quoteStay` → `UNPRICED_NIGHTS`                                   | `quote.test.ts`, eşdeğerlik 24 senaryo        | ✅       |
| FYT-02 | K   | Yüksek | İndirim yalnız konaklamaya; `fixed` = gecenin özel fiyatı (normalden yüksek olabilir) | `applyDiscount`                                                   | `rules.test.ts`, `quote.test.ts`              | ✅       |
| FYT-03 | K   | Yüksek | Temizlik: limit tanımsızsa her zaman, aksi halde gece < limit                         | `cleaningFeeFor`                                                  | `quote.test.ts`                               | ✅       |
| FYT-04 | K   | Yüksek | Havuz ısıtma: tüm geceler aktif ayda olmalı                                           | `isPoolHeatingOffered`                                            | `quote.test.ts` (9 senaryo)                   | ✅       |
| FYT-05 | K   | Yüksek | Ön ödeme = konaklama × oran, tam birime yuvarlanır; oran: villa → site → %20          | `paymentPlan`, `resolvePrepaymentRate`                            | `payment.test.ts`, eşdeğerlik 210/210         | ✅       |
| FYT-06 | D   | Yüksek | Eski: aynı villada çakışan fiyat dönemlerinde "dizideki ilk" kazanıyordu (belirsiz)   | Domain `validatePeriods` + DB `EXCLUDE`                           | `rules.test.ts`, `schema.integration.test.ts` | ✅       |
| FYT-07 | D   | Kritik | Eski: public rezervasyonda istemci tutar gönderiyor, sunucu düzeltiyordu              | İstemci tutar göndermez; sunucu `quoteStay` ile hesaplar          | API testi                                     | 📋 Faz 5 |
| FYT-08 | K   | Yüksek | Seçilebilirlik: çıkış gününün kendi gecesi de fiyatlı olmalı                          | `isStayPriceSelectable`                                           | `rules.test.ts`                               | ✅       |
| FYT-09 | D   | Orta   | Eski: "…'den başlayan" fiyat farklı para birimlerini ham sayıyla karşılaştırıyordu    | TRY karşılığıyla karşılaştırma; geçmiş dönemleri dışlama seçeneği | `rules.test.ts`                               | ✅       |
| FYT-10 | G   | Orta   | Eski motorla davranış eşdeğerliği kanıtlanmamıştı                                     | Gerçek eski motordan 234 senaryoluk fixture                       | `legacy-parity.test.ts`                       | ✅       |

## 4. Doluluk ve konaklama kuralları

| ID     | Tür | Önem   | Madde                                                                                               | Çözüm                                                                          | Test                                                          | Durum                     |
| ------ | --- | ------ | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------- | ------------------------- |
| DLL-01 | K   | Kritik | pending/confirmed takvimi kapatır; rejected/cancelled açar                                          | `blocksCalendar` + DB                                                          | `status.test.ts`, `availability.integration.test.ts`          | ✅                        |
| DLL-02 | D   | Kritik | Eski: doluluk 3 tabloda; çakışma 2 EXCLUDE + 2 trigger + advisory lock ile; yeni kaynak eklemek zor | Tek `villa_blocks` tablosu, tek EXCLUDE; blok satırlarını DB trigger'ı yönetir | `availability.integration.test.ts` (eşzamanlı dahil, 13 test) | ✅ (DB) · 📋 servis Faz 5 |
| DLL-03 | K   | Yüksek | Minimum konaklama + boşluğu tam dolduran seçim istisnası                                            | `evaluateStayRules`                                                            | `stay-rules.test.ts`                                          | ✅                        |
| DLL-04 | K   | Yüksek | Orphan-gap kuralı (ayarla)                                                                          | `evaluateStayRules`                                                            | `stay-rules.test.ts`                                          | ✅                        |
| DLL-05 | D   | Yüksek | Eski: minimum konaklama ve orphan-gap yalnız tarayıcıda uygulanıyordu (sunucu doğrulamıyordu)       | Sunucu da `evaluateStayRules` çalıştırır                                       | API testi                                                     | 📋 Faz 5                  |
| DLL-06 | K   | Orta   | Kısa boşluklar 2–6 gece, 6 ay ufuk                                                                  | `findShortGaps`                                                                | `short-gaps.test.ts`                                          | ✅                        |
| DLL-07 | D   | Orta   | Eski: kısa boşluk yenileme işi hiç zamanlanmamış                                                    | Zamanlanmış iş + `job_runs` kaydı                                              | İş testi                                                      | 📋 Faz 6                  |
| DLL-08 | D   | Yüksek | Eski: harici takvim senkronu zamanlanmamış (takvimler eskiyor)                                      | Zamanlanmış iş + izleme                                                        | İş testi                                                      | 📋 Faz 6                  |

## 5. Rezervasyon

| ID     | Tür | Önem   | Madde                                                                              | Çözüm                                                                                          | Test                                                        | Durum                                             |
| ------ | --- | ------ | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------- |
| RZV-01 | K   | Kritik | Ödeme alınmadan onay yok                                                           | `planStatusChange`, `canConfirm`                                                               | `status.test.ts`                                            | ✅                                                |
| RZV-02 | D   | Yüksek | Eski: durum geçişleri serbest (açıkça tanımlı değil)                               | Tanımlı geçiş tablosu; reddedilen/iptal **takvim boşsa** yeniden açılabilir (karar 2026-11-20) | `status.test.ts`, `availability.integration.test.ts`        | ✅ (domain + DB) · 📋 servis Faz 5                |
| RZV-03 | K   | Yüksek | "Ödemeyi onayla" = tutar + onay + link `paid` birlikte                             | `confirmPayment`                                                                               | `payment.test.ts`                                           | ✅                                                |
| RZV-04 | D   | Orta   | Eski: public talepte girişi geçmişte olan aralık kabul ediliyordu                  | Public'te giriş ≥ bugün; admin geçmiş tarih girebilir (karar 2026-11-20)                       | `stay-dates.test.ts`                                        | ✅                                                |
| RZV-05 | G   | Orta   | Azami konaklama sınırı yoktu                                                       | Sistem parametresi, varsayılan 90, ayar aralığı 1–365 (karar 2026-11-20)                       | `stay-dates.test.ts`, `schema.integration.test.ts`          | ✅ (domain + ayar kolonu) · 📋 admin ekranı Faz 7 |
| RZV-06 | K   | Yüksek | Finansal snapshot (kur, indirim, depozito, komisyon) rezervasyon anında dondurulur | Rezervasyon tablosunda snapshot kolonları                                                      | DB + servis testi                                           | ✅ (kolonlar) · 📋 servis Faz 5                   |
| RZV-07 | D   | Kritik | Eski: kimlik/pasaport numarası düz metin                                           | Uygulama seviyesinde şifreleme + maskeleme                                                     | Servis testi                                                | ✅ (şifreli kolon) · 📋 şifreleme servisi Faz 5   |
| RZV-08 | G   | Orta   | Durum geçmişi tutulmuyor                                                           | `reservation_status_history`                                                                   | `availability.integration.test.ts` (işlemi yapan admin ile) | ✅                                                |
| RZV-09 | D   | Yüksek | Eski: mail gönderimi istekle aynı akışta; başarısızsa kayboluyor                   | Outbox tablosu + yeniden deneme                                                                | Servis testi                                                | ✅ (tablo) · 📋 gönderici Faz 5                   |

## 6. Misafir bilgileri

| ID     | Tür | Önem   | Madde                                                                 | Çözüm                       | Test            | Durum                         |
| ------ | --- | ------ | --------------------------------------------------------------------- | --------------------------- | --------------- | ----------------------------- |
| MSF-01 | K   | Yüksek | TC kimlik veya pasaport                                               | `isValidIdentityOrPassport` | `guest.test.ts` | ✅                            |
| MSF-02 | K   | Yüksek | Uluslararası telefon (E.164), harfli girdi temizlenmez reddedilir     | `normalizePhone`            | `guest.test.ts` | ✅                            |
| MSF-03 | G   | Orta   | Kişi sayısı villa kapasitesini aşamaz (eski sistemde doğrulanmıyordu) | `isValidGuestCount`         | `guest.test.ts` | ✅ (domain) · 📋 servis Faz 5 |

## 7. Veritabanı ve veri bütünlüğü

| ID     | Tür | Önem   | Madde                                                                                             | Çözüm                                                                                              | Test                                                      | Durum                      |
| ------ | --- | ------ | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | -------------------------- |
| VRT-01 | D   | Kritik | Eski: 22 çekirdek tablonun tanımı depoda yok; migration'lar elle uygulanıyor; ledger yok          | Drizzle şeması tek kaynak; üretilen migration'lar commit'lenir; deploy'da otomatik uygulanır       | `schema.integration.test.ts` (sıfırdan + tekrar uygulama) | ✅ · 📋 dökümle uzlaştırma |
| VRT-02 | D   | Yüksek | Eski: `mail_logs` tablosu kodda kullanılıyor ama hiçbir yerde tanımlı değil                       | Mail gönderim kaydı yeni şemada tanımlı: `mail_outbox` (durum, deneme, hata)                       | `schema.integration.test.ts` (şema)                       | ✅ (şema)                  |
| VRT-03 | D   | Orta   | Eski: tip dosyası ile kod kaymış (`villa_rules` ↔ `rule_items`)                                   | Tipler şemadan türetilir (Drizzle), elle tip yok                                                   | Typecheck (tipler şemadan)                                | ✅                         |
| VRT-04 | D   | Yüksek | Eski: dil listesi her çeviri tablosunda `CHECK (locale IN ('tr','en','de'))` olarak tekrarlanıyor | Çeviri tablolarında `locale` → `locales(code)` yabancı anahtarı                                    | `schema.integration.test.ts`                              | ✅                         |
| VRT-05 | D   | Yüksek | Eski: içerik dili geçişi yarım (TR ana tabloda, EN/DE çeviride, ayna trigger'ları)                | Baştan simetrik model: çevrilebilir tüm alanlar her dil için çeviri tablosunda                     | DB testi (çeviri FK)                                      | ✅ (şema) · 📋 ETL Faz 9   |
| VRT-06 | D   | Orta   | Eski: `replace_*` PL/pgSQL fonksiyonları (sil + ekle)                                             | Servis transaction'ı; DB fonksiyonu gerekmez                                                       | Servis testi                                              | 📋 Faz 4                   |
| VRT-07 | D   | Yüksek | Eski: `SECURITY DEFINER` fonksiyonlar, `auth.uid()` kalıntısı                                     | Yetki uygulamada; DB'de DEFINER fonksiyon yok                                                      | `schema.integration.test.ts`                              | ✅                         |
| VRT-08 | G   | Orta   | `updated_at` bazı tablolarda trigger'la, bazılarında hiç güncellenmiyor                           | Tüm tablolarda tek tip `updated_at` trigger'ı                                                      | `schema.integration.test.ts` (her tablo taranır)          | ✅                         |
| VRT-10 | D   | Yüksek | Eski: geçersiz durum geçişi ve ödemesiz onay yalnız uygulamada engelleniyordu                     | Durum geçiş tablosu ve onay kuralı DB'de de (trigger + CHECK)                                      | `availability.integration.test.ts`                        | ✅                         |
| VRT-11 | G   | Orta   | Rezervasyon kodu depoda olmayan bir trigger'la üretiliyordu                                       | Kod üretimi migration'da; yıl bazlı sayaç; kod her zaman DB'de üretilir, değiştirilemez (ADR 0008) | `availability.integration.test.ts`                        | ✅                         |
| VRT-12 | D   | Orta   | Eski: `SECURITY DEFINER` fonksiyonlar, `auth.uid()` kalıntısı, ayna trigger'ları                  | Kaldırıldı; yerleri servis ve basit trigger'lar                                                    | `schema.integration.test.ts`                              | ✅                         |
| VRT-13 | G   | Orta   | Denetim kaydı değiştirilebiliyordu                                                                | Ekleme-yalnız; silme yalnız saklama işine                                                          | `schema.integration.test.ts`                              | ✅                         |

## 8. Güvenlik

| ID     | Tür | Önem   | Madde                                                             | Çözüm                                                                                                                    | Test                                          | Durum                      |
| ------ | --- | ------ | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------- | -------------------------- |
| GVN-01 | D   | Kritik | Eski: rate limit Redis yoksa **açık mod** (limit yok)             | Redis zorunlu; yoksa API açılmaz                                                                                         | `admin/auth.test.ts` (hız sınırı)             | ✅                         |
| GVN-02 | G   | Yüksek | 2FA isteğe bağlıydı                                               | Tüm admin hesaplarında zorunlu (karar 2026-11-20)                                                                        | `admin/auth.test.ts` (2FA olmadan oturum yok) | ✅                         |
| GVN-03 | D   | Yüksek | Eski: cron uçları internete açık (bearer secret)                  | İşler CLI ile, HTTP ucu yok                                                                                              | —                                             | 📋 Faz 6                   |
| GVN-04 | D   | Kritik | Eski: mail API anahtarı (`settings.resend_api_key`) veritabanında | Sırlar yalnız ortam değişkeninde; DB'de sır kolonu yok                                                                   | Şema testi                                    | ✅ (şemada sır kolonu yok) |
| GVN-05 | K   | Yüksek | Refresh token hash'li, hesap kilidi, TOTP secret şifreli          | Opak oturum token'ı (hash), 15 dk yenileme + tekrar kullanım tespiti, hesap ve 2FA kilidi, secret AES-256-GCM (ADR 0011) | `admin/auth.test.ts`, `security.test.ts`      | ✅                         |
| GVN-06 | K   | Yüksek | SSRF koruması (iCal, KTB, geocode)                                | Tek korumalı HTTP istemcisi                                                                                              | API testi                                     | 📋 Faz 6                   |

## 8a. Bölgeler (ADR 0009)

| ID     | Tür | Önem   | Madde                                                                       | Çözüm                                                                                  | Test                                      | Durum              |
| ------ | --- | ------ | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------ |
| BLG-01 | G   | Yüksek | Eski: konum tek seviye; "Kaş" araması Kalkan'daki villaları bulmuyordu      | `regions` ağacı (`parent_id` + trigger'lı `path`); alt ağaç sorgusu GIN indeksli       | `regions.integration.test.ts`             | ✅ (DB)            |
| BLG-02 | G   | Kritik | Ağaç bozulamaz: döngü, yetim düğüm, elle değiştirilmiş yol                  | Trigger: döngü/sınır reddi, `path`/`depth` yalnız trigger yazar, ağaç işlem kilidi     | `regions.integration.test.ts` (eşzamanlı) | ✅ (DB)            |
| BLG-03 | G   | Yüksek | Taşımada alt bölgeler tutarlı kalmalı                                       | Aynı transaction'da alt ağaç yol güncellemesi; domain `validateRegionMove` ön kontrolü | DB + `regions/tree.test.ts`               | ✅                 |
| BLG-04 | G   | Orta   | Derinlik sınırı (6 seviye)                                                  | DB CHECK + trigger; domain `MAX_REGION_DEPTH`                                          | aynı                                      | ✅                 |
| BLG-05 | G   | Yüksek | Dil bazında ad, açıklama, SEO alanları ve slug; varsayılan dilde ad zorunlu | `region_translations`; ertelenmiş kısıt trigger'ı; varsayılan dil değişiminde kontrol  | `regions.integration.test.ts`             | ✅ (DB)            |
| BLG-06 | G   | Orta   | Pasif bölge ve alt bölgeleri sitede görünmez                                | `regions_effective` görünümü; domain `isEffectivelyActive`                             | aynı                                      | ✅ (DB) · 📋 Faz 4 |
| BLG-07 | G   | Yüksek | Bölge silinince villa/alt bölge yetim kalmamalı                             | FK `RESTRICT`; admin önce taşır                                                        | aynı                                      | ✅                 |
| BLG-08 | G   | Orta   | Admin ağaç görünümü, sürükle-bırak taşıma, alt bölge ekleme                 | API (Faz 4) + admin ekranı (Faz 7)                                                     | API + bileşen testi                       | 📋 Faz 4/7         |
| BLG-09 | G   | Orta   | Bölge taşınınca arama önbelleği, menü ve site haritası güncel kalmalı       | Taşıma olayı → önbellek anahtarı geçersiz kılma                                        | API testi                                 | 📋 Faz 4           |

## 8b. Yetkilendirme (ADR 0010)

| ID     | Tür | Önem   | Madde                                                                            | Çözüm                                                                                  | Test                                                                 | Durum                  |
| ------ | --- | ------ | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ---------------------- |
| YTK-01 | D   | Kritik | Eski: kullanıcıda izin dizisi; rol yok, yetki değişikliği denetlenmiyor          | `permissions`, `roles`, `role_permissions`, `user_roles`; her değişiklik denetim kaydı | `authz.integration.test.ts`                                          | ✅ (DB)                |
| YTK-02 | G   | Kritik | Yetki yükseltme: kimse sahip olmadığı izni veremez, kendi yetkisini değiştiremez | Domain kontrolü + DB trigger'ı (API hatasında bile)                                    | `authorization/evaluate.test.ts`, DB                                 | ✅ (domain + DB + API) |
| YTK-03 | G   | Kritik | Son aktif Super Admin silinemez, pasife alınamaz, rolü alınamaz                  | DB trigger'ı + işlem kilidi (eşzamanlı düşürme)                                        | `authz.integration.test.ts`                                          | ✅                     |
| YTK-04 | G   | Yüksek | Roller kodda sabit değil; Super Admin rol oluşturur/düzenler                     | `roles` tablosu; yalnız Super Admin rolü korumalı                                      | aynı                                                                 | ✅ (DB + API)          |
| YTK-05 | G   | Yüksek | Kullanıcıya özel ek izin/kısıtlama; kısıtlama kazanır; süreli olabilir           | `user_permission_overrides` (gerekçe zorunlu)                                          | domain + DB                                                          | ✅                     |
| YTK-06 | G   | Kritik | Varsayılan ret: izin bildirmeyen API ucu olmamalı                                | Rota tanımında zorunlu izin + rota tarama testi                                        | `admin/rbac.test.ts` (rota tarama, 401/403 taraması)                 | ✅                     |
| YTK-07 | G   | Kritik | Kişisel veri ayrı izinle (`guests.view_pii`); izni olmayana maskeli              | Servis katmanında maskeleme                                                            | API testi                                                            | 📋 Faz 5               |
| YTK-08 | G   | Yüksek | İzin değişikliği oturumu kapatmadan anında etkili olmalı                         | `users.authz_version` + Redis önbellek anahtarı                                        | DB (sürüm artışı) + `admin/rbac.test.ts` (aynı oturumda anında etki) | ✅                     |
| YTK-09 | G   | Orta   | Arayüz izinlere göre şekillenir (menü, buton)                                    | `/me` etkin izinler; yalnız deneyim, güvenlik API'de                                   | Bileşen testi                                                        | 📋 Faz 7               |
| YTK-10 | G   | Yüksek | Kod ile veritabanındaki izin kataloğu ayrışmamalı                                | Katalog domain'de; migration üretici; eşitlik testi                                    | `authz.integration.test.ts`                                          | ✅                     |

## 9. Arayüz ve deneyim

| ID     | Tür | Önem | Madde                                                               | Çözüm                 | Test               | Durum    |
| ------ | --- | ---- | ------------------------------------------------------------------- | --------------------- | ------------------ | -------- |
| ARY-01 | G   | Orta | Public site varsayılan olarak sıfır JS; etkileşim adalarla          | Astro + React adaları | Performans bütçesi | 📋 Faz 8 |
| ARY-02 | G   | Orta | Admin'de alan bazlı hata mesajları (VALIDATION_FAILED → form alanı) | `ApiErrorBody.issues` | Bileşen testi      | 📋 Faz 7 |

---

## Verilen kararlar

| ID     | Konu                                 | Karar (2026-11-20)                                                                                                                                   | Uygulama                                             |
| ------ | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| KRR-01 | Gizli villa bağlantısı               | Token yalnız SHA-256 hash olarak saklanır; bir kez gösterilir, kaybolursa yenisi üretilir                                                            | `villas.private_access_token_hash` ✅ · servis Faz 4 |
| KRR-12 | Azami gece sınırı admin kayıtlarında | Uygulanır (admin yalnız geçmiş tarih girebilir)                                                                                                      | `adminStayPolicy` ✅                                 |
| KRR-13 | Bölge derinliği                      | En fazla 6 seviye                                                                                                                                    | DB CHECK + trigger, `MAX_REGION_DEPTH` ✅            |
| KRR-14 | Pasif bölgedeki villalar             | Villalar görünmeye devam eder; bölge sayfası ve filtre seçeneği gizlenir                                                                             | `regions_effective` ✅ · arama/sayfa Faz 4/8         |
| KRR-15 | Bölge URL yapısı                     | Dil içinde sabit, düz slug (`/tr/bolge/kalkan`); taşımada URL değişmez                                                                               | `region_translations` (locale, slug) benzersiz ✅    |
| KRR-17 | Rol oluşturma ve düzenleme           | Yalnız Super Admin (`roles.create/update/delete` başka role verilmez)                                                                                | Başlangıç rolleri + DB yükseltme koruması ✅         |
| KRR-18 | Yayın öncesi içerik girişi           | Admin panelinden; toplu içe aktarım şimdilik yok                                                                                                     | Faz 7                                                |
| KRR-16 | Başlangıç rol-izin matrisi           | Onaylandı: yönet izinleri ayrıştırıldı; Görüntüleyici yalnız operasyonel; Editör yayınlamaz/silmez; ödeme onayı yalnız Finans ve Admin               | `veritabani-tasarimi.md` §5 ✅                       |
| KRR-20 | Super Admin hesabının korunması      | Silme, pasife alma, e-posta, şifre ve 2FA sıfırlama yalnız başka bir Super Admin; "şifremi unuttum" Super Admin'e kapalı (acil durum: sunucu komutu) | DB trigger + API ✅                                  |
| KRR-19 | Villa–bölge ilişkisi                 | Her villa tek bir (en özel) bölgeye bağlı; üst bölgeler aramada otomatik kapsanır                                                                    | `villas.region_id` + alt ağaç sorgusu ✅             |

## Karar bekleyen konular

Bu bölümdeki her madde kullanıcı kararı gelene kadar uygulanmaz (çalışma prensibi 9).
KRR-02 … KRR-11 veri taşıma kapsamdan çıkarıldığı için kapatıldı (ADR 0008).

| ID     | Konu                                | Seçenekler                                                                                     | Önerim                                    |
| ------ | ----------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------- |
| KRR-21 | Editör villa görseli silebilsin mi? | (a) Hayır: Editör görsel yükler/düzenler, silme Admin'de (şu anki) · (b) Evet (`media.delete`) | (a); gerekirse Super Admin panelden verir |
