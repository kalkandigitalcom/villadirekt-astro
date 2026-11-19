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

| ID     | Tür | Önem   | Madde                                                                      | Çözüm                                                                                   | Test                                              | Durum                           |
| ------ | --- | ------ | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------- |
| PRA-01 | D   | Kritik | Eski: tutarlar float; her gece ayrı `toFixed(2)`                           | Kuruş cinsinden tam sayı `Money`; DB'de `bigint`                                        | `money.test.ts`, `values.test.ts` (ETL `toMinor`) | ✅ (domain + DB) · 📋 ETL Faz 9 |
| PRA-02 | D   | Kritik | Eski: kur yoksa/0 ise **sessizce 1:1** çeviri → makul görünen yanlış fiyat | Kur yoksa `MISSING_EXCHANGE_RATE` hatası; tahmini/0 değer üretilmez (karar: 2026-11-20) | `money/exchange.test.ts`                          | ✅                              |
| PRA-03 | K   | Yüksek | Çapraz kur TRY üzerinden                                                   | `convert` (BigInt, tek yuvarlama)                                                       | `exchange.test.ts`                                | ✅                              |
| PRA-04 | G   | Orta   | Kur geçmişi tutulmuyor; rezervasyondaki kurun kaynağı izlenemiyor          | `exchange_rate_history` tablosu + rezervasyonda kur snapshot'ı                          | DB testi                                          | ✅ (tablo) · 📋 kayıt Faz 6     |
| PRA-05 | D   | Yüksek | Eski: depozitonun TRY karşılığı kur yoksa 0 yazılıyordu                    | `inTry: null`; gösterim "kur yok"                                                       | `reservation/payment.test.ts`                     | ✅                              |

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

