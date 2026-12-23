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

## Faz 2 — Veritabanı şeması ✅ (onaylandı 2026-11-20)

- Bağımsız ürün kararı (ADR 0008): veri taşıma, eski şema eşlemesi ve ETL kapsamdan çıkarıldı.
- Drizzle şeması: 78 tablo, `villa_blocks` doluluk modeli, çeviri tabloları `locales`'a bağlı.
- **Hiyerarşik bölgeler** (ADR 0009): ağaç, döngü/derinlik koruması, taşıma, dil bazında ad/slug/SEO.
- **RBAC** (ADR 0010): izin kataloğu, roller, çoklu rol, kullanıcıya özel ek izin/kısıtlama,
  yetki yükseltme ve son Super Admin koruması, otomatik denetim kaydı.
- Özel SQL: çakışma kısıtları, doluluk senkronu, durum geçişleri, rezervasyon kodu, durum geçmişi,
  varsayılan dil koruması, değiştirilemez denetim kaydı, bölge ve yetki trigger'ları.
- Migration çalıştırıcısı + ledger; referans verisi (izinler, roller) koddan üretilir.
- Tasarım: [`veritabani-tasarimi.md`](veritabani-tasarimi.md) · senaryolar: [`test-ve-guvenlik-senaryolari.md`](test-ve-guvenlik-senaryolari.md).

**Kabul:** boş veritabanına migration'lar sıfırdan uygulanıyor; bütünlük, bölge ve yetki testleri yeşil;
karar bekleyen konular (KRR) yanıtlanmış.

## Faz 3 — API çekirdeği ve güvenlik ✅ (onaylandı 2026-11-20)

- Hata modeli, doğrulama, istek kimliği, yapılandırılmış log.
- Auth (giriş, refresh rotasyonu, çıkış, zorunlu TOTP, kurtarma kodları, ilk Super Admin kurulum CLI'ı).
- Yetki katmanı: her rota izin bildirir (varsayılan ret + rota tarama testi), transaction başına
  `app.actor_id`, etkin izin önbelleği (`authz_version`), `/me` izin listesi.
- Kullanıcı, rol ve izin yönetimi uçları (ADR 0010); Redis rate limit, audit log.

**Kabul:** güvenlik testleri (eski sec01/03/05, auth, totp karşılıkları + RBAC API senaryoları) yeşil.

**Teslim edilen:** kimlik doğrulama (ADR 0011), oturum güvenliği, zorunlu 2FA, kullanıcı/rol/izin yönetimi,
denetim kaydı uçları, kurulum ve acil erişim komutları. SSRF korumalı HTTP istemcisi, outbox gönderim
döngüsü ve job giriş noktası ilk kullanıldıkları fazlara (Faz 5–6) taşındı.

## Faz 4 — Katalog, medya, fiyat, i18n (API) ✅ (onaylandı, `237500b`)

- Bölge ağacı uçları (ağaç, alt bölge, taşıma, kardeş sıralaması, çeviriler, silme kuralları).
- Katalog: villa tipleri (dil bazlı slug), özellikler, ev kuralları, fiyata dahiller; mülk sahipleri (şifreli IBAN).
- Villa: taslak → tek belge kaydı (revizyon kontrolü) → yayın kontrolü → yayın; soft delete/geri yükleme; gizli bağlantı.
- Görseller: R2 imzalı yükleme, sunucu doğrulama, WebP boyutları, meta veri temizliği, filigran, sıralama, kapak,
  silme kuyruğu (ADR 0012).
- Fiyat ve indirim dönemleri: strict/overwrite, eksik gece kontrolü, eşzamanlılık kilidi.
- Çok dilli içerik ve slug/yönlendirme kuralları; şifreleme anahtarı yönetimi ve prosedürü.

**Açık deployment maddesi (Faz 4):** gerçek Cloudflare R2 ortamında yükleme ve silme testleri canlıya
çıkıştan önce mutlaka tamamlanacak (testler şimdilik bellek içi depo ile).

**Faz 4'ten sonraya kalan:** döviz kurları (TCMB işi ile Faz 6), fiyat teklifi (quote) ucu (rezervasyonla Faz 5),
villa klonlama ve ZIP görsel linkleri, site dili açma/kapama ve site ayarları ekranı (Faz 7), `@villa/i18n` arayüz
metinleri (Faz 7–8).

## Faz 5 — Doluluk ve rezervasyon (API) ✅ (onaylandı, `4a634e8`)

- Doluluk takvimi (tek kaynak, harici çakışma uyarısı), sahip blokları, harici takvim kaynakları ve olaylar
  (aktif/pasif, elle kapatma korunur).
- Rezervasyon: sunucu otoriter fiyat (snapshot, kuruş), admin CRUD, revizyon kontrolü, özel fiyat, kural aşımı (denetimli).
- Durum geçişleri: onay / ret / iptal / yeniden açma; gerekçe ve geçmiş; takvim aynı transaction'da.
- Ödeme: ekleme-yalnız defter (tahsilat, iade, depozito alındı/iade/kesinti, void), tek işlem ödeme onayı,
  ödeme linki (ADR 0013). Elle kur girişi ve kur geçmişi.
- Public: doluluk, teklif, rezervasyon talebi (hız sınırı, bot tuzağı, eşzamanlılık).
- Kişisel veri maskeleme; kimlik görüntüleme denetimi.

**Faz 5'ten sonraya kalan:** mail gönderim döngüsü ve şablonları (Faz 6, iş giriş noktasıyla; mailler outbox'a
yazılıyor), voucher ve paylaşım linki, teklif talepleri ve iletişim mesajları (Faz 6), finans/komisyon raporu
(Faz 7 ekranıyla), iCal senkronu ve TCMB kurları (Faz 6 — planlandığı gibi). KRR-22 kararı Faz 6'da uygulandı.

