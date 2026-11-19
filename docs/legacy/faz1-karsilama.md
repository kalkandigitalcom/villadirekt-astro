# Faz 1 — Eski Test Karşılama Listesi

Envanterde "Domain" olarak sınıflanan 90 eski test dosyasının Faz 1 sonundaki durumu.
"Karşılandı" = dosyanın koruduğu iş kuralı yeni domain testlerinde davranış olarak doğrulanıyor.
Eski dosyadaki kablolama (payload alan adları, React state, mail tetikleme sırası) taşınmaz.

## Özet

| Durum                                                      |  Dosya |
| ---------------------------------------------------------- | -----: |
| Karşılandı (Faz 1)                                         |     32 |
| Kuralı Faz 1'de, kullanım senaryosu Faz 5'te (API servisi) |     26 |
| Faz 4 / 7 — katalog ve admin form yardımcıları             |     11 |
| Faz 6 — entegrasyonlar (KTB, Kiraligim)                    |      4 |
| Faz 8 — arama, etiketler, public arayüz                    |     17 |
| **Toplam**                                                 | **90** |

## Karşılandı (Faz 1)

| Eski dosya                                                                      | Yeni test                                                                                 |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `price-engine.test.ts`                                                          | `pricing/quote.test.ts`, `pricing/rules.test.ts`, `pricing/payment.test.ts`, `calendar/*` |
| `price-engine-missing-coverage.test.ts`                                         | `pricing/quote.test.ts` → "fail-closed fiyat kapsaması"                                   |
| `price-coverage.test.ts`                                                        | `pricing/rules.test.ts` → kapsama + seçilebilirlik                                        |
| `currency.test.ts`                                                              | `money/exchange.test.ts` (🔧 kur yoksa 1:1 yerine hata)                                   |
| `admin-calendar-daily-price.test.ts`                                            | `pricing/quote.test.ts` → `nightly` (gece bazında fiyat + indirim)                        |
| `damage-deposit/damage-deposit.helper.test.ts`                                  | `reservation/payment.test.ts` → depozito snapshot                                         |
| `date-range.test.ts`                                                            | `calendar/date-range.test.ts` (uç uca aralıklar)                                          |
| `availability-validator.test.ts`                                                | `reservation/status.test.ts`, `calendar/calendar-date.test.ts`                            |
| `external-calendar-past-events.test.ts`                                         | `availability/blocks.test.ts` → geçmiş olay kuralı                                        |
| `useBookingEngine.pool-heating.test.ts`                                         | `pricing/quote.test.ts` → havuz ısıtma ay kuralı                                          |
| `ktb/ktb-document-number.test.ts`                                               | `catalog/ktb.test.ts`                                                                     |
| `search/normalize-search-text.test.ts`                                          | `search/normalize.test.ts`                                                                |
| `reservation-helpers/detectConfirmTransition.test.ts`                           | `reservation/status.test.ts` → onay kuralı                                                |
| `reservation-helpers/normalizeStatusKey.test.ts`                                | `reservation/status.test.ts` (durum tipi zorunlu)                                         |
| `reservation-service/commission.test.ts`                                        | `reservation/payment.test.ts` → komisyon                                                  |
| `reservation-service/conflict.test.ts`                                          | `availability/blocks.test.ts` → çakışma (DB hata eşlemesi Faz 5)                          |
| `reservation-service/deposit-currency.price-verify.test.ts`                     | `reservation/payment.test.ts`                                                             |
| `reservation-service/deposit-verify.test.ts`                                    | `reservation/payment.test.ts`                                                             |
| `reservation-service/pool-heating-verify.test.ts`                               | `pricing/quote.test.ts` → havuz ısıtma                                                    |
| `reservation-service/price-verify.discount.test.ts`                             | `pricing/quote.test.ts` → indirim                                                         |
| `reservation-service/price-verify.discount-snapshot.test.ts`                    | `pricing/quote.test.ts` → `discount` snapshot                                             |
| `reservation-service/payload-create.discount-snapshot.test.ts`                  | `pricing/quote.test.ts` → `discount` snapshot                                             |
| `reservation-create-helpers/adminDiscountSnapshot.test.ts`                      | `pricing/quote.test.ts` → `discount` snapshot                                             |
| `reservation-service/sec06-date-verify.test.ts`                                 | `reservation/stay-dates.test.ts` (🔧 giriş geçmişte olamaz)                               |
| `reservation-service/sec06-price-parity.test.ts`                                | `pricing/legacy-parity.test.ts` (234 senaryo)                                             |
| `public-reservation-form/validatePublicReservationForm.test.ts`                 | `guest/guest.test.ts`                                                                     |
| `reservation-identity-passport.test.ts`                                         | `guest/guest.test.ts`                                                                     |
| `reservation-phone2.test.ts`                                                    | `guest/guest.test.ts` (telefon kuralı)                                                    |
| `reservation-detail-helpers/computeReservationPriceRecalc.test.ts`              | `pricing/quote.test.ts` (yeniden hesap = yeni teklif)                                     |
| `reservation-detail-helpers/computeReservationPriceRecalc.pool-heating.test.ts` | `pricing/quote.test.ts`                                                                   |
| `reservation-detail-helpers/computeVillaChangeReset.pool-heating.test.ts`       | `pricing/quote.test.ts` → `poolHeating.offered`                                           |
| `reservation-helpers/manualPrepayment.test.tsx`                                 | `pricing/payment.test.ts` (ön ödeme kuralı; ekran Faz 7)                                  |