| ID     | Tür | Önem   | Madde                                                                                             | Çözüm                                                                                        | Test                                                      | Durum                                                         |
| ------ | --- | ------ | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------- |
| VRT-01 | D   | Kritik | Eski: 22 çekirdek tablonun tanımı depoda yok; migration'lar elle uygulanıyor; ledger yok          | Drizzle şeması tek kaynak; üretilen migration'lar commit'lenir; deploy'da otomatik uygulanır | `schema.integration.test.ts` (sıfırdan + tekrar uygulama) | ✅ · 📋 dökümle uzlaştırma                                    |
| VRT-02 | D   | Yüksek | Eski: `mail_logs` tablosu kodda kullanılıyor ama hiçbir yerde tanımlı değil                       | Şema dökümünden doğrulanıp yeni şemada tanımlanacak                                          | —                                                         | 🔨 dökümle doğrulanacak                                       |
| VRT-03 | D   | Orta   | Eski: tip dosyası ile kod kaymış (`villa_rules` ↔ `rule_items`)                                   | Tipler şemadan türetilir (Drizzle), elle tip yok                                             | Typecheck (tipler şemadan)                                | ✅                                                            |
| VRT-04 | D   | Yüksek | Eski: dil listesi her çeviri tablosunda `CHECK (locale IN ('tr','en','de'))` olarak tekrarlanıyor | Çeviri tablolarında `locale` → `locales(code)` yabancı anahtarı                              | `schema.integration.test.ts`                              | ✅                                                            |
| VRT-05 | D   | Yüksek | Eski: içerik dili geçişi yarım (TR ana tabloda, EN/DE çeviride, ayna trigger'ları)                | Baştan simetrik model: çevrilebilir tüm alanlar her dil için çeviri tablosunda               | DB + ETL testi                                            | ✅ (şema) · 📋 ETL Faz 9                                      |
| VRT-06 | D   | Orta   | Eski: `replace_*` PL/pgSQL fonksiyonları (sil + ekle)                                             | Servis transaction'ı; DB fonksiyonu gerekmez                                                 | Servis testi                                              | 📋 Faz 4                                                      |
| VRT-07 | D   | Yüksek | Eski: `SECURITY DEFINER` fonksiyonlar, `auth.uid()` kalıntısı                                     | Yetki uygulamada; DB'de DEFINER fonksiyon yok                                                | `schema.integration.test.ts`                              | ✅                                                            |
| VRT-08 | G   | Orta   | `updated_at` bazı tablolarda trigger'la, bazılarında hiç güncellenmiyor                           | Tüm tablolarda tek tip `updated_at` trigger'ı                                                | `schema.integration.test.ts` (her tablo taranır)          | ✅                                                            |
| VRT-10 | D   | Yüksek | Eski: geçersiz durum geçişi ve ödemesiz onay yalnız uygulamada engelleniyordu                     | Durum geçiş tablosu ve onay kuralı DB'de de (trigger + CHECK)                                | `availability.integration.test.ts`                        | ✅                                                            |
| VRT-11 | G   | Orta   | Rezervasyon kodu depoda olmayan bir trigger'la üretiliyordu                                       | Kod üretimi migration'da; yıl bazlı sayaç, eski kodlar korunur                               | `availability.integration.test.ts`                        | ✅                                                            |
| VRT-12 | D   | Orta   | Eski: `SECURITY DEFINER` fonksiyonlar, `auth.uid()` kalıntısı, ayna trigger'ları                  | Kaldırıldı; yerleri servis ve basit trigger'lar                                              | `schema.integration.test.ts`                              | ✅                                                            |
| VRT-13 | G   | Orta   | Denetim kaydı değiştirilebiliyordu                                                                | Ekleme-yalnız; silme yalnız saklama işine                                                    | `schema.integration.test.ts`                              | ✅                                                            |
| VRT-14 | D   | Orta   | Eski oturumlar yeni sisteme taşınmaz; geçişte tüm adminler yeniden giriş yapar                    | Bilinçli (güvenli varsayılan)                                                                | —                                                         | ✅                                                            |
| VRT-09 | D   | Kritik | Kayıt ID'leri değişmemeli, veri kaybı olmamalı (kullanıcı şartı)                                  | ETL id'leri korur; satır/para/doluluk eşdeğerlik raporu                                      | `apps/legacy-import/test` (37 test)                       | ✅ (tasarım + dönüşüm fonksiyonları) · 📋 aktarım aracı Faz 9 |

## 8. Güvenlik

| ID     | Tür | Önem   | Madde                                                             | Çözüm                                                     | Test       | Durum                      |
| ------ | --- | ------ | ----------------------------------------------------------------- | --------------------------------------------------------- | ---------- | -------------------------- |
| GVN-01 | D   | Kritik | Eski: rate limit Redis yoksa **açık mod** (limit yok)             | Redis zorunlu; yoksa API açılmaz                          | API testi  | 📋 Faz 3                   |
| GVN-02 | G   | Yüksek | 2FA isteğe bağlıydı                                               | Tüm admin hesaplarında zorunlu (karar 2026-11-20)         | Auth testi | 📋 Faz 3                   |
| GVN-03 | D   | Yüksek | Eski: cron uçları internete açık (bearer secret)                  | İşler CLI ile, HTTP ucu yok                               | —          | 📋 Faz 6                   |
| GVN-04 | D   | Kritik | Eski: mail API anahtarı (`settings.resend_api_key`) veritabanında | Sırlar yalnız ortam değişkeninde; DB'de sır kolonu yok    | Şema testi | ✅ (şemada sır kolonu yok) |
| GVN-05 | K   | Yüksek | Refresh token hash'li, hesap kilidi, TOTP secret şifreli          | Aynı model + refresh rotasyonunda tekrar kullanım tespiti | Auth testi | 📋 Faz 3                   |
| GVN-06 | K   | Yüksek | SSRF koruması (iCal, KTB, geocode)                                | Tek korumalı HTTP istemcisi                               | API testi  | 📋 Faz 3                   |

## 9. Arayüz ve deneyim

| ID     | Tür | Önem | Madde                                                               | Çözüm                 | Test               | Durum    |
| ------ | --- | ---- | ------------------------------------------------------------------- | --------------------- | ------------------ | -------- |
| ARY-01 | G   | Orta | Public site varsayılan olarak sıfır JS; etkileşim adalarla          | Astro + React adaları | Performans bütçesi | 📋 Faz 8 |
| ARY-02 | G   | Orta | Admin'de alan bazlı hata mesajları (VALIDATION_FAILED → form alanı) | `ApiErrorBody.issues` | Bileşen testi      | 📋 Faz 7 |

---

## Karar bekleyen konular

Bu bölümdeki her madde kullanıcı kararı gelene kadar uygulanmaz (çalışma prensibi 9).
"Döküm" işaretli maddeler canlı şema dökümü ve satır sayılarıyla birlikte netleşecek.

| ID     | Konu                                                                                           | Seçenekler                                                                                                                                                                                                                   | Öneri                        |
| ------ | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| KRR-01 | Gizli villa bağlantısı token'ı nasıl saklansın?                                                | (a) Düz metin: admin bağlantıyı istediği zaman tekrar görür · (b) Hash: veritabanı sızsa bile bağlantılar ele geçmez, ama admin bağlantıyı tekrar göremez, gerekirse yenisini üretir (eski bağlantılar çalışmaya devam eder) | (b)                          |
| KRR-02 | Eski `villa.price` kolonu (tek fiyat alanı) ne işe yarıyor?                                    | Fiyatlar `villa_prices`'ta; bu kolon kullanım dışıysa aktarılmaz                                                                                                                                                             | Döküm + kullanım analizi     |
| KRR-03 | Bitiş tarihi boş (açık uçlu) fiyat dönemi var mı, nasıl yorumlanmalı?                          | Yeni sistemde her dönemin bitişi olmalı; varsa elle bitiş tarihi verilmeli                                                                                                                                                   | Döküm + veri sayısı          |
| KRR-04 | Metin havuz ölçülerinden sayıya çevrilemeyenler                                                | (a) Elle düzeltilip aktarılır · (b) Ölçü boş bırakılır ve rapor admin'e verilir                                                                                                                                              | (a)                          |
| KRR-05 | Eski aktivite ve mail kayıtlarının ne kadarı aktarılsın?                                       | (a) Tümü · (b) Son 12 ay (eskisi arşiv dosyası olarak saklanır)                                                                                                                                                              | (a) veri kaybı olmaması için |
| KRR-06 | "Onaylandı" durumunda ama alınan tutarı 0 olan eski rezervasyonlar (yeni kural DB'de engeller) | Varsa: (a) tutar elle girilir · (b) bu kayıtlar için durum "pending" yapılır                                                                                                                                                 | Döküm + veri sayısı          |
| KRR-07 | Çeviri satırlarının kendi vekil id'leri                                                        | Hiçbir yerden referans almıyorlar; yeni şemada (kayıt, dil) bileşik anahtar. Bu id'ler korunmaz, içerik eksiksiz aktarılır                                                                                                   | Onay                         |
| KRR-08 | Başka alan adında barındırılan villa görselleri                                                | (a) R2'ye kopyalanır · (b) Aktarım durur, elle karar                                                                                                                                                                         | (a)                          |
| KRR-09 | `payment_methods.type = 'cash'` kullanılıyor mu?                                               | Şemada destekleniyor; kullanılmıyorsa kaldırılır                                                                                                                                                                             | Döküm                        |
| KRR-10 | `manual_reservations.status` alanının anlamı                                                   | Sahip blokları için durum yeni modelde yok; anlamı öğrenilmeli                                                                                                                                                               | Döküm + veri                 |
| KRR-11 | Eski `total_price` / `total_price_try` / `original_price` anlamları                            | Snapshot eşlemesi buna göre kesinleşir                                                                                                                                                                                       | Döküm + örnek veri           |
| KRR-12 | Azami gece sınırı admin kayıtlarına da uygulansın mı?                                          | (a) Evet (şu anki uygulama) · (b) Admin sınırı aşabilir, uyarı görür                                                                                                                                                         | (a)                          |