## Faz 6 — Entegrasyonlar ve zamanlanmış işler ✅ (onaylandı, `13b1347`)

- İş giriş noktası `dist/jobs.js` (advisory lock, `job_runs`), admin iş/mail kuyruğu görünümü (ADR 0014).
- SSRF korumalı dış istek istemcisi (bağlantı anında adres denetimi, yönlendirme, boyut/zaman sınırı).
- Mail: Resend taşıyıcısı, tr/en şablonlar, outbox gönderici (API sürecinde + yedek iş), yönetici bildirimleri.
- KRR-22: bekleyen public talebin 48 saatte otomatik reddi, admin uzatma (ADR 0013).
- iCal senkronu, TCMB kurları, ~~Kiraligim~~ (kaldırıldı, 23.12.2026), KTB belge kontrolü, kısa boşluklar, saklama temizliği.
- Faz 5'ten: paylaşım bağlantısı + voucher verisi + misafir rezervasyon kontrol ucu, teklif talepleri, iletişim mesajları.

**Faz 6'dan sonraya kalan:** voucher PDF/HTML görünümü ve "rezervasyon kontrol" sayfası (public site, Faz 8; veri ucu
hazır), mail şablonlarının panelden düzenlenmesi (şimdilik kodda), finans/komisyon raporu (Faz 7).

