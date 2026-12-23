# Güvenlik ve Deployment Mimarisi

## Güvenlik

### Kimlik doğrulama ve oturum (Faz 3 — uygulandı)

Ayrıntı ve gerekçe: [ADR 0011](adr/0011-kimlik-dogrulama-ve-oturum.md).

- Şifre: scrypt (N=2^15, r=8, p=3), en az 12 karakter, yaygın/e-posta içeren şifre reddi.
- Oturum: opak 256 bit token, `__Host-` HttpOnly Secure SameSite=Strict çerez, DB'de hash; 15 dk'da yenilenir,
  eski token tekrar kullanılırsa oturum ailesi kapatılır. 12 saat mutlak / 2 saat hareketsizlik.
- 2FA zorunlu (TOTP, tekrar oynatma korumalı) + 10 tek kullanımlık kurtarma kodu; secret AES-256-GCM.
- Kaba kuvvet: IP ve e-posta hız sınırı (Redis, fail-closed) + 10 hatalı şifre / 5 hatalı kodda geçici kilit.
- CSRF: SameSite=Strict + `Origin` kontrolü. Davet/sıfırlama bağlantıları tek kullanımlık ve hash'li.

### Yetkilendirme (Faz 3 — uygulandı)

- Her admin rotası erişim kuralını bildirmeden kaydedilemez; rota tarama testi izinsiz rotayı yakalar
  (**varsayılan ret**). Rol ve izin modeli: [ADR 0010](adr/0010-rbac.md).
- Etkin izinler Redis'te `authz_version` ile önbellekli; rol/izin/hesap değişikliği bir sonraki istekte etkili.
- Yetki yükseltme, kendi yetkisini değiştirme, Super Admin hesabını yönetme (KRR-20) ve son Super Admin
  kuralları hem API'de hem veritabanında zorlanır.

### Yönetim komutları ve acil erişim

| Komut                                                          | Ne zaman                                       |
| -------------------------------------------------------------- | ---------------------------------------------- |
| `node dist/cli.js create-super-admin --email E --name AD`      | İlk kurulum (aktif Super Admin varsa reddeder) |
| `node dist/cli.js recover-super-admin --email E [--reset-mfa]` | Tek Super Admin şifresini/2FA'sını kaybettiyse |

Komutlar yalnız sunucu kabuğundan çalışır, bağlantıyı terminale yazar (hiçbir yerde saklanmaz) ve denetim
kaydına `cli.*` olarak işlenir.

### Sırlar

| Değişken                                                  | Not                                                                                                                                 |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `DATA_ENCRYPTION_KEY`                                     | 32 bayt, base64. 2FA secret, kimlik no, IBAN şifrelemesi. **Yedekleme ve kurtarma: [sifreleme-anahtari.md](sifreleme-anahtari.md)** |
| `DATA_ENCRYPTION_KEY_ID`, `DATA_ENCRYPTION_PREVIOUS_KEYS` | Anahtar değişimi (API yanlış anahtarla açılmaz: parmak izi kontrolü)                                                                |
| `R2_*`, `MEDIA_PUBLIC_BASE_URL`                           | Görsel deposu: herkese açık ve özel iki ayrı kova; erişim anahtarı yalnız bu iki kovaya yetkili                                     |
| `REDIS_URL`                                               | Zorunlu; yoksa API açılmaz                                                                                                          |
| `ADMIN_ORIGIN`                                            | CSRF kontrolü ve e-posta bağlantıları                                                                                               |

### Görseller (Faz 4)

- Kovalar: `R2_PUBLIC_BUCKET` (CDN alan adına bağlı) ve `R2_PRIVATE_BUCKET` (herkese kapalı). R2 API anahtarı
  yalnız bu iki kovaya "Object Read & Write" yetkili oluşturulur.
- Özel kova CORS: `AllowedOrigins: [ADMIN_ORIGIN]`, `AllowedMethods: [PUT]`, `AllowedHeaders: [content-type]`, `MaxAgeSeconds: 600`.
- Özel kova yaşam döngüsü: `uploads/` öneki 1 günde silinir.
- Ayrıntı: [ADR 0012](adr/0012-gorsel-isleme.md).
- **Canlıya çıkış ön koşulu (açık):** gerçek R2 kovalarıyla imzalı yükleme, işleme, herkese açık URL ve silme
  kuyruğu uçtan uca denenmeli; otomatik testler bellek içi depoyla çalışır.

### Rezervasyon ve public uçlar (Faz 5)

- Public hız sınırları (Redis; erişilemezse istek reddedilir): teklif 60/dk/IP, doluluk 120/dk/IP, talep 5/saat/IP ve
  3/gün/telefon. Proxy arkasında yalnız `X-Real-IP` güvenilir (`TRUST_PROXY`).
