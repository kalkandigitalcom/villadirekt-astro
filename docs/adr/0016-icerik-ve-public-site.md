# ADR 0016 — İçerik yönetimi, site görselleri ve public site (Faz 8)

- **Durum:** Kabul (2026-11-20)
- **İlgili:** ADR 0004 (veritabanı geçişi), 0006 (iletişim modeli), 0010 (RBAC), 0012 (görsel işleme), 0015 (admin paneli)

## Bağlam

Faz 8'in ilk bölümü (kullanıcı talebi, 2026-11-20): logo ve site görselleri, dinamik sayfalar, blog ve kategoriler,
menü, içerik/SEO yönetimi, voucher ve misafir rezervasyon kontrol sayfası, gizli villa ve paylaşım bağlantıları, eski
slug yönlendirmelerinin public sitede uygulanması. Ek koşullar: public site admin/API iş mantığını yeniden yazmaz
(domain ve API katmanlarını kullanır); SEO, çok dillilik, performans ve güvenlik temel gereksinimdir.

## Karar

### 1. Medya varlıkları (`media_assets`)

- Villa görselleri dışındaki tüm görseller (logo, alt bilgi logosu, vitrin/sayfa üst görseli, filigran, sayfa ve blog
  kapağı, OG görseli, bölge ve villa tipi kapağı) tek tabloda; `purpose` enum'u görselin nereye bağlanabileceğini
  belirler. Eski `*Key` metin sütunları kaldırıldı (`0003`), yerine FK sütunları geldi (`0004`): bir kayıt yalnız
  **işlenmiş (`ready`) ve doğru amaçlı** varlığa bağlanabilir (API `assertAttachable`).
- Akış ADR 0012 ile aynı: imzalı PUT → `complete` (sunucu doğrular, WebP boyutlarını üretir) → kayda bağlama.
  Amaç başına en küçük boyut ve hedef genişlikler domain'de (`ASSET_RULES`); görsel büyütülmez (küçük logo kendi
  genişliğinde kalır).
- Amaç başına izin (`PURPOSE_PERMISSIONS`): logo/vitrin/filigran `settings.update`; sayfa/blog kapağı `content.*`;
  bölge kapağı `regions.*`; villa tipi kapağı `catalog.*`. İzin Super Admin'in rol matrisiyle yönetilir.
- Silme: bir kayıttaki görsel değişince eskisi silme kuyruğuna girer (DB tetikleyicisi). Hiçbir kayda bağlanmamış,
  1 günden eski varlıkları `cleanup` işi siler. **Düzeltme:** ADR 0012'nin bahsettiği "silme kuyruğunun zamanlanmış
  boşaltılması" aslında hiçbir işte yoktu; artık `cleanup` işi kuyruğu boşaltır (deneme sayısına göre sıralı).

### 2. İçerik modeli

- `pages`, `blog_posts`, `blog_categories` (+ çeviri tabloları). Çeviri başına slug, başlık, özet, gövde, SEO başlığı
  ve açıklaması; kayıt başına `isActive`, `noindex`, kapak/OG görseli; blog yazısında `publishedAt` (gelecek tarih =
  planlı yayın, `services.now()` ile değerlendirilir) ve kategori.
- Zengin metin sunucuda `sanitize-html` ile **izin listesiyle** temizlenir (başlıklar, liste, bağlantı, vurgu, alıntı;
  `http/https/mailto/tel` dışı bağlantı yok; harici bağlantıya `rel="noopener noreferrer"`). Public site gövdeyi
  yeniden temizlemez; tek doğruluk kaynağı API'dir.
- Slug: boşsa başlıktan üretilir (`resolveSlug`); site bölüm adları (`blog`, `villa`, `bolge`, `rezervasyon-kontrol`
  …) sayfa slug'ı olamaz (`RESERVED_PAGE_SLUGS`, domain). Slug değişince eski adres `url_redirects`'e 301 olarak
  yazılır; kayıt silinince o kaydın yönlendirmeleri de silinir.
- **Yayın ayrı izindir:** `content.publish` olmadan yayın durumu değiştirilemez ve yayındaki içerik silinemez.
  Editör taslak hazırlar, yayıncı yayınlar.
