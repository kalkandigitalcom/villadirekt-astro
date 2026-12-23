# Domain Katmanı: İş Kuralları Envanteri

`@villa/domain` paketine alınacak kurallar. Kaynak: referans projedeki kod, migration'lar ve testler.
Her kural Faz 1'de saf fonksiyon olarak yazılır ve eski testlerden türetilen davranış testleriyle korunur.

İşaretler: ✅ aynen korunur · 🔧 bilinçli olarak düzeltilir · 📌 kararla netleşti (2026-11-20)

> **Faz 1 durumu:** Aşağıdaki kurallar `packages/domain/src` altında uygulandı ve testlidir. Modül sütunu kodun yerini gösterir.

## 1. Takvim (`calendar`)

- ✅ Konaklama **yarı açık** aralıktır: `[giriş, çıkış)`. Çıkış günü gece sayılmaz; aynı gün yeni giriş yapılabilir.
- ✅ Gece sayısı = çıkış − giriş (gün).
- 🔧 Tarihler `CalendarDate` ("YYYY-MM-DD") olarak tutulur; JS `Date` ve saat dilimi kullanılmaz.
  Eskiden doğruluk sunucunun `Europe/Istanbul` saat diliminde çalışmasına bağlıydı.
- ✅ "Bugün" iş kuralları için **Europe/Istanbul** takvim günüdür (geçmiş harici olaylar, satılamayan
  geçmiş günler). Saat dışarıdan parametre olarak verilir (test edilebilirlik).
- 🔧 Fiyat ve indirim aralıkları da yarı açık olur (eskiden kapalı `[başlangıç, bitiş]`).
  Admin arayüzü kullanıcıya yine "son gün dahil" gösterir; dönüşüm tek bir yerde yapılır.

## 2. Para ve kur (`money`)

- 🔧 Tutarlar kuruş cinsinden tam sayı (`Money { minor, currency }`). Float yok.
- ✅ Desteklenen para birimleri: TRY, USD, EUR, GBP.
- ✅ Kur dönüşümü TRY üzerinden yapılır (X → TRY → Y). Kurlar "1 birim = N TRY" biçimindedir.
- 🔧 Kur yoksa / 0 / geçersizse **hata** (eskisi sessizce 1:1 çeviriyordu).
- 🔧 Yuvarlama: dönüşüm sonrası tek noktada, kuruşa, "half-up". Eskiden her gece ayrı `toFixed(2)`
  yapılıyordu; yeni sistemde önce orijinal para biriminde toplanır, sonra bir kez çevrilir.
  📌 **Karar:** Kabul. Eşdeğerlik testinde 210 fiyatlı senaryonun 114'ü birebir aynı, kalanlarda fark
  en fazla 8 kuruş (21 gecelik, yabancı para birimli konaklama).

## 3. Fiyatlandırma (`pricing`)

### Gecelik fiyat

- ✅ Her gece için o geceyi kapsayan fiyat aralığının fiyatı ve para birimi kullanılır.
- 🔧 Aynı villada çakışan fiyat aralıkları **yasak** (veritabanı EXCLUDE). Eskiden "dizideki ilk" kazanıyordu.
- ✅ **Fail-closed kapsama:** seçilen aralıkta fiyatı olmayan tek gece varsa fiyat hesaplanamaz,
  rezervasyon alınamaz, kartta fiyat gösterilmez ("fiyat sorunuz").
- ✅ "…'den başlayan" fiyatı: villanın pozitif en düşük gecelik fiyatı (dönüşümsüz, kendi para biriminde).

### İndirim / özel fiyat

- ✅ İndirim fiyatın **üzerine** ayrı bir katman olarak uygulanır; yalnız konaklama tutarını etkiler
  (temizlik ve havuz ısıtmayı etkilemez).
- ✅ `percent`: o gecenin fiyatı × (1 − oran/100).
- ✅ `fixed`: o gecenin **nihai özel fiyatı** = girilen değer (normal fiyattan düşülmez).
  Normalden yüksek özel fiyat geçerlidir. Farklı para birimindeyse villanın fiyat para birimine çevrilir.
