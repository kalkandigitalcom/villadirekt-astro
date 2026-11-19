# Eski Test Envanteri

> Bu dosya `tools/legacy/classify-tests.py` ile **üretilir**; elle düzenlemeyin.
> Kaynak: `tatilin-yeri-next/tests`. Test sayısı `it(`/`test(` çağrılarından tahmin edilmiştir.

Eski testler satır satır taşınmaz. Her dosyanın koruduğu iş kuralı, hedef katmanda davranış testi olarak yeniden yazılır. Her faz raporu, o fazda karşılanan dosyaları bu listeye göre belirtir.

## Özet

| Hedef | Faz | Dosya | Test (yaklaşık) | Açıklama |
|-------|-----|------:|----------------:|----------|
| Taşınmaz | — | 23 | 271 | Eski kablolamayı / migration arkeolojisini doğrular. İçerdikleri akış sırası kuralları (ör. önce fiyat doğrula, sonra yaz) ilgili fazın servis testlerinde senaryo olarak ele alınır |
| Veritabanı | Faz 2 | 3 | 32 | Kısıt / şema davranışı → DB entegrasyon testi |
| Güvenlik / API | Faz 3 | 16 | 183 | Kimlik, yetki, rate limit, güvenlik başlıkları → API testi |
| Domain | Faz 1 | 90 | 1200 | Saf iş kuralı → @villa/domain birim testi |
| Servis (API + DB) | Faz 4–6 | 44 | 573 | Kullanım senaryosu → API servis testi (gerçek PostgreSQL) |
| i18n / SEO / Yönlendirme | Faz 4, 8 | 95 | 1739 | Dil, slug, hreflang, sitemap, sözlük → @villa/i18n ve web testleri |
| Arayüz (admin) | Faz 7 | 12 | 116 | Bileşen davranışı → admin bileşen testi (gerekiyorsa yeniden yazılır) |
| Arayüz (public) | Faz 8 | 32 | 470 | Bileşen davranışı → web adası / sayfa testi |
| **Toplam** | | **315** | **4584** | |

## Taşınmaz (—)

| Dosya | Test |
|-------|-----:|
| `tests/unit/cms-page-read-wiring.test.ts` | 5 |
| `tests/unit/html-lang-layout.test.ts` | 7 |
| `tests/unit/layout-wrappers-cache-usage.test.tsx` | 13 |
| `tests/unit/legacy-brand-cleanup.test.ts` | 4 |
| `tests/unit/page-translations-wiring.test.ts` | 6 |
| `tests/unit/popup-settings-datepicker-layer.test.ts` | 4 |
| `tests/unit/public-reservation-form/handleSubmitOrchestrationContract.test.ts` | 20 |
| `tests/unit/request-locale-render-order.test.ts` | 3 |
| `tests/unit/reservation-create-helpers/handleCreateOrchestrationContract.test.ts` | 20 |
| `tests/unit/reservation-helpers/saveAllOrchestrationContract.test.ts` | 18 |
| `tests/unit/reservation-service/createReservationOrchestrationContract.test.ts` | 19 |
| `tests/unit/reservation-service/statusAndDeleteOrchestrationContract.test.ts` | 19 |
| `tests/unit/reservation-service/updateReservationFullOrchestrationContract.test.ts` | 12 |
| `tests/unit/revalidate-actions-invalidation.test.ts` | 6 |
| `tests/unit/settings-translations-084-schema.test.ts` | 11 |
| `tests/unit/symmetric-content-mirror-migrations.test.ts` | 16 |
| `tests/unit/tr-byte-identity.test.ts` | 16 |
| `tests/unit/villa-admin-helpers/createVillaOrchestrationContract.test.ts` | 16 |
| `tests/unit/villa-admin-helpers/hardDeleteVillaOrchestrationContract.test.ts` | 9 |
| `tests/unit/villa-admin-helpers/updateVillaOrchestrationContract.test.ts` | 15 |
| `tests/unit/villa-zip-share-modal-layer.test.tsx` | 4 |
| `tests/unit/villas-form-helpers/createVillaPageOrchestrationContract.test.ts` | 14 |
| `tests/unit/villas-form-helpers/updateVillaPageOrchestrationContract.test.ts` | 14 |