**Canlıya çıkış ön koşulları:** gerçek R2 yükleme/silme testi (Faz 4'ten); gerçek Resend hesabıyla alan adı
doğrulaması (SPF/DKIM) ve deneme gönderimi; Coolify Scheduled Tasks kurulumu (ADR 0014 tablosu); üretim ağından
TCMB/KTB erişim denemesi.

## Faz 7 — Admin paneli ✅ (onaylandı, `4b29604`)

- Oturum (şifre + 2FA kurulum/doğrulama, kurtarma kodu, davet, şifre sıfırlama), izin bazlı menü, mobil çekmece,
  ortak tablo/form/diyalog bileşenleri ve ekran durumları (ADR 0015).
- Panel özeti; rezervasyon listesi/detayı/oluşturma/düzenleme (ödeme onayı, defter, iptal/ret/yeniden açma, süre
  uzatma, ödeme linki, paylaşım, voucher, kimlik görüntüleme); takvim (sahip blokları, iCal kaynakları).
- Villalar (genel, görseller, fiyatlar, yayın), bölgeler, katalog, mülk sahipleri.
- Finans ve komisyon raporu (+ CSV), teklif talepleri, iletişim mesajları.
- Kullanıcılar, roller ve izin matrisi, denetim kaydı, profil.
- Ayarlar: genel site ayarları (eşzamanlı kayıt korumalı), diller, ödeme yöntemleri, banka/WU hesapları, döviz
  kurları (Manuel/TCMB kaynağı, TCMB'ye dönüş).
- Sistem görevleri (son çalışma, elle başlatma) ve e-posta kuyruğu (hatalı mailler, yeniden deneme); entegrasyonlar
  (KTB belge durumu ve tekil kontrol; Kiraligim kaldırıldı).
- Testler: arayüz bileşen testleri (jsdom) + Playwright E2E (gerçek API ve veritabanı; masaüstü ve mobil).

**Faz 7'den sonraya kalan:** logo/vitrin görseli yükleme ve içerik (sayfa, blog, menü) yönetimi public site ile (Faz 8);
mail şablonlarının panelden düzenlenmesi; fiyat takviminin sürükle-seç düzenleyicisi (şimdilik aralık formu).

## Faz 8 — Public site 🔨 (8.1 ✅ `2e20333`; 8.2 ✅; 8.3 ✅; 8.4 ✅; 8.5 onay bekliyor)

**8.1 (ADR 0016):** site görselleri (logo, alt bilgi logosu, vitrin, sayfa üst görseli, filigran, OG; bölge ve villa
tipi kapakları), dinamik sayfalar, blog ve kategoriler, menü, içerik/SEO alanları; public site (Astro SSR): anasayfa,
CMS sayfası, blog listesi/yazısı/kategorisi, villa detayı (salt görüntüleme), bölge ve villa tipi listeleri, gizli villa,
paylaşım listesi, rezervasyon kontrol + voucher; eski slug 301/308; sitemap, robots, hreflang, canonical, JSON-LD;
güvenlik başlıkları ve CSP. Admin denetimi: villa listesi gerçek toplam + sıralama, seçim kutuları tüm villalar,
içerik ekranlarında arama/filtre/sıralama, RBAC ve mobil kontrolleri.

**Faz 8'in kalan bölümü — alt fazlar (her biri ayrı onayla; sıra bağımlılığa göre):**

| Alt faz | Kapsam                                                                                                                                         | Bağımlılık                                   | Durum                       |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | --------------------------- |
| 8.2     | Villa arama ve filtreleme (tarih, kişi, bölge, tip, özellik, havuz, fiyat, sıralama); kartlarda ve detayda fiyat                               | —                                            | ✅                          |
| 8.3     | Villa detayında müsaitlik takvimi ve canlı fiyat teklifi (React adası, `/availability` + `/quote`); aramadan gelen tarihlerin detayda açılması | 8.2 (tarih parametreleri)                    | ✅                          |
| 8.4     | Rezervasyon talep formu (ada; KVKK onayı, bot koruması, ödeme tercihi, sonuç sayfası)                                                          | 8.3 (seçilen tarih ve teklif)                | ✅ Mac'te doğrulandı        |
| 8.5     | İletişim ve teklif al formları (sayfa + ada; KVKK onayı, misafire otomatik mail, migration 0007; TR/EN — DE sonraki fazda)                     | —                                            | ✅ uygulandı, onay bekliyor |
| 8.6     | Favoriler (tarayıcıda, hesap gerektirmez) ve paylaşılabilir favori bağlantısı                                                                  | 8.2 (kartlar)                                | 📋                          |
| 8.7     | Kısa boşluklar (son dakika fırsat tarihleri) sayfası                                                                                           | 8.2, 8.3                                     | 📋                          |
| 8.8     | Doğal dil (AI) arama ayrıştırıcısı (TR/EN/DE, kural tabanlı, `@villa/domain/search`) ve sesli arama (tarayıcı konuşma tanıma)                  | 8.2 (ölçütler)                               | 📋                          |
| 8.9     | Performans ve erişilebilirlik: ölçüm (Lighthouse, mobil LCP < 2,5 sn, JS < 100 KB), görsel/önbellek iyileştirmeleri, otomatik bütçe testi      | 8.3–8.8 (adalar eklendikten sonra ölçülmeli) | 📋                          |

Diğer: mail şablonlarının panelden düzenlenmesi ve zengin metin düzenleyicinin geliştirilmesi Faz 9 öncesine kadar.

## Faz 9 — Sertleştirme ve yayın

- Güvenlik gözden geçirmesi, yük testi, yedekten geri yükleme denemesi, izleme/alarmlar.
- Yayın öncesi içerik girişi (admin panelinden), alan adı geçişi ve eski sitenin URL'lerinin yeni adreslere eşlenmesi
  (yönlendirme tablosu hazır; eşleme listesi içerik girildikten sonra), yayın sonrası izleme.

---

## Test aktarım kuralı

Eski testler satır satır **taşınmaz**; her eski testin korumaya çalıştığı **iş kuralı** belirlenir
ve yeni mimaride uygun katmanda (domain / DB / API / arayüz) yeniden yazılır. Dosya bazlı eşleme:
[`legacy/test-envanteri.md`](legacy/test-envanteri.md). Her faz sonunda bu envanterde ilgili
satırların "karşılandı" olarak işaretlenmesi kabul kriterinin parçasıdır.