- Public yanıtlar kişisel veri ve blok türü taşımaz; tutar istemciden alınmaz.

### Zamanlanmış işler, mail, dış istekler (Faz 6)

- Coolify Scheduled Tasks: API imajında `node dist/jobs.js <iş>`; liste ve cron'lar ADR 0014'te. Cron için HTTP ucu
  ve paylaşılan sır yoktur.
- Ortam: `MAIL_DRIVER=resend` + `RESEND_API_KEY` (üretimde `memory` reddedilir), `MAIL_FROM`, `MAIL_ADMIN_NOTIFY_TO`,
  `PUBLIC_SITE_ORIGIN`, `PUBLIC_API_ORIGIN` (iCal dışa aktarma bağlantıları).
- Resend'de gönderen alan adı doğrulanmalı (SPF, DKIM); doğrulanmamış alan → kalıcı hata olarak kuyrukta görünür.
- Dış istekler yalnız https; sunucu çıkış kurallarında iç ağa erişim ayrıca kapatılmalı (uygulama denetimi ikinci katman).
- Saklama süreleri ADR 0014 §8.
- **Canlı öncesi:** gerçek Resend gönderimi, Coolify görevleri, üretim ağından TCMB/KTB erişimi.

### Admin paneli (Faz 7)

- Admin SPA, API ile **aynı origin** altında sunulur (`/api` → API); oturum çerezi `__Host-`, HttpOnly, SameSite=Strict.
  `ADMIN_ORIGIN` panelin gerçek adresiyle birebir aynı olmalı (CSRF Origin kontrolü).
- Arayüzdeki gizleme yalnız kolaylıktır; tüm izinler API'de (ADR 0015). Kur kaynağı ve manuel kur kuralı ADR 0015.

## Canlıya geçiş kontrol listesi (ön koşullar)

Bu maddeler faz ilerlemesini engellemez; **yayından önce** hepsi işaretlenmiş olmalıdır (karar 2026-11-20).