## Veritabanı (Faz 2)

| Dosya | Test |
|-------|-----:|
| `tests/unit/migration-097-cross-overlap-guard.test.ts` | 7 |
| `tests/unit/settings-translations-schema.test.ts` | 12 |
| `tests/unit/translation-schema.test.ts` | 13 |

## Güvenlik / API (Faz 3)

| Dosya | Test |
|-------|-----:|
| `tests/unit/admin-api-permission.test.ts` | 20 |
| `tests/unit/admin-auth-refresh-single-flight.test.ts` | 2 |
| `tests/unit/admin-section-guard.test.tsx` | 5 |
| `tests/unit/auth/jwt-access-typ.test.ts` | 5 |
| `tests/unit/auth/login-totp-gate.test.ts` | 14 |
| `tests/unit/auth/totp-admin-rate-limit.test.ts` | 4 |
| `tests/unit/auth/totp.test.ts` | 23 |
| `tests/unit/r2-presign-and-csp.test.ts` | 2 |
| `tests/unit/sec01-admin-page-auth.test.tsx` | 11 |
| `tests/unit/sec03-admin-api-permission.test.ts` | 15 |
| `tests/unit/sec05-csp-report-only.test.ts` | 15 |
| `tests/unit/sec05-jsonld-escape.test.tsx` | 6 |
| `tests/unit/sec05-tracking-public-only.test.tsx` | 6 |
| `tests/unit/sec05-xss-helpers.test.ts` | 14 |
| `tests/unit/server-action-authz.test.ts` | 23 |
| `tests/unit/ssrf-guard.test.ts` | 18 |

## Domain (Faz 1)

