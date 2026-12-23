# Coolify'a kurulum (villadirekt — deneme sitesi)

Kaynak: GitHub `kalkandigitalcom/villadirekt-next`, dal **`astro`** (canlı Next.js sitesi `main` dalından yayında kalır;
bu dala gönderim canlı siteyi etkilemez).

## Kaynaklar (Coolify, proje "villadirekt.de", sunucu yazvillam-vps)

| Kaynak           | Tür                                                  | Not                                        |
| ---------------- | ---------------------------------------------------- | ------------------------------------------ |
| `villa-astro-db` | PostgreSQL 17 (Coolify veritabanı)                   | Dışarı açık değil; günlük yedek tanımlanır |
| `villa-astro`    | Docker Compose (`deploy/docker-compose.coolify.yml`) | `api`, `web`, `admin`, `redis` servisleri  |

Compose uygulamasında **Connect To Predefined Network** açık olmalı (API veritabanına iç adresten bağlanır).

## Alan adları

| Servis  | Alan adı (deneme)               | Port |
| ------- | ------------------------------- | ---- |
| `web`   | `https://yeni.villadirekt.com`  | 4321 |
| `admin` | `https://panel.villadirekt.com` | 80   |

DNS (Cloudflare): iki `A` kaydı → yazvillam-vps IP'si. Sertifikayı Traefik (Let's Encrypt) alır; Cloudflare proxy
kapalı (gri bulut) başlanır, sertifika alındıktan sonra açılabilir (SSL modu "Full (strict)").

## Ortam değişkenleri (Coolify → Environment Variables)

Sırlar yalnız Coolify'da girilir; depoya yazılmaz.

| Değişken                                                    | Değer                                                        |
| ----------------------------------------------------------- | ------------------------------------------------------------ |
| `DATABASE_URL`                                              | `villa-astro-db` iç bağlantı adresi (Coolify verir)          |
| `ADMIN_ORIGIN`                                              | `https://panel.villadirekt.com`                              |
| `PUBLIC_SITE_ORIGIN`                                        | `https://yeni.villadirekt.com`                               |
| `PUBLIC_API_ORIGIN`                                         | `https://panel.villadirekt.com/api`                          |
| `SITE_HOSTNAMES` (derleme değişkeni)                        | `yeni.villadirekt.com`                                       |
| `DATA_ENCRYPTION_KEY`                                       | 32 bayt base64 — **yedeği şart**, bkz. sifreleme-anahtari.md |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Cloudflare R2 API anahtarı (yalnız iki kovaya)               |
| `R2_PUBLIC_BUCKET`, `R2_PRIVATE_BUCKET`                     | ör. `villa-astro-public`, `villa-astro-private`              |
| `MEDIA_PUBLIC_BASE_URL`                                     | açık kovanın alan adı, ör. `https://media.villadirekt.com`   |
| `RESEND_API_KEY`, `MAIL_FROM`                               | Resend; gönderen alan adı doğrulanmış olmalı                 |
| `MAIL_ADMIN_NOTIFY_TO`                                      | yönetici bildirim adresleri (virgülle)                       |
| `MAIL_DRIVER`                                               | `paused`: Resend henüz yokken; mailler kuyrukta bekler        |

## Açılış sırası

1. API başlarken migration'ları uygular (`node dist/migrate.js`), sonra sunucuyu açar.
2. Veri taşıma (bir kez, boş veritabanına): `packages/db/scripts/import-villadirekt.ts` → `--apply`.
3. Görsel taşıma: `apps/api/scripts/import-villadirekt-images.ts` → `--apply`.
4. İlk yönetici: API kapsayıcısında `node dist/cli.js create-super-admin --email … --name …` (bağlantı terminale yazılır).
5. Zamanlanmış işler: Coolify Scheduled Tasks, API servisinde `node dist/jobs.js <iş>` (liste: `node dist/jobs.js list`).
