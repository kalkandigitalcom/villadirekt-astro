# Geliştirme Yol Haritası

Her faz sonunda: `pnpm check` + `pnpm build` çalıştırılır, sonuç raporlanır ve
**onay alınmadan sonraki faza geçilmez.** Bir faz "bitti" sayılmadan önce kabul kriterlerinin
hepsi karşılanmış olmalıdır.

Sıralama ilkesi: **önce sağlam temel, sonra modüller.** Para ve doluluk gibi hatası pahalı
kurallar en başta, altyapıdan bağımsız ve testli yazılır; arayüzler en son gelir.

---

## Faz 0 — Temel ✅ (bu teslim)

- Analiz, mimari kararlar (ADR), yol haritası.
- pnpm monorepo, strict TypeScript, paket sınırları (lint + mimari test), Vitest.
- API (health, hata sözleşmesi, env doğrulama, güvenlik başlıkları, düzgün kapanış),
  web (Astro SSR + React adası), admin (Vite + TanStack Router/Query), db (Drizzle bağlantısı).
- Docker Compose (PostgreSQL + Redis), CI iş akışı.

**Kabul:** format, lint, typecheck, test (DB entegrasyonu dahil) ve build temiz.

## Faz 1 — Domain çekirdeği ✅ (onaylandı 2026-11-20)

- `calendar`, `money`, `pricing`, `availability`, `stay-rules`, `reservation`, `guest`, `catalog` (KTB belge no), `search` (normalizasyon).
- Eski domain testlerinin davranış karşılıkları (fiyat motoru, kapsama, kur, depozito, havuz ısıtma,
  indirim snapshot, orphan-gap, kısa boşluk, onay kuralı, durum geçişleri, misafir doğrulama, KTB).
- Kapsam değişikliği: AI arama ayrıştırıcısı → Faz 8; KTB lisans durum makinesi ve Kiraligim aralıkları → Faz 6
  (ilgili özellikle birlikte tasarlanması daha doğru). Karşılama listesi: [`legacy/faz1-karsilama.md`](legacy/faz1-karsilama.md).
- **Eski motorla eşdeğerlik testi:** eski `price.engine` sonuçlarından üretilmiş sabit senaryo dosyası
  (fixture) ile yeni motor karşılaştırılır; fark yalnız belgelenmiş 🔧 düzeltmelerde olabilir.

**Kabul:** domain testleri yeşil, kapsama ≥ %95 (satır), `domain-kurallari.md`'deki açık sorular yanıtlanmış.

**Sonuç:** 463 domain testi yeşil; eski motorla 234 senaryoluk eşdeğerlik testi geçti; domain satır kapsaması her dosyada ≥ %96.

## Faz 2 — Veritabanı şeması 🔨 (canlı şema dökümüyle uzlaştırma bekliyor)

- Eski veritabanı envanteri: kaynak koddan otomatik çıkarım (`tools/legacy/db/extract-inventory.py`);
  canlı şema dökümüyle karşılaştırma ile kesinleşir.
- Drizzle şeması: 76 tablo, `villa_blocks` doluluk modeli, çeviri tabloları `locales`'a bağlı.
- Özel SQL: çakışma kısıtları, doluluk senkron trigger'ları, durum geçişleri, rezervasyon kodu,
  durum geçmişi, varsayılan dil koruması, değiştirilemez denetim kaydı (`0001_integrity_rules.sql`).
- Migration çalıştırıcısı + ledger (`runMigrations`).
- Veri aktarım tasarımı + saf dönüşüm fonksiyonları (`apps/legacy-import`).
- Tasarım ve eşleme: [`veritabani-tasarimi.md`](veritabani-tasarimi.md).

**Kabul:** boş veritabanına migration'lar sıfırdan uygulanıyor; kısıt testleri yeşil; envanter canlı
şemayla uzlaştırılmış; karar bekleyen konular (KRR) yanıtlanmış.

## Faz 3 — API çekirdeği ve güvenlik

- Hata modeli, doğrulama, istek kimliği, yapılandırılmış log.
- Auth (giriş, refresh rotasyonu, çıkış, TOTP, kurtarma kodları, eski hash yükseltme).
- İzin sistemi (varsayılan reddet + rota tarama testi), Redis rate limit, audit log.
- SSRF korumalı HTTP istemcisi, outbox altyapısı, job giriş noktası.

**Kabul:** güvenlik testleri (eski sec01/03/05, auth, totp testlerinin karşılıkları) yeşil.

## Faz 4 — Katalog, medya, fiyat, i18n (API)

- Villa CRUD (soft delete, klonlama, sıralama, özel erişim token'ı), sınıflandırmalar, mülk sahipleri.
- R2 görsel yükleme, ZIP linkleri.
- Fiyat aralıkları, indirimler, döviz kurları; **fiyat teklifi (quote) ucu**.
- Site dilleri, çeviri uçları, `@villa/i18n` paketi.

## Faz 5 — Doluluk ve rezervasyon (API)

- Doluluk sorgusu, harici takvim kaynakları/olayları (aktif/pasif), manuel bloklar.
- Public rezervasyon talebi (sunucu otoriter fiyat), admin rezervasyon CRUD, durum geçişleri,
  ödeme linki ve onayı, voucher, paylaşım linki, teklif talepleri, iletişim mesajları.
- Mail şablonları + outbox gönderimi; kimlik/pasaport şifreleme.
- Finans/komisyon raporu.

**Kabul:** uçtan uca senaryolar (talep → ödeme → onay → voucher) gerçek DB ile test edilmiş.

## Faz 6 — Entegrasyonlar ve zamanlanmış işler

- iCal senkronu, Kiraligim (senkron + webhook, aralık birleştirme), TCMB kurları, KTB belge kontrolü
  (lisans durum makinesi),
  kısa boşluk hesaplama, log/geçmiş veri temizliği.

## Faz 7 — Admin paneli

- Oturum, izin bazlı menü, ortak tablo/form bileşenleri.
- Modül ekranları (eski 31 bölüm), rezervasyon takvimi, fiyat takvimi, çeviri panelleri.

## Faz 8 — Public site

- Dil bazlı yönlendirme ve slug'lar, anasayfa, arama (filtre + AI ayrıştırıcı `@villa/domain/search` + sesli), villa detayı
  (takvim, fiyat teklifi, rezervasyon formu), kısa boşluklar, favoriler, paylaşılan listeler,
  CMS sayfaları, blog, iletişim, teklif al, rezervasyon kontrol.
- SEO: sitemap, hreflang, canonical, JSON-LD, robots, eski URL'ler için 301 yönlendirmeleri.
- Performans bütçesi: villa detayı LCP < 2,5 sn (mobil), sayfa başına JS < 100 KB.

## Faz 9 — Veri aktarımı

- ETL aracı, dönüşüm testleri, staging'de tam prova, doğrulama raporu (bkz. veritabanı geçişi).
- En az iki temiz prova.

## Faz 10 — Sertleştirme ve yayın

- Güvenlik gözden geçirmesi, yük testi, yedekten geri yükleme denemesi, izleme/alarmlar.
- Geçiş günü planının uygulanması ve yayın sonrası izleme.

---

## Test aktarım kuralı

Eski testler satır satır **taşınmaz**; her eski testin korumaya çalıştığı **iş kuralı** belirlenir
ve yeni mimaride uygun katmanda (domain / DB / API / arayüz) yeniden yazılır. Dosya bazlı eşleme:
[`legacy/test-envanteri.md`](legacy/test-envanteri.md). Her faz sonunda bu envanterde ilgili
satırların "karşılandı" olarak işaretlenmesi kabul kriterinin parçasıdır.