| Dosya | Test |
|-------|-----:|
| `tests/unit/admin-calendar-daily-price.test.ts` | 28 |
| `tests/unit/ai-search-arama-roundtrip.test.ts` | 2 |
| `tests/unit/ai-search-auto-resolve.test.ts` | 15 |
| `tests/unit/ai-search-blind.test.ts` | 8 |
| `tests/unit/ai-search-corpus.test.ts` | 9 |
| `tests/unit/ai-search-live-taxonomy.test.ts` | 30 |
| `tests/unit/ai-search-parser.test.ts` | 46 |
| `tests/unit/ai-search-url.test.ts` | 11 |
| `tests/unit/arama-price-coverage-filter.test.tsx` | 21 |
| `tests/unit/availability-validator.test.ts` | 12 |
| `tests/unit/booking-price-coverage.test.tsx` | 22 |
| `tests/unit/currency.test.ts` | 9 |
| `tests/unit/damage-deposit/damage-deposit.helper.test.ts` | 13 |
| `tests/unit/date-range.test.ts` | 5 |
| `tests/unit/discount-collection-availability.test.ts` | 40 |
| `tests/unit/discount-collection-selection-p3.test.ts` | 34 |
| `tests/unit/distance-label.helper.test.ts` | 5 |
| `tests/unit/external-calendar-past-events.test.ts` | 10 |
| `tests/unit/hero-ai-search-live-ui.test.tsx` | 3 |
| `tests/unit/hero-ai-search-ui.test.tsx` | 16 |
| `tests/unit/kiraligim/ranges.test.ts` | 10 |
| `tests/unit/kiraligim/webhook-verify.test.ts` | 4 |
| `tests/unit/ktb/ktb-document-number.test.ts` | 7 |
| `tests/unit/ktb/ktb-license-parser.test.ts` | 10 |
| `tests/unit/ktb/license-state.test.ts` | 10 |
| `tests/unit/offer-request-humanize.test.ts` | 21 |
| `tests/unit/pool-label.helper.test.ts` | 17 |
| `tests/unit/price-coverage.test.ts` | 17 |
| `tests/unit/price-engine-missing-coverage.test.ts` | 23 |
| `tests/unit/price-engine.test.ts` | 88 |
| `tests/unit/public-reservation-form/buildPublicReservationPayload.pool-heating.test.ts` | 4 |
| `tests/unit/public-reservation-form/buildPublicReservationPayload.test.ts` | 14 |
| `tests/unit/public-reservation-form/validatePublicReservationForm.test.ts` | 30 |
| `tests/unit/reservation-create-helpers/adminDiscountSnapshot.test.ts` | 28 |
| `tests/unit/reservation-create-helpers/buildCreateCustomPricePayload.pool-heating.test.ts` | 2 |
| `tests/unit/reservation-create-helpers/buildCreateCustomPricePayload.test.ts` | 9 |
| `tests/unit/reservation-create-helpers/buildCreateNormalPayload.pool-heating.test.ts` | 5 |
| `tests/unit/reservation-create-helpers/buildCreateNormalPayload.test.ts` | 11 |
| `tests/unit/reservation-create-helpers/validateCreateForm.test.ts` | 19 |
| `tests/unit/reservation-create-helpers/wizardStepGrouping.test.ts` | 21 |
| `tests/unit/reservation-detail-helpers/computeCustomPriceAmountChange.test.ts` | 6 |
| `tests/unit/reservation-detail-helpers/computeCustomPriceToggle.pool-heating.test.ts` | 3 |
| `tests/unit/reservation-detail-helpers/computeCustomPriceToggle.test.ts` | 5 |
| `tests/unit/reservation-detail-helpers/computeReservationPriceRecalc.pool-heating.test.ts` | 6 |
| `tests/unit/reservation-detail-helpers/computeReservationPriceRecalc.test.ts` | 8 |
| `tests/unit/reservation-detail-helpers/computeVillaChangeReset.pool-heating.test.ts` | 3 |
| `tests/unit/reservation-detail-helpers/computeVillaChangeReset.test.ts` | 6 |
| `tests/unit/reservation-detail-helpers/formatReservationDate.test.ts` | 4 |
| `tests/unit/reservation-form-price-coverage.test.tsx` | 1 |
| `tests/unit/reservation-helpers/buildCustomPricePayload.pool-heating.test.ts` | 2 |
| `tests/unit/reservation-helpers/buildCustomPricePayload.test.ts` | 19 |
| `tests/unit/reservation-helpers/buildNormalPayload.pool-heating.test.ts` | 3 |
| `tests/unit/reservation-helpers/buildNormalPayload.test.ts` | 15 |
| `tests/unit/reservation-helpers/buildReservationAfterSnapshot.test.ts` | 6 |
| `tests/unit/reservation-helpers/buildReservationBeforeSnapshot.test.ts` | 3 |
| `tests/unit/reservation-helpers/detectConfirmTransition.test.ts` | 12 |
| `tests/unit/reservation-helpers/manualPrepayment.test.tsx` | 19 |
| `tests/unit/reservation-helpers/normalizeStatusKey.test.ts` | 6 |
| `tests/unit/reservation-identity-passport.test.ts` | 13 |
| `tests/unit/reservation-phone2.test.ts` | 38 |
| `tests/unit/reservation-service/commission.test.ts` | 14 |
| `tests/unit/reservation-service/conflict.test.ts` | 10 |
| `tests/unit/reservation-service/deposit-currency.price-verify.test.ts` | 9 |
| `tests/unit/reservation-service/deposit-verify.test.ts` | 5 |
| `tests/unit/reservation-service/errors.test.ts` | 7 |
| `tests/unit/reservation-service/payload-create.discount-snapshot.test.ts` | 5 |
| `tests/unit/reservation-service/payload-create.pool-heating.test.ts` | 6 |
| `tests/unit/reservation-service/payload-create.test.ts` | 29 |
| `tests/unit/reservation-service/payload-update.test.ts` | 29 |
| `tests/unit/reservation-service/pool-heating-verify.test.ts` | 15 |
| `tests/unit/reservation-service/price-verify.discount-snapshot.test.ts` | 13 |
| `tests/unit/reservation-service/price-verify.discount.test.ts` | 12 |
| `tests/unit/reservation-service/public-reservation-price-coverage.test.ts` | 5 |
| `tests/unit/reservation-service/sec06-date-verify.test.ts` | 11 |
| `tests/unit/reservation-service/sec06-price-parity.test.ts` | 3 |
| `tests/unit/reservation-service/sec06-price-verify-hardening.test.ts` | 18 |
| `tests/unit/search/normalize-search-text.test.ts` | 6 |
| `tests/unit/useBookingEngine.pool-heating.test.ts` | 7 |
| `tests/unit/villa-admin-helpers/cloneVillaPayload.test.ts` | 2 |
| `tests/unit/villa-admin-helpers/distances.test.ts` | 7 |
| `tests/unit/villa-admin-helpers/normalizers.test.ts` | 20 |
| `tests/unit/villa-admin-helpers/payload.test.ts` | 26 |
| `tests/unit/villa-admin-helpers/private-token.test.ts` | 4 |
| `tests/unit/villa-layout-label.helper.test.ts` | 18 |
| `tests/unit/villa-sort-drag-speed.test.ts` | 8 |
| `tests/unit/villas-form-helpers/audit.test.ts` | 8 |
| `tests/unit/villas-form-helpers/hydrate.test.ts` | 16 |
| `tests/unit/villas-form-helpers/payload.test.ts` | 7 |
| `tests/unit/villas-form-helpers/validation.test.ts` | 11 |
| `tests/unit/voice-spoken-text-parser.test.ts` | 2 |