## Kuralı Faz 1'de, kullanım senaryosu Faz 5'te

Bu dosyalar eski form/servis "payload" üretimini doğruluyor. Hesap kuralları Faz 1'de karşılandı;
rezervasyon oluşturma/güncelleme akışı API servis testleriyle Faz 5'te yazılacak.

`reservation-service/payload-create.test.ts`, `payload-create.pool-heating.test.ts`, `payload-update.test.ts`,
`errors.test.ts`, `sec06-price-verify-hardening.test.ts`, `public-reservation-price-coverage.test.ts`,
`public-reservation-form/buildPublicReservationPayload.test.ts`, `buildPublicReservationPayload.pool-heating.test.ts`,
`reservation-create-helpers/buildCreateNormalPayload.test.ts`, `buildCreateNormalPayload.pool-heating.test.ts`,
`buildCreateCustomPricePayload.test.ts`, `buildCreateCustomPricePayload.pool-heating.test.ts`, `validateCreateForm.test.ts`,
`reservation-helpers/buildNormalPayload.test.ts`, `buildNormalPayload.pool-heating.test.ts`, `buildCustomPricePayload.test.ts`,
`buildCustomPricePayload.pool-heating.test.ts`, `buildReservationBeforeSnapshot.test.ts`, `buildReservationAfterSnapshot.test.ts`,
`reservation-detail-helpers/computeCustomPriceAmountChange.test.ts`, `computeCustomPriceToggle.test.ts`,
`computeCustomPriceToggle.pool-heating.test.ts`, `computeVillaChangeReset.test.ts`,
`booking-price-coverage.test.tsx`, `reservation-form-price-coverage.test.tsx`, `arama-price-coverage-filter.test.tsx`

## Faz 4 / 7 — katalog ve admin form yardımcıları

`villa-admin-helpers/cloneVillaPayload.test.ts`, `distances.test.ts`, `normalizers.test.ts`, `payload.test.ts`,
`private-token.test.ts`, `villas-form-helpers/audit.test.ts`, `hydrate.test.ts`, `payload.test.ts`, `validation.test.ts`,
`villa-sort-drag-speed.test.ts`, `reservation-create-helpers/wizardStepGrouping.test.ts`

## Faz 6 — entegrasyonlar

`kiraligim/ranges.test.ts`, `kiraligim/webhook-verify.test.ts`, `ktb/ktb-license-parser.test.ts`, `ktb/license-state.test.ts`

## Faz 8 — arama, etiketler, public arayüz

`ai-search-arama-roundtrip.test.ts`, `ai-search-auto-resolve.test.ts`, `ai-search-blind.test.ts`, `ai-search-corpus.test.ts`,
`ai-search-live-taxonomy.test.ts`, `ai-search-parser.test.ts`, `ai-search-url.test.ts`, `hero-ai-search-ui.test.tsx`,
`hero-ai-search-live-ui.test.tsx`, `voice-spoken-text-parser.test.ts`, `discount-collection-availability.test.ts`,
`discount-collection-selection-p3.test.ts`, `distance-label.helper.test.ts`, `pool-label.helper.test.ts`,
`villa-layout-label.helper.test.ts`, `offer-request-humanize.test.ts`, `reservation-detail-helpers/formatReservationDate.test.ts`