- İyimser kilit: `expectedUpdatedAt`; çakışmada 409 → panelde "güncel hâli yükle".
- **Kapalı dil koruması:** kayıtta formda olmayan çeviri yalnız **açık** dillerden silinir. Kapalı dilin çevirisi
  form tarafından gönderilemez (doğrulama reddeder); dil yeniden açılınca içerik kaybolmamış olur. Aynı kural menü
  öğesi adları için de geçerli. Panel, dil listesi yüklenmeden kaydetmeye izin vermez.

### 3. Menü

- İki seviyeli ağaç (`menu_items_check_depth` tetikleyicisi). Öğe türleri: sayfa, bölge, villa tipi, blog, blog
  kategorisi, sabit adres (`href`). `href` yalnız site içi yol veya `https://` (javascript:, data:, `//` yok —
  sözleşme seviyesinde). Kaynağı silinen öğe tetikleyiciyle kalkar.
- Public menüde hedefi yayında olmayan öğe gösterilmez; çevirisi olmayan dilde öğe gösterilmez.
- Sıralama tek istekle: `PUT /menu/order {parentId, ids}` (tam kardeş listesi; eksik/fazla id 400).

### 4. Adresler ve çok dillilik

- Adres kuralı tek yerde: domain `sitePath(locale, kind, key)` ve `routeSegments(locale)` (tr: `villa`, `bolge`,
  `villa-tipi`, `blog/kategori`, `rezervasyon-kontrol`, `ozel-villa`, `villa-listesi`; en: `villa`, `region`,
  `villa-type`, `blog/category`, `reservation-check`, `private-villa`, `villa-list`). API'nin ürettiği bağlantılar
  (mail, gizli villa, paylaşım listesi, sitemap, hreflang) ve sitenin yönlendiricisi aynı fonksiyonu kullanır.
- Her sayfa kendi dil alternatiflerini API'den alır (`alternates`); hreflang yalnız gerçekten çevirisi olan dillere
  verilir, `x-default` varsayılan dile.

### 5. Public API (`/public/v1`)

- Okuma uçları: `/locales`, `/site/:locale`, `/home/:locale`, `/pages/:locale/:slug`, `/blog/:locale`,
  `/blog/:locale/categories`, `/blog/:locale/posts/:slug`, `/villas/:locale/:slug`, `/regions/…`, `/villa-types/…`,
  `/redirects/:locale/:kind/:slug`, `/sitemap`; tokenlı: `/private-villas/:locale/:token`,
  `/shared-lists/:locale/:token`.
- Yanıtlar yalnız gösterim alanlarını taşır: villa gerçek adı, komisyon, sahip, iç notlar sızmaz (testli).
- Önbellek: Redis'te sürüm etiketli JSON (`cachedJson`); admin her içerik/ayar yazımında etiketi artırır
  (`bumpCache`), eski girdi okunmaz olur. Redis yoksa değer doğrudan hesaplanır ve uyarı loglanır (sessiz değil).
- Tokenlar veritabanında yalnız SHA-256 özeti olarak tutulur (`shared_villa_lists.token_hash`, `villas.private_access_token_hash`);
  token uçlarında IP başına 60 istek/dk sınırı. Gizli villa linki yenilenince eski token geçersiz olur.

### 6. Public site (Astro, SSR)

- Tek yakalayıcı rota `[locale]/[...path].astro` → `resolveView` (adres → görünüm) → `loadPage` (API) → görünüm
  bileşeni. Dosya tabanlı rotalar dile göre bölüm adını değiştiremediği için bu yol seçildi.
- Durumlar: bulunamayan slug için yönlendirme tablosu sorulur (301/308); yoksa 404 (`noindex`); API erişilemezse
  **503** (arama motoruna yanlışlıkla "sayfa yok" denmez); `?page=1` → 301 kanonik.
- Önbellek başlığı: herkese açık sayfalar `public, s-maxage=60, stale-while-revalidate=300`; tokenlı sayfalar
  `private, no-store` + `X-Robots-Tag: noindex, nofollow`.
- SEO: başlık/açıklama kuralları domain'de (`pageTitle`, `clampDescription`), canonical, hreflang, Open Graph,
  JSON-LD (Organization/WebSite, House, BlogPosting, BreadcrumbList), `robots.txt`, `sitemap.xml` (yalnız yayında ve
  `noindex` olmayan kayıtlar).
