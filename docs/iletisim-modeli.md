# API, Admin ve Public Site Arasındaki İletişim Modeli

## İlke

**Veritabanına yalnız API dokunur.** Admin ve public site, API'nin HTTP istemcisidir.
Sözleşme `@villa/contracts` içindeki Zod şemalarıdır; API girdiyi bu şemalarla doğrular,
istemciler aynı şemalardan türetilen tipleri kullanır.

```
                      Cloudflare (DNS, CDN, WAF)
                                │
                     ┌──────────┴───────────┐
                     │  Reverse proxy       │  (Coolify / Traefik)
                     └──┬──────────┬────────┘
      www.alanadi.com   │          │   admin.alanadi.com
     ┌──────────────────▼──┐   ┌───▼─────────────────────┐
     │  web (Astro SSR)    │   │  admin (statik SPA)     │
     │  /api/* ─► api      │   │  /api/* ─► api          │
     └──────────┬──────────┘   └───────────┬─────────────┘
                │ iç ağ (SSR veri çekimi)   │ aynı origin
                ▼                           ▼
            ┌──────────────────────────────────┐
            │  api (Hono)                      │
            │  /public/v1/*   /admin/v1/*      │
            └──────┬───────────────┬───────────┘
                   │               │
              PostgreSQL         Redis          R2 (görseller; tarayıcıya presigned URL)
```

## Uç nokta grupları

| Grup           | Kim kullanır       | Kimlik               | Önbellek                         |
| -------------- | ------------------ | -------------------- | -------------------------------- |
| `/public/v1/*` | web (SSR + adalar) | anonim               | Redis + HTTP önbellek başlıkları |
| `/admin/v1/*`  | admin              | oturum çerezi + izin | yok (`no-store`)                 |
| `/health/*`    | orchestrator       | yok                  | yok                              |

Sürüm (`v1`) URL'dedir. Kırıcı değişiklik → yeni sürüm; eski sürüm istemciler geçene kadar yaşar.

## Public site ↔ API

- **Sayfa verisi:** Astro sayfası sunucuda render edilirken API'yi **iç ağdan**
  (`http://api:4000/public/v1/...`) çağırır. Tarayıcı API'yi görmez; tek istek, düşük gecikme.
- **Adalar (takvim, fiyat teklifi, rezervasyon formu, arama, favoriler):** tarayıcıdan aynı origin
  altındaki `/api/public/v1/...` yoluna istek atar; proxy API'ye iletir. CORS gerekmez.
- **Köprü (Faz 8, ADR 0016):** `apps/web/src/pages/api/public/v1/[...path].ts` yalnız izin listesindeki uçları
  (rezervasyon kontrol, teklif, rezervasyon talebi, teklif/iletişim formu, doluluk) iletir; gövde ≤ 16 KB, çerez ve
  diğer başlıklar iletilmez, ziyaretçi IP'si `X-Real-IP` olarak geçer (API'de `TRUST_PROXY=true`, API iç ağda).
  Üretimde aynı işi reverse proxy yapabilir.
- **Ortam:** site sunucusunda `API_INTERNAL_URL` (ör. `http://api:4000`) ve `SITE_ORIGIN` (kanonik adres); API'de
  `PUBLIC_SITE_ORIGIN` aynı adres olmalı (mail ve paylaşım bağlantıları). Sır yoktur.
- **Önbellek:**
  - API, sık okunan public verileri Redis'te **sürüm etiketli** tutar (`cachedJson`): anahtar, etiketlerin
    (`settings`, `content`, `catalog`, `villas` …) güncel sürümünü içerir. Admin bir kaydı değiştirdiğinde ilgili
    etiketin sürümü **aynı istekte** artırılır (`bumpCache`); eski girdiler okunmaz olur, TTL ile silinir. Redis
    erişilemezse değer doğrudan hesaplanır ve uyarı loglanır.
  - Doluluk ve fiyat teklifi önbelleğe **alınmaz** veya çok kısa tutulur (rezervasyon doğruluğu öncelikli).
  - Astro SSR yanıtları `Cache-Control: public, s-maxage=60, stale-while-revalidate=300` ile
    Cloudflare'de önbelleklenir; içerik değişikliği en geç 1 dakikada yansır. Tokenlı sayfalar
    (gizli villa, paylaşım listesi) `private, no-store`. (Anında CDN temizleme ihtiyaç olursa Faz 9.)
- **Rezervasyon talebi:** istemci yalnız _niyet_ gönderir (villa, tarihler, kişi sayısı, havuz ısıtma
  seçimi, misafir bilgileri). Tüm tutarları sunucu hesaplar ve yanıtta döner.

## Admin ↔ API

- Admin SPA, `admin.alanadi.com` altında statik dosya olarak sunulur; `/api/*` aynı origin'den API'ye gider.
- **Oturum:** `__Host-` önekli, `HttpOnly`, `Secure`, `SameSite=Strict` çerezler.
  Kısa ömürlü access token + dönen (rotating) refresh token. Token JavaScript'e hiç verilmez
  (XSS ile çalınamaz).
- **CSRF:** SameSite=Strict + durum değiştiren her istekte `Origin` başlığı kontrolü.
- **Veri yönetimi:** TanStack Query. Sorgu anahtarları modül bazlı (`["villas", id]`); bir mutasyon
  ilgili anahtarları geçersiz kılar. Sunucu verisi istemcide kopyalanmaz, Query önbelleğidir.
- **İzinler:** API her uç noktada izni kontrol eder (varsayılan: reddet). Admin menüsü, giriş
  yanıtındaki izin listesine göre gizler/gösterir — bu yalnız kullanıcı deneyimi içindir, güvenlik API'dedir.
- **Hatalar:** tüm hatalar `ApiErrorBody` biçimindedir; `VALIDATION_FAILED` alan bazlı `issues` taşır
  ve form alanlarına eşlenir. `CONFLICT` (ör. tarih çakışması) kullanıcıya anlaşılır mesajla gösterilir.

## Tip güvenliği

İstemci tarafında küçük, elle yazılmış bir `apiClient` olur (fetch sarmalayıcı): yanıtı
`contracts` şemasıyla doğrular (geliştirme ve testte), hatayı `ApiErrorBody`'ye çevirir.
Hono RPC (`hc`) **kullanılmaz**: istemcileri API'nin iç tiplerine bağlar ve paket sınırını deler.

## Arka plan işleri

- Zamanlanmış işler (harici takvim senkronu, kur, temizlik, kısa boşluklar, Kiraligim) API
  imajındaki ayrı bir giriş noktasıyla çalışır: `node dist/jobs.js <iş-adı>`.
  Coolify Scheduled Tasks container içinde tetikler. HTTP'ye açık cron ucu **yoktur**.
- **Mail gönderimi outbox ile:** iş akışı (ör. rezervasyon talebi) maili aynı transaction içinde
  `mail_outbox` tablosuna yazar; API süreci içindeki hafif bir döngü tabloyu birkaç saniyede bir
  boşaltır (`FOR UPDATE SKIP LOCKED`), başarısızları artan aralıklarla tekrar dener. Mail servisi
  çökse bile rezervasyon kaybolmaz, mail kaybolmaz.
- Webhook'lar (Kiraligim) imza doğrulamalı public uçtur; işlem kayıt edilip hızlıca 200 döner.