- ✅ Sonuç asla 0'ın altına düşmez.
- ✅ Kapsama kontrolü indirim **öncesi** fiyata bakar (indirimin 0'a düşürdüğü gece "fiyatsız" sayılmaz).
- 🔧 Aynı villada çakışan indirim aralıkları yasak.
- ✅ Rezervasyonda indirim snapshot'ı saklanır: uygulandı mı, tip, değer, para birimi,
  indirimsiz konaklama toplamı (TRY), indirim tutarı (TRY). Snapshot, aralıktaki **ilk** indirimli
  gecenin indirim kaydını taşır.

### Ek ücretler

- ✅ **Temizlik ücreti:** limit tanımsız/0 ise her rezervasyonda alınır; tanımlıysa yalnız
  `gece < limit` olduğunda alınır.
- ✅ **Havuz ısıtma:** misafir seçerse `gece × gecelik ücret`. Villa için aktif aylar tanımlıysa
  konaklamanın **tüm geceleri** aktif aylarda olmalı; tek gece dışarıdaysa ısıtma sunulmaz.
  Aktif ay listesi tanımsızsa 12 ay aktiftir; boş liste hiçbir ay aktif değil demektir.

### Toplam ve ödeme

- ✅ Toplam = konaklama + temizlik + havuz ısıtma.
- ✅ Ön ödeme = **konaklama bedeli** × ön ödeme oranı / 100 (temizlik ve ısıtma hariç).
  📌 **Karar:** Ön ödeme tam birime yuvarlanır (12.345,60 → 12.346). `roundToMajorUnit`
- ✅ Ön ödeme oranı önceliği: villaya özel oran → site ayarı → %20.
- ✅ Kalan = toplam − ön ödeme.
- ✅ Ödeme tercihi: `prepayment` | `full_payment`.
- ✅ Hasar depozitosu: villanın para biriminde tutar + rezervasyon anındaki TRY karşılığı (snapshot).
  Toplama dahil değildir; ayrı gösterilir.
- ✅ Komisyon: rezervasyon anındaki villa komisyon oranı × **genel toplam (TRY)**; oran tanımsız veya
  0–100 dışındaysa %20. Snapshot olarak saklanır.
- 🔧 Depozitonun TRY karşılığı için kur yoksa değer `null` olur (eskisi 0 yazıyordu).

### Sunucu otoritesi

- ✅ Public rezervasyonda istemci **tutar göndermez**. Sunucu fiyatı villa fiyatları, indirimler,
  villa ücretleri ve güncel kurla yeniden hesaplar. (Eskiden istemci gönderiyor, sunucu düzeltiyordu.)
- ✅ Admin "özel fiyat" girebilir (custom price + not); bu durumda tutar admin'den gelir, denetim kaydı tutulur.

## 4. Doluluk (`availability`)

- ✅ Takvimi kapatan kaynaklar: `pending` ve `confirmed` rezervasyonlar, manuel (sahip) blokları,
  **aktif** harici takvim olayları. `rejected` ve `cancelled` takvimi açar.
- ✅ Geçmişte bitmiş harici olaylar yok sayılır (bugün = Europe/Istanbul).
- ✅ Çakışma kontrolü yarı açık aralıkla: `a.başlangıç < b.bitiş && a.bitiş > b.başlangıç`.
- ✅ Bir gün, o gecenin fiyatı yoksa "satışa kapalı" görünür.
- ✅ **Seçilebilirlik:** konaklamanın tüm geceleri VE çıkış gününün kendi gecesi fiyatlı olmalıdır
  (fiyatsız güne giriş de çıkış da yapılamaz). Fiyat hesabı çıkış gününü ücretlendirmez.
- ✅ Arama: tarih verilmişse dolu villalar elenir; fiyat kapsaması eksik villalar da elenir.

## 5. Konaklama kuralları (`stay-rules`)

- ✅ Minimum konaklama: seçilen gece sayısı ≥ villanın minimum gecesi.
  İstisna: iki dolu blok arasındaki boşluğu **tam dolduran** seçim minimumdan kısa olsa da geçerlidir.
- ✅ **Orphan-gap kuralı** (ayarla açılır/kapanır, yalnız minimum ≥ 2 iken): seçim, önünde veya
  arkasında `0 < boşluk < minimum` gece bırakamaz. Sol sınır: bugün veya önceki dolu gece.
- ✅ **Kısa boşluklar:** 2–6 gecelik boş aralıklar, 6 aylık ufukta, ay bazında gruplanır.

## 6. Rezervasyon (`reservation`)

- ✅ Durumlar: `pending → confirmed | rejected | cancelled`, `confirmed → cancelled`.
  📌 **Karar:** `rejected → pending` ve `cancelled → pending` (yeniden açma) **takvim boşsa** mümkündür;
  servis aynı transaction'da çakışma kontrolü yapar. Reddedilen/iptal edilen rezervasyon doğrudan
  onaylanamaz. `confirmed → pending/rejected` yoktur.
- ✅ **Onay kuralı:** alınan tutar > 0 olmadan `confirmed` yapılamaz.
- ✅ "Ödemeyi onayla" işlemi atomik olarak: alınan tutar kaydı + `confirmed` + ödeme linki `paid`.
- ✅ Ödeme linki durumları: `pending → sent → paid | expired`. Yalnız kredi kartı yönteminde link;
  havale ve Western Union için hesap bilgisi maili.
- ✅ Rezervasyon kodu (ör. `REZ-2026-0042`) veritabanı tarafında üretilir; kuralı Faz 2'de şemayla birlikte.
- 🔧 Public talep tarihleri: tam `YYYY-MM-DD`, en az 1 gece, **giriş bugünden önce olamaz**
  (eskisi girişi geçmişte olan aralığa izin veriyordu).
- 📌 **Karar (2026-11-20):** Geçmiş tarih kontrolü yalnız public taleplerde; admin geçmiş tarihli kayıt
  girebilir (`publicStayPolicy` / `adminStayPolicy`).
- 📌 **Karar (2026-11-20):** Azami gece bir **sistem parametresidir** (`site_settings.max_stay_nights`,
  varsayılan 90, izin verilen aralık 1–365). Admin kayıtlarına da uygulanır (❓ KRR-12).
- ✅ Admin, düzenlediği rezervasyonun kendi gecelerini doluluk ve fiyat kapsaması kontrolünden muaf tutar.
- ✅ Misafir: ad, telefon (+ ikinci telefon; uluslararası E.164), e-posta, kimlik **veya** pasaport (yabancı uyruk),
  ülke/şehir/adres, kişi sayısı (villa kapasitesini aşamaz), misafir isimleri, şartları kabul.
- ✅ Tarih/villa değişince fiyat yeniden hesaplanır (özel fiyat değilse); havuz ısıtma seçimi
  yeni aralık için geçersizse sıfırlanır.

## 7. Diğer kurallar

- ✅ **KTB belge numarası** biçim doğrulaması (Faz 1). Lisans durum makinesi KTB entegrasyonuyla birlikte **Faz 6**'da.
- ~~**Kiraligim** aralık birleştirme ve webhook imza doğrulaması~~ — entegrasyon kaldırıldı (23.12.2026).
- ✅ **Dil kuralları:** varsayılan dil kapatılamaz/silinemez; varsayılan dil yalnız aktif bir dile
  değiştirilebilir. Çevirisi olmayan içerik o dilde yayınlanmaz (TR sızıntısı yok) — kesin kural Faz 4'te.
- ✅ **Arama metni normalizasyonu** (Türkçe karakter katlama) — Faz 1.
- ✅ **AI arama ayrıştırıcısı** (TR/EN/DE doğal dil → filtre, ~2.800 satır sözlük + ayrıştırıcı) saf olduğu için
  domain'e (`search`) alınacak; ancak arama özelliğiyle birlikte **Faz 8**'de yeniden tasarlanır.
- ✅ Paylaşım token'ları: tahmin edilemez (≥ 128 bit), süreli olanlar süre sonunda geçersiz.

## Domain'e ALINMAYANLAR

- Veritabanı erişimi, HTTP, mail gönderimi, dosya yükleme (bunlar API servislerinde).
- Arayüz biçimlendirmesi (etiketler, renkler, sözlük metinleri) — `i18n` paketi ve uygulamalar.
- Önbellek ve yeniden doğrulama mantığı.

## Modül haritası (Faz 1)

| Modül          | Dosyalar                                                 | Başlıca dışa açık fonksiyonlar                                                                                                                                                           |
| -------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `calendar`     | `calendar-date.ts`, `date-range.ts`                      | `parseCalendarDate`, `addDays`, `addMonths`, `todayIn`, `dateRange`, `fromInclusive`, `overlaps`, `findOverlap`                                                                          |
| `money`        | `money.ts`, `exchange.ts`                                | `money`, `fromDecimal`, `percentOf`, `roundToMajorUnit`, `exchangeRates`, `convert`, `convertAndSum`                                                                                     |
| `pricing`      | `rules.ts`, `quote.ts`, `payment.ts`                     | `quoteStay`, `isStayPriceSelectable`, `applyDiscount`, `validatePeriods`, `startingPrice`, `paymentPlan`, `resolvePrepaymentRate`                                                        |
| `availability` | `blocks.ts`                                              | `findConflicts`, `isAvailable`, `mergeBlocks`, `occupiedNights`, `isPastExternalEvent`                                                                                                   |
| `stay-rules`   | `stay-rules.ts`, `short-gaps.ts`                         | `evaluateStayRules`, `findShortGaps`                                                                                                                                                     |
| `reservation`  | `status.ts`, `payment.ts`, `deposit.ts`, `stay-dates.ts` | `planStatusChange`, `canConfirm`, `confirmPayment`, `canChangePaymentLink`, `paymentRequestKind`, `commissionFor`, `depositSnapshot`, `parseStay`, `publicStayPolicy`, `adminStayPolicy` |
| `guest`        | `guest.ts`                                               | `isValidIdentityOrPassport`, `normalizePhone`, `isValidEmail`, `isValidGuestCount`                                                                                                       |
| `catalog`      | `ktb.ts`                                                 | `normalizeKtbDocumentNumber`                                                                                                                                                             |
| `search`       | `normalize.ts`                                           | `normalizeSearchText`                                                                                                                                                                    |

## Diğer kararlar (2026-11-20)

- 📌 Tüm admin hesaplarında iki adımlı doğrulama (2FA) **zorunlu** — Faz 3'te uygulanır.