- Performans: içerik sayfaları **sıfır JavaScript**; görseller `srcset` + `sizes` + `loading="lazy"` (LCP görseli
  `fetchpriority="high"`); stiller harici dosya. React entegrasyonu etkileşimli adalar (arama, takvim, rezervasyon
  formu) için korunur — bu adalar Faz 8'in sonraki bölümünde.
- Güvenlik: Astro CSP hash'leri (`unsafe-inline` yok); ara katman `frame-ancestors 'none'`, `base-uri`, `object-src`
  ekler (Astro'nun CSP'sini ezmeden birleştirir); ayrıca `X-Content-Type-Options`, `Referrer-Policy`,
  `X-Frame-Options`, `Permissions-Policy`, `Cross-Origin-Opener-Policy` ve HTTPS'te HSTS. Tarayıcıdan API'ye
  giden istekler aynı-origin köprüden (`/api/public/v1/*`) **izin listesiyle** geçer (gövde ≤ 16 KB, çerez iletilmez,
  ziyaretçi IP'si `X-Real-IP`).
- Rezervasyon kontrol: token adres **parçasında** (`#token`) taşınır — sunucu loglarına ve Referer'a düşmez; sayfa
  betiği token'ı POST ile gönderir, sonucu `textContent` ile yazar (HTML enjeksiyonu yok). Mail bağlantısı
  `/{dil}/rezervasyon-kontrol#token`.

### 7. Admin listeleri

- Villa listesi `{items, total}` döner (gerçek toplam; sıralama: elle sıra / son değişen / ad; durum filtresi: tümü, yayında, taslak, silinmiş); seçim kutuları için
  ayrı `/villas/options` ucu tüm silinmemiş villaları döner (eski `limit=100` sessizce eksik bırakıyordu).
- İçerik listeleri: arama, durum, kategori filtresi, sıralama, gerçek toplamla sayfalama; filtreler URL'de.

### 8. Villa araması ve fiyat gösterimi (Faz 8.2)

- `GET /public/v1/search/:locale` — ölçütler: tarih (giriş/çıkış), kişi, en az yatak odası, bölge (alt ağaç dahil),
  villa tipi, özellikler (hepsi), havuz (ısıtmalı, korunaklı, çocuk, kapalı), gecelik fiyat aralığı (TRY), sıralama
  (önerilen, fiyat artan/azalan, kapasite), sayfa (24'lük). `GET /public/v1/search/:locale/filters` filtre seçeneklerini
  (bölge ağacı, tipler, özellikler) önbellekten verir.
- **Tek kural kaynağı:** tarih, müsaitlik, minimum konaklama, boş gün (orphan-gap) ve fiyat kararı domain'de
  (`evaluateSearchCandidate`) — rezervasyon talebiyle aynı konaklama kuralları ve aynı fiyat motoru (`quoteStay`).
  Aramanın gösterdiği toplam, teklif ucunun konaklama + temizlik tutarıyla birebir aynıdır (testli).
- Fiyatı olmayan gece içeren tarih aramada gösterilmez (fail-closed). Kuru tanımsız para birimi tahmin edilmez.
- Gösterim TRY: tarihsiz listede "gecelik en düşük" (bugünden sonra geçerli en düşük fiyat), tarihli aramada
  konaklama + temizlik toplamı (havuz ısıtma isteğe bağlı olduğu için hariç). Aynı başlangıç fiyatı bölge, tip,
  anasayfa ve paylaşım listesi kartlarında ve villa detayında da gösterilir.
- Geçersiz parametre 400 değil, yok sayılan filtredir; API uygulanan ölçütleri (`applied`) ve tarih hatasını
  (`dateError`) döner. Site boş/geçersiz alanlı adresi kanonik adrese 302 ile yönlendirir (tarih hatası hariç).
- Önbellek: tarihsiz arama sayfası CDN'de 60 sn; tarihli arama `no-store` (anlık doluluk). Filtreli/sayfalı arama
  `noindex`; filtresiz arama sayfası dizinlenir. Arama ucu IP başına dakikada 120 istek.
- Arayüz JavaScript'siz GET formu (tarayıcının tarih alanı); ek filtreler `<details>` içinde. Takvimli tarih
  seçici ve canlı teklif Faz 8.3'te ada olarak eklenecek.
- `arama` / `search` bölüm adı ayrılmış slug'lara eklendi (bu slug'lı bir CMS sayfası artık oluşturulamaz).

### 9. Villa sayfası takvimi ve canlı teklif (Faz 8.3)

- **Kural tek yerde:** takvim yeni kural içermez. Domain'deki `checkStay` / `checkOutOptions` / `isCheckInDay`
  (`stay-rules/selection.ts`) mevcut `isAvailable`, `evaluateStayRules` (minimum konaklama, boşluk doldurma istisnası,
  boş gün kuralı) ve public tarih politikasını (geçmiş yok, azami gece) birleştirir; fiyatı olmayan gece satılamaz.
  Tarayıcı bunu yalnız seçim kolaylığı için kullanır.
- `GET /public/v1/villas/:id/availability` artık `today`, `unpriced` (fiyatsız geceler) ve `rules` (minimum gece, boş
  gün kuralı, azami gece) da döner; kim/neden bilgisi yine yok.
- `POST /public/v1/quote` (değişti): uygun olmayan konaklamada (dolu, kural ihlali, kapasite, fiyatsız gece, kur yok,
  o tarihte havuz ısıtma yok) **tutar dönmez** — `bookable: false` + `reasons[]` (200). İsteğe bağlı `guests` kapasite
  denetimi yapar. Uygunsa `breakdown` (aynı fiyatlı ardışık geceler, fiyatın kendi para biriminde; indirimde
  indirimsiz fiyat; yabancı parada kullanılan kur) ve TRY özetleri döner. Eski alanlar (`available`, `violations`)
  geriye dönük korunur.
- Fiyat yalnız sunucuda; istemci tutar göndermez (sözleşmede alan yok). Talep oluşturulurken kurallar, müsaitlik ve
  fiyat kilit altında yeniden hesaplanır (teklif sonrası fiyat değişirse talep yeni fiyatla oluşur — testli).
- **Ada:** `BookingWidget` (React, `client:idle`). Takvim WAI-ARIA tarih ızgarası deseninde: roving tabindex, oklar,
  Home/End, PageUp/PageDown, Enter/Space; seçilemeyen gün odaklanabilir ve nedeni okunur; durum yalnız renkle verilmez.
  Ay sayısı adanın genişliğine göre (dar alanda tek ay). Seçim adres çubuğuna yazılır; aramadan gelen tarihler seçili
  açılır. Teklif 250 ms gecikmeyle, eski yanıtlar yok sayılarak yenilenir. Yüklenme/hata/hız sınırı/uygun değil
  durumları ayrı gösterilir. Villa sayfasında toplam JS ≈ 79 KB (gzip); CSP ihlali yok.
- **CTA:** `/{dil}/rezervasyon-talebi?villa=…&checkIn=…&checkOut=…&guests=…` (kullanıcı kararı: ayrı talep sayfası).
  Sayfa sunucu teklifini gösterir (`private, no-store`, `noindex`); online form 8.4'te eklenecek, o zamana kadar
  telefon/e-posta (bilgiler hazır doldurulmuş).
- Gizli bağlantıyla açılan taslak villada takvim ve teklif gösterilmez (`bookable: false`).

### 10. Public rezervasyon talep formu (Faz 8.4)

- **İş kuralları değişmedi (Faz 5):** kurallar, müsaitlik ve fiyat talep anında takvim kilidi altında sunucuda
  yeniden hesaplanır; talep "bekliyor" durumunda oluşur, ödeme alınmaz; ödemesiz talep 48 saatte düşer (KRR-22).
- **Kullanıcı kararları (2026-11-20):** yasal metinler ayarlardan sayfa seçimiyle; e-posta public talepte zorunlu;
  fiyat değişirse talep oluşmaz, yeni tutarla onay istenir; ödeme tercihi (ön ödeme / tamamı) formda seçilir.
- `site_settings.privacy_page_id`, `terms_page_id` (migration 0006, artımlı). İkisi seçili, yayında ve talebin
  dilinde çevirisi olmalı; değilse public talep 409 ("şu an online alınamıyor"), sitede form gösterilmez.
  Hukuki metin içeriği işletmenindir (CMS sayfası).
- Public talep sözleşmesine eklenenler: `email` zorunlu, `privacyAcknowledged: true` (aydınlatma metninin okunduğu
  beyanı; açık rıza değil), `requestKey` (mükerrer koruma), `expectedTotalMinor` (yalnız karşılaştırma).
  Onaylar denetim kaydına yazılır (`termsAccepted`, `privacyAcknowledged`, sayfa yolları); `termsAcceptedAt` kayıtta.
- **Mükerrer koruma:** form başına `requestKey`; Redis'te "işleniyor" (2 dk) → "tamamlandı" (24 saat; token
  saklanmaz). Aynı anahtarla tekrar → aynı kod + yeni kontrol bağlantısı (200); işlem sürerken → 409; başka içerikle
  → 400; başarısız deneme anahtarı serbest bırakır. Formda gönderim sürerken düğme kapalı.