| #     | Madde                                                                                                                                                                                                                                                                                                                                                                                   | Kaynak   | Durum |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ----- |
| CL-1  | Gerçek R2 kovaları: imzalı yükleme (özel kova CORS dahil), işleme, herkese açık URL, silme kuyruğu uçtan uca                                                                                                                                                                                                                                                                            | Faz 4    | 📋    |
| CL-2  | Resend: gönderen alan adı SPF ve DKIM doğrulaması                                                                                                                                                                                                                                                                                                                                       | Faz 6    | 📋    |
| CL-3  | Resend: gerçek e-posta gönderimi (rezervasyon, davet, şifre sıfırlama, yönetici bildirimi) ve kuyruk izleme                                                                                                                                                                                                                                                                             | Faz 6    | 📋    |
| CL-4  | Üretim ağından TCMB erişimi (`tcmb-rates` işi elle çalıştırılıp kur alınmalı)                                                                                                                                                                                                                                                                                                           | Faz 6    | 📋    |
| CL-5  | Üretim ağından KTB belge sorgusu (tekil kontrol)                                                                                                                                                                                                                                                                                                                                        | Faz 6    | 📋    |
| CL-7  | Coolify Scheduled Tasks kurulumu (ADR 0014 tablosu) ve ilk çalışmaların "Görevler" ekranında görülmesi                                                                                                                                                                                                                                                                                  | Faz 6    | 📋    |
| CL-8  | Panel adresi = `ADMIN_ORIGIN`; HTTPS; ilk Super Admin CLI ile oluşturulup 2FA kurulumu                                                                                                                                                                                                                                                                                                  | Faz 3, 7 | 📋    |
| CL-9  | Public site: `SITE_ORIGIN` (canonical/hreflang/sitemap) ve API'de `PUBLIC_SITE_ORIGIN` aynı üretim adresi                                                                                                                                                                                                                                                                               | Faz 8    | 📋    |
| CL-10 | Public site → API yalnız iç ağdan (`API_INTERNAL_URL`); API'de `TRUST_PROXY=true` ve API dışarıya kapalı                                                                                                                                                                                                                                                                                | Faz 8    | 📋    |
| CL-11 | CDN/proxy `Cache-Control`'a uyuyor: tokenlı sayfalar önbelleğe alınmıyor, `s-maxage=60` diğerlerinde                                                                                                                                                                                                                                                                                    | Faz 8    | 📋    |
| CL-12 | Logo/vitrin/kapak görselleri gerçek R2 ile panelden yüklenip sitede görüldü (CL-1'in içerik görselleri için tekrarı)                                                                                                                                                                                                                                                                    | Faz 8    | 📋    |
| CL-13 | KVKK aydınlatma metni ve kiralama koşulları hukukçu tarafından onaylanıp yayınlandı; Ayarlar'da seçili                                                                                                                                                                                                                                                                                  | Faz 8.4  | 📋    |
| CL-14 | **Zorunlu:** API `TRUST_PROXY=true` ve proxy gerçek ziyaretçi IP'sini `X-Real-IP` ile iletiyor (doğrulama: iki farklı ağdan form gönderiminde limit ayrı sayılıyor). `false` iken siteden gelen tüm istekler tek IP sayılır; rezervasyon, iletişim ve teklif formlarının saatlik IP limiti (5) bütün ziyaretçiler arasında ortak tükenir. Yerel geliştirmede (`.env`) `false` kalabilir | Faz 8.5  | 📋    |

### Girdi, çıktı, veri

- Tüm girdiler Zod ile doğrulanır (gövde, sorgu, parametre). Bilinmeyen alanlar reddedilir.
- SQL yalnız Drizzle'ın parametreli sorgularıyla; ham SQL yalnız `sql` şablonuyla.
- Zengin metin (sayfa, blog) **kaydederken** sanitize edilir; public site güvenli HTML'i basar.
- JSON-LD ve gömülü içerik kaçışlanır.
- Dış adreslere istek (iCal, geocode, KTB) SSRF korumalı tek bir HTTP istemcisinden geçer:
  özel IP aralıkları, yönlendirme zinciri ve boyut/süre limitleri.
- Dosya yükleme: R2 presigned URL, içerik tipi + boyut sınırı imzada; dosya adı sunucu üretir.
- Kişisel veri (KVKK): kimlik/pasaport numarası uygulama seviyesinde şifrelenir; loglarda maskelenir;
  saklama süresi tanımlanır ve süresi dolan kayıtlar anonimleştirilir.
- Audit log: kimlik olayları (giriş, çıkış, 2FA, şifre, oturum) API'den; hesap, rol ve izin değişiklikleri
  veritabanı trigger'larından otomatik — kim, ne, önce/sonra; ekleme-yalnız tablo. Şifre/token/secret asla yazılmaz.

### Altyapı

- Redis zorunlu: rate limit **fail-closed** (Redis yoksa API açılmaz; çalışırken erişilemezse giriş ve admin uçları hata verir).
- Rate limit grupları: giriş, 2FA, public form gönderimleri (rezervasyon, teklif, iletişim), arama.
- Güvenlik başlıkları: API (`secureHeaders`), web ve admin için sıkı CSP (nonce'lu), HSTS, `frame-ancestors`.
- Sırlar yalnız ortam değişkenlerinde; açılışta doğrulanır.
- Bağımlılık güvenliği: CI'da `pnpm audit`, lockfile zorunlu, Renovate ile kontrollü güncelleme.

## Deployment

### Ortam

Mevcut altyapı korunur: **Hetzner VPS + Coolify**, önünde **Cloudflare**.

| Servis     | İmaj / çalışma                           | Not                            |
| ---------- | ---------------------------------------- | ------------------------------ |
| `api`      | Node 24 slim, `node dist/server.js`      | açılışta migration, sonra HTTP |
| `jobs`     | aynı API imajı, `node dist/jobs.js <iş>` | Coolify Scheduled Tasks        |
| `web`      | Node 24 slim, Astro standalone           | SSR                            |
| `admin`    | statik dosyalar (Caddy/nginx)            | `/api` → api proxy             |
| `postgres` | PostgreSQL 17                            | günlük yedek + WAL arşivi → R2 |
| `redis`    | Redis 8                                  | AOF açık                       |

### Ortamlar

- **local:** `docker compose up -d` (PostgreSQL + Redis) + `pnpm dev:*`.
- **staging:** üretimle aynı yapı, ayrı veritabanı; her `main` birleşmesinde otomatik deploy.
  Yayın öncesi uçtan uca provalar burada yapılır.
- **production:** etiketli sürüm (`v1.2.3`) ile, onaylı deploy.

### Sürüm akışı

1. PR → CI: format, lint, typecheck, test (gerçek PostgreSQL ile), build.
2. `main` → imajlar oluşturulur (git SHA etiketli) → staging deploy → smoke test (`/health/ready`).
3. Etiket → aynı imaj production'a (yeniden derleme yok; test edilen imaj yayına çıkar).
4. API açılışı: migration → başarılıysa trafik. Coolify sağlık kontrolü `/health/ready`.
5. Geri alma: önceki imaj etiketine dönüş. Migration'lar geriye uyumlu yazıldığı için
   (iki aşamalı kolon silme) eski imaj yeni şemayla çalışabilir.

### İzleme

- Yapılandırılmış JSON loglar (istek kimliği ile), Coolify log toplama.
- Hata izleme (ör. Sentry) — Faz 10.
- Uptime izleme: `/health/ready` dışarıdan.
- Yedek geri yükleme ayda bir staging'de **denenir** (denenmemiş yedek, yedek değildir).