## Servis (API + DB) (Faz 4–6)

| Dosya | Test |
|-------|-----:|
| `tests/integration/kiraligim-plugin-pg.test.ts` | 13 |
| `tests/unit/admin-gallery-direct-upload.test.tsx` | 6 |
| `tests/unit/discount-collection-visibility.test.ts` | 10 |
| `tests/unit/external-calendar-event-activate.test.ts` | 6 |
| `tests/unit/external-reservations-past-filter.test.ts` | 2 |
| `tests/unit/faz5-dalga2-villa.test.ts` | 12 |
| `tests/unit/gallery-direct-upload.test.ts` | 12 |
| `tests/unit/h02-draft-content-visibility.test.ts` | 13 |
| `tests/unit/homepage-reviews-newest10.test.ts` | 29 |
| `tests/unit/kiraligim/admin-wiring.test.ts` | 5 |
| `tests/unit/kiraligim/client.test.ts` | 6 |
| `tests/unit/kiraligim/crypto-config.test.ts` | 5 |
| `tests/unit/kiraligim/ical-admin-guard.test.ts` | 4 |
| `tests/unit/kiraligim/ical-isolation.test.ts` | 4 |
| `tests/unit/ktb/ktb-license-client.test.ts` | 3 |
| `tests/unit/ktb/villa-license-check.service.test.ts` | 21 |
| `tests/unit/page-translation.service.test.ts` | 18 |
| `tests/unit/page-translations-action.test.ts` | 5 |
| `tests/unit/payment-method-translations.test.ts` | 20 |
| `tests/unit/payment-methods-route-locale.test.ts` | 6 |
| `tests/unit/phase4-root-locale-api.test.ts` | 13 |
| `tests/unit/price-include-item-translation.service.test.ts` | 10 |
| `tests/unit/reservation-service/admin-reservations-route.deposit.test.ts` | 2 |
| `tests/unit/reservation-service/sec06-public-reservations-route.test.ts` | 20 |
| `tests/unit/rule-item-translation.service.test.ts` | 10 |
| `tests/unit/settings-public-payload.test.ts` | 9 |
| `tests/unit/settings-translation-service.test.ts` | 25 |
| `tests/unit/settings-translations-action.test.ts` | 10 |
| `tests/unit/site-asset-version.test.tsx` | 13 |
| `tests/unit/site-locales-admin-route.test.ts` | 9 |
| `tests/unit/site-popup.test.tsx` | 42 |
| `tests/unit/translation-repository.test.ts` | 13 |
| `tests/unit/type-translations-action.test.ts` | 5 |
| `tests/unit/villa-admin-helpers/discount-action.currency-enforcement.test.ts` | 11 |
| `tests/unit/villa-admin-helpers/discount-action.delete.test.ts` | 2 |
| `tests/unit/villa-admin-helpers/villas-route.has-discount-filter.test.ts` | 5 |
| `tests/unit/villa-discounts-cleanup-cron.test.ts` | 18 |
| `tests/unit/villa-feature-translation.service.test.ts` | 10 |
| `tests/unit/villa-listesi-pasif-scope.test.tsx` | 12 |
| `tests/unit/villa-review-admin-create.test.ts` | 58 |
| `tests/unit/villa-review-admin-update.test.ts` | 47 |
| `tests/unit/villa-sort-order-panel.test.ts` | 14 |
| `tests/unit/villa-translations-action.test.ts` | 5 |
| `tests/unit/villa-type-translation.service.test.ts` | 10 |