- **Fiyat değişimi:** `expectedTotalMinor` sunucu toplamından farklıysa 409 + `issues[].path = expectedTotalMinor`;
  kayıt ve takvim bloğu oluşmaz. Form yeni teklifi alır, yeni toplamı gösterip yeniden onay ister.
- **Kötüye kullanım:** bot tuzağı alanı, IP başına saatte 5 ve telefon başına günde 3 talep (mevcut); telefon
  sınırı anahtar ayrıldıktan sonra uygulanır (eşzamanlı çift tıklama hak düşürmez); gövde ≤ 16 KB; aynı tarihe ikinci
  talep takvim kilidiyle 409.
- **Sonuç:** yanıt misafirin rezervasyon kontrol bağlantısını içerir (`checkPath`, token yalnız yanıtta); site
  `/{dil}/rezervasyon-kontrol?talep=alindi#token` adresine gider: "talebiniz alındı" bandı + voucher.

### 11. İletişim ve teklif al formları (Faz 8.5)

- Adresler: `/tr/iletisim`, `/tr/teklif-al`, `/en/contact`, `/en/get-an-offer` (yerleşik bölüm adları; aynı slug'lı CMS
  sayfası açılamaz). Site haritası ve hreflang'a dahil; alt bilgide bağlantı. Almanca sonraki fazda (tüm siteyle).
