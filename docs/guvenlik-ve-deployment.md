# Güvenlik ve Deployment Mimarisi

## Güvenlik

### Kimlik doğrulama (Faz 3)

- Şifre: **Argon2id** (OWASP parametreleri). Eski hash'ler (scrypt/bcrypt) girişte doğrulanır ve
  başarılı girişte Argon2id'ye yükseltilir — kullanıcıların şifre sıfırlaması gerekmez.
- Access token: JWT (HS256, `kid` ile anahtar rotasyonu), 15 dk, yalnız çerezde.
- Refresh token: rastgele 256 bit, DB'de SHA-256 hash, her kullanımda **döner**; eski token tekrar
  kullanılırsa (çalınma belirtisi) o oturum ailesi tamamen iptal edilir.
- Başarısız giriş kilidi: 5 deneme / 15 dk (hesap bazlı) + IP bazlı rate limit.
- TOTP 2FA: secret AES-256-GCM ile şifreli, ayrı anahtar; kurtarma kodları hash'li, tek kullanımlık.
  📌 **Karar (2026-11-20):** Tüm admin hesaplarında 2FA zorunludur; 2FA kurmamış hesap ilk girişte kuruluma yönlendirilir.

### Yetkilendirme

- Her admin ucu izin bildirmeden kaydedilemez (rota tanımı izni zorunlu parametre olarak alır):
  **varsayılan reddet**. Testte tüm admin rotaları taranır, izinsiz rota varsa test kırılır.
- İzin kataloğu kodda; kullanıcıya atanan izinler tabloda.

### Girdi, çıktı, veri

- Tüm girdiler Zod ile doğrulanır (gövde, sorgu, parametre). Bilinmeyen alanlar reddedilir.
- SQL yalnız Drizzle'ın parametreli sorgularıyla; ham SQL yalnız `sql` şablonuyla.
- Zengin metin (sayfa, blog) **kaydederken** sanitize edilir; public site güvenli HTML'i basar.
- JSON-LD ve gömülü içerik kaçışlanır.
- Dış adreslere istek (iCal, geocode, KTB, Kiraligim) SSRF korumalı tek bir HTTP istemcisinden geçer:
  özel IP aralıkları, yönlendirme zinciri ve boyut/süre limitleri.
- Dosya yükleme: R2 presigned URL, içerik tipi + boyut sınırı imzada; dosya adı sunucu üretir.
- Kişisel veri (KVKK): kimlik/pasaport numarası uygulama seviyesinde şifrelenir; loglarda maskelenir;
  saklama süresi tanımlanır ve süresi dolan kayıtlar anonimleştirilir.
- Audit log: admin'in her yazma işlemi (kim, ne, önce/sonra) ekleme-yalnız tabloda.

### Altyapı

- Redis zorunlu: rate limit **fail-closed** (Redis yoksa API açılmaz).
- Rate limit grupları: giriş, 2FA, public form gönderimleri (rezervasyon, teklif, iletişim), arama.
- Güvenlik başlıkları: API (`secureHeaders`), web ve admin için sıkı CSP (nonce'lu), HSTS, `frame-ancestors`.
- Sırlar yalnız ortam değişkenlerinde; açılışta doğrulanır. Anahtarlar amaç bazında ayrıdır
  (JWT, TOTP şifreleme, PII şifreleme, Kiraligim).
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