## i18n / SEO / Yönlendirme (Faz 4, 8)

| Dosya | Test |
|-------|-----:|
| `tests/integration/content-faz5-dalga2-pg.test.ts` | 15 |
| `tests/integration/content-faz5-pg.test.ts` | 7 |
| `tests/integration/content-faz5-son-kontroller-pg.test.ts` | 10 |
| `tests/integration/content-faz6-dalga1-pg.test.ts` | 5 |
| `tests/integration/content-faz6-dalga2-pg.test.ts` | 7 |
| `tests/integration/content-faz6-dalga3-pg.test.ts` | 7 |
| `tests/integration/content-faz6-dalga4-pg.test.ts` | 8 |
| `tests/integration/content-faz6-dalga5-pg.test.ts` | 5 |
| `tests/integration/content-faz6-dalga6-pg.test.ts` | 6 |
| `tests/integration/content-faz7-tr-slug-pg.test.ts` | 6 |
| `tests/integration/content-read-pg.test.ts` | 11 |
| `tests/integration/content-write-pg.test.ts` | 18 |
| `tests/unit/admin-pages-i18n.test.tsx` | 29 |
| `tests/unit/arama-locale-routes.test.tsx` | 35 |
| `tests/unit/booking-navigation-locale.test.ts` | 11 |
| `tests/unit/cms-page-locale-routes.test.tsx` | 17 |
| `tests/unit/cms-page-sections-locale.test.tsx` | 23 |
| `tests/unit/cms-page-static-i18n.test.tsx` | 20 |
| `tests/unit/cms-page-translation.test.ts` | 22 |
| `tests/unit/contact-locale-routes.test.tsx` | 50 |
| `tests/unit/content-read-compat.test.ts` | 18 |
| `tests/unit/content-read-core.test.ts` | 34 |
| `tests/unit/content-read-server.test.ts` | 4 |
| `tests/unit/content-read-sql-resolve.test.ts` | 13 |
| `tests/unit/content-slug-separation-routing.test.ts` | 3 |
| `tests/unit/content-write-core.test.ts` | 26 |
| `tests/unit/dictionary.test.ts` | 14 |
| `tests/unit/entity-translation-leak-regression.test.tsx` | 16 |
| `tests/unit/faq-i18n.test.tsx` | 45 |
| `tests/unit/faz5-admin-content.test.tsx` | 16 |
| `tests/unit/faz5-dalga2.test.tsx` | 44 |
| `tests/unit/faz5-son-kontroller.test.ts` | 12 |
| `tests/unit/faz6-dalga1-routing.test.tsx` | 22 |
| `tests/unit/faz6-dalga2-taxonomy.test.tsx` | 9 |
| `tests/unit/faz6-dalga2-villa.test.tsx` | 14 |
| `tests/unit/faz6-dalga3-blog.test.tsx` | 7 |
| `tests/unit/faz6-dalga3-cms.test.tsx` | 8 |
| `tests/unit/faz6-dalga4-collections.test.tsx` | 7 |
| `tests/unit/faz6-dalga4-home.test.tsx` | 17 |
| `tests/unit/faz6-dalga4-root-metadata.test.ts` | 8 |
| `tests/unit/faz6-dalga4-shell.test.tsx` | 10 |
| `tests/unit/faz6-dalga4-taxonomy-faq.test.tsx` | 6 |
| `tests/unit/faz6-dalga5-seo.test.ts` | 10 |
| `tests/unit/faz6-dalga5-site-seo.test.tsx` | 14 |
| `tests/unit/faz6-dalga6-cache.test.ts` | 13 |
| `tests/unit/faz7-tr-slug-redirect.test.ts` | 15 |
| `tests/unit/footer-locale.test.tsx` | 16 |
| `tests/unit/get-translation.test.ts` | 29 |
| `tests/unit/get-villa-translation.test.ts` | 21 |
| `tests/unit/header-locale.test.tsx` | 14 |
| `tests/unit/homepage-cache-locale.test.ts` | 5 |
| `tests/unit/homepage-i18n.test.ts` | 38 |
| `tests/unit/homepage-locale-routes.test.tsx` | 5 |
| `tests/unit/homepage-p0-i18n.test.tsx` | 21 |
| `tests/unit/kiralik-villalar-locale-routes.test.tsx` | 47 |
| `tests/unit/locale-config.test.ts` | 28 |
| `tests/unit/locale-routes.test.tsx` | 39 |
| `tests/unit/locale-switch.helper.test.ts` | 62 |
| `tests/unit/menu-admin-translations.test.tsx` | 22 |
| `tests/unit/menu-name-locale.test.tsx` | 50 |
| `tests/unit/navigation-locale-persistence.test.tsx` | 23 |
| `tests/unit/page-menu-title-locale.test.tsx` | 36 |
| `tests/unit/payment-method-name-locale.test.tsx` | 11 |
| `tests/unit/phase3-final-404-robots.test.ts` | 19 |
| `tests/unit/phase4-root-locale-field.test.tsx` | 4 |
| `tests/unit/phase4-root-locale.test.ts` | 18 |
| `tests/unit/public-default-locale-home.test.ts` | 19 |
| `tests/unit/public-default-locale-navigation.test.ts` | 19 |
| `tests/unit/public-layout-locale.test.tsx` | 30 |
| `tests/unit/public-locale-completion.test.tsx` | 13 |
| `tests/unit/public-locale-full-coverage.test.tsx` | 19 |
| `tests/unit/public-locale-gate.test.ts` | 4 |
| `tests/unit/public-tr-leak-forensic.test.ts` | 15 |
| `tests/unit/request-locale.test.ts` | 4 |
| `tests/unit/reservation-locale-routes.test.tsx` | 70 |
| `tests/unit/robots-locale.test.ts` | 9 |
| `tests/unit/routing-dispatch-proxy.test.tsx` | 9 |
| `tests/unit/routing-url.test.ts` | 15 |
| `tests/unit/seo-alternates.test.ts` | 18 |
| `tests/unit/seo-phase3.test.ts` | 16 |
| `tests/unit/settings-translation-fallback.test.tsx` | 18 |
| `tests/unit/site-locales-admin-page.test.tsx` | 4 |
| `tests/unit/site-locales-config.test.ts` | 23 |
| `tests/unit/site-locales-gate-sitemap.test.ts` | 9 |
| `tests/unit/site-locales-topbar.test.tsx` | 3 |
| `tests/unit/sitemap-locale-alternates.test.ts` | 12 |
| `tests/unit/structured-data-locale.test.ts` | 10 |
| `tests/unit/symmetric-content-registry.test.ts` | 16 |
| `tests/unit/taxonomy-landing.test.tsx` | 40 |
| `tests/unit/teklif-al-taxonomy-locale.test.tsx` | 17 |
| `tests/unit/villa-detail-seo-en-de.test.ts` | 15 |
| `tests/unit/villa-detail-seo-tr.test.ts` | 12 |
| `tests/unit/villa-locale-p10b.test.tsx` | 29 |
| `tests/unit/villa-translation-service.test.ts` | 11 |
| `tests/unit/villa-type-name-locale.test.tsx` | 35 |