- İletişim: ad, e-posta veya telefondan en az biri, mesaj (≥ 10), KVKK aydınlatma onayı. Teklif al: isteğe bağlı tarih
  aralığı (ikisi birlikte, geçmiş olamaz), yetişkin/çocuk, gecelik bütçe + para birimi, bölge/tip/özellik tercihleri
  (arama süzgeçlerinden, adlarıyla), not; ad, telefon ve **e-posta zorunlu**, KVKK onayı zorunlu.
- Sunucu sırası: doğrulama + bot tuzağı → aynı `requestKey` ise ilk sonuç → KVKK sayfası yayında mı (değilse 409) →
  IP limiti (saatte 5) → kayıt + mailler. **Hatalı istek, bot tuzağı ve tekrar gönderim limit tüketmez.**
- Mükerrer koruma: Redis `pub:inq:req:{offer|contact}:{anahtar}` (işleniyor 120 sn, sonuç 24 saat, içerik parmak izi).
- Kayıt (migration `0007`, yalnız ekleme): `locale` ve `privacy_acknowledged_at`; eski kayıtlarda boş.
- Mail: yöneticiye (TR) zengin bildirim; misafire kendi dilinde (TR/EN) "talebiniz/mesajınız alındı" — yalnız kendi
  gönderdiği bilgiler (durum, iç not, panel bağlantısı yok); kuyruk yükünde kişisel veri yok, gönderim anında okunur.
- Formlar `method="post"`: ada yüklenmeden gönderilse bile kişisel veri adres satırına/loglara düşmez (rezervasyon
  formu dahil).

## Sonuçlar

- Görsel, içerik ve adres kuralları tek kaynakta; public site yalnız gösterir. Yeni bir dil açmak kod değişikliği
  gerektirmez (bölüm adları dil eklenince `routeSegments`'e eklenmeli; yoksa İngilizce bölüm adları kullanılır).
- Migrasyonlar artımlıdır (`0003`–`0005`): Faz 7 ile kurulmuş veritabanı `db:migrate` ile güncellenir; eski
  `*Key` sütunlarında veri yoktu (veri taşıma yok kararı, ADR 0008).
- Açık konular `iyilestirme-envanteri.md` ve yol haritasında: arama/rezervasyon adaları, zengin metin düzenleyicinin
  basitliği, eski sitenin URL eşlemesi (Faz 9, alan adı geçişi), gerçek R2 testi (canlı ön koşulu).
