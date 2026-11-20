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

## Sonuçlar

- Görsel, içerik ve adres kuralları tek kaynakta; public site yalnız gösterir. Yeni bir dil açmak kod değişikliği
  gerektirmez (bölüm adları dil eklenince `routeSegments`'e eklenmeli; yoksa İngilizce bölüm adları kullanılır).
- Migrasyonlar artımlıdır (`0003`–`0005`): Faz 7 ile kurulmuş veritabanı `db:migrate` ile güncellenir; eski
  `*Key` sütunlarında veri yoktu (veri taşıma yok kararı, ADR 0008).
- Açık konular `iyilestirme-envanteri.md` ve yol haritasında: arama/rezervasyon adaları, zengin metin düzenleyicinin
  basitliği, eski sitenin URL eşlemesi (Faz 9, alan adı geçişi), gerçek R2 testi (canlı ön koşulu).