## Arayüz (admin) (Faz 7)

| Dosya | Test |
|-------|-----:|
| `tests/unit/FeaturesPage.test.tsx` | 13 |
| `tests/unit/LiveDatePriceSummary.pool-heating.test.tsx` | 4 |
| `tests/unit/LocationsPage.test.tsx` | 5 |
| `tests/unit/PriceCard.pool-heating.test.tsx` | 4 |
| `tests/unit/PriceIncludesPage.test.tsx` | 14 |
| `tests/unit/RulesPage.test.tsx` | 14 |
| `tests/unit/TypesPage.test.tsx` | 16 |
| `tests/unit/external-reservation-list-activate.test.tsx` | 4 |
| `tests/unit/reservation-detail-helpers/edit-date-change-price.test.tsx` | 11 |
| `tests/unit/settings-upload-field-version.test.tsx` | 3 |
| `tests/unit/villa-listesi-public-parity.test.tsx` | 13 |
| `tests/unit/villa-listesi-render-pagination.test.tsx` | 15 |

## Arayüz (public) (Faz 8)

| Dosya | Test |
|-------|-----:|
| `tests/unit/AccommodationLayout.test.tsx` | 22 |
| `tests/unit/BookingSidebar.hide-reservation-cta.test.tsx` | 4 |
| `tests/unit/BookingSidebar.pool-heating.test.tsx` | 9 |
| `tests/unit/LocaleRouteComingSoon.test.tsx` | 2 |
| `tests/unit/PageTranslationsCard.test.tsx` | 16 |
| `tests/unit/ReservationShareView.pool-heating.test.tsx` | 4 |
| `tests/unit/TopBar.test.tsx` | 49 |
| `tests/unit/VillaCardBookingModal.pool-heating.test.tsx` | 4 |
| `tests/unit/VillaPoolSection.test.tsx` | 10 |
| `tests/unit/arama-card-discount.test.tsx` | 13 |
| `tests/unit/arama-card-price-placement.test.tsx` | 28 |
| `tests/unit/arama-modal-calendar-discount.test.tsx` | 20 |
| `tests/unit/booking-calendar-nav-strip.test.tsx` | 12 |
| `tests/unit/booking-initial-range-availability.test.tsx` | 20 |
| `tests/unit/calendar-daily-discount.test.tsx` | 14 |
| `tests/unit/discount-card-reserve-href.test.tsx` | 18 |
| `tests/unit/header-favorites-link-href.test.tsx` | 2 |
| `tests/unit/header-mega-menu.test.tsx` | 16 |
| `tests/unit/private-villa-detail-parity.test.tsx` | 13 |
| `tests/unit/reservation-form-validation-ux.test.tsx` | 12 |
| `tests/unit/reservation-share-payment-label.test.ts` | 12 |
| `tests/unit/reservation-terms-consent.test.tsx` | 15 |
| `tests/unit/shared-list-discount.test.tsx` | 2 |
| `tests/unit/similar-villas-section.test.tsx` | 21 |
| `tests/unit/villa-card-modal-initial-dates.test.tsx` | 8 |
| `tests/unit/villa-card-private-href.test.tsx` | 3 |
| `tests/unit/villa-feature-filter.test.tsx` | 48 |
| `tests/unit/villa-gallery-lightbox.test.tsx` | 17 |
| `tests/unit/voice-hero-ai-search.test.tsx` | 23 |
| `tests/unit/voice-restart-sessions.test.tsx` | 18 |
| `tests/unit/voice-speech-helpers.test.ts` | 11 |
| `tests/unit/voice-use-speech-recognition.test.tsx` | 4 |

