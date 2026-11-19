# Monorepo Yapısı ve Paket Sınırları

## Hedef yapı

```
astro-villa-kiralama/
├── apps/
│   ├── api/            Hono + Node.js — TEK yazma noktası, tüm iş akışları
│   │   └── src/
│   │       ├── modules/<modül>/   routes.ts · service.ts · repository.ts (+ testleri)
│   │       ├── http/              ortak middleware: hata, auth, izin, rate limit, önbellek
│   │       ├── jobs/              zamanlanmış işler (CLI ile çalışır, HTTP'ye açık değil)
│   │       ├── app.ts             uygulama kurulumu (bağımlılıklar parametre)
│   │       ├── server.ts          HTTP giriş noktası
│   │       └── jobs.ts            iş (job) giriş noktası
│   ├── web/            Astro + React adaları — public site (SSR)
│   ├── admin/          React + Vite + TanStack Router/Query — yönetim paneli (SPA)
│   └── legacy-import/  Eski veritabanından veri aktarımı (ETL); eskiye yazmaz
├── packages/
│   ├── domain/         Saf iş kuralları. Bağımlılığı YOK.
│   ├── contracts/      Zod şemaları: API istek/yanıt sözleşmesi
│   ├── db/             Drizzle şeması, migration'lar, bağlantı
│   └── i18n/           (Faz 4) dil kaydı, sözlükler, yerelleştirilmiş URL üretimi
├── tools/
│   ├── legacy/         eski sistemden veri aktarımı (ETL), test envanteri
│   └── docker/         yerel geliştirme yardımcıları
└── docs/               mimari kararlar, analiz, yol haritası
```

## Paket sınırları (lint ile zorlanır)

```
            ┌──────────┐
            │  domain  │  ← hiçbir şeye bağımlı değil
            └────▲─────┘
       ┌─────────┼──────────┐
 ┌─────┴────┐ ┌──┴──┐       │
 │contracts │ │ db  │       │
 └────▲─────┘ └──▲──┘       │
      │          │          │
      │     ┌────┴───┐      │
      ├─────┤  api   ├──────┤
      │     └────────┘      │
 ┌────┴───────┐      ┌──────┴─────┐
 │ web, admin ├──────► (domain)   │
 └────────────┘      └────────────┘
```

| Paket          | Kullanabilir              | Kullanamaz                             |
| -------------- | ------------------------- | -------------------------------------- |
| `domain`       | —                         | her şey (framework, DB, Node API, zod) |
| `contracts`    | zod, domain               | db, api, hono, react                   |
| `db`           | drizzle, postgres, domain | contracts, api, hono, react            |
| `api`          | hepsi                     | —                                      |
| `web`, `admin` | contracts, domain         | db, api, drizzle, postgres             |

Bu kurallar `eslint.config.js` içinde `no-restricted-imports` ile tanımlıdır; ihlal CI'ı kırar.
Ek olarak `packages/domain/test/architecture.test.ts` domain'e bağımlılık eklenmesini engeller.

**Neden web/admin domain'i kullanabilir?** Fiyat önizleme, takvimde gece durumu, form
doğrulaması gibi işlemler tarayıcıda anında yapılmalı. Aynı saf fonksiyon sunucuda da
çalışır; **ama nihai karar her zaman API'nindir** (istemci hesabı yalnız gösterim içindir).

## API içindeki modül yapısı

Her modül üç dosyadan oluşur; ek katman yalnız gerçekten gerektiğinde eklenir:

| Dosya           | Sorumluluk                                                                                      |
| --------------- | ----------------------------------------------------------------------------------------------- |
| `routes.ts`     | HTTP: girdiyi `contracts` şemasıyla doğrula, izin kontrolü, servisi çağır, yanıtı döndür        |
| `service.ts`    | Kullanım senaryosu: transaction, domain kurallarını çağır, repository'yi kullan, audit/olay yaz |
| `repository.ts` | Drizzle sorguları. İş kuralı içermez.                                                           |

Repository için arayüz/soyutlama **yazılmaz**; servis testleri gerçek PostgreSQL'e karşı koşar
(sahte veritabanı, gerçek davranışı test etmez). Domain kuralları zaten saf olduğu için
servislerde kalan şey "doğru sırayla, doğru transaction içinde çağırmak"tır.

### Modül listesi

| Modül           | Kapsam                                                                                       |
| --------------- | -------------------------------------------------------------------------------------------- |
| `auth`          | giriş, oturum yenileme, çıkış, TOTP, kurtarma kodları                                        |
| `users`         | admin kullanıcıları, izinler                                                                 |
| `catalog`       | villa, tipler, özellikler, kurallar, fiyata dahiller, lokasyonlar, mesafeler, mülk sahipleri |
| `media`         | görseller, R2 presigned upload, ZIP paylaşım linkleri                                        |
| `pricing`       | fiyat aralıkları, indirimler, döviz kurları, fiyat teklifi (quote)                           |
| `availability`  | doluluk blokları, harici takvimler, kısa boşluklar                                           |
| `reservations`  | public talep, admin CRUD, durum geçişleri, ödeme linkleri, voucher, paylaşım                 |
| `finance`       | komisyon raporları                                                                           |
| `content`       | sayfa, blog, menü, SSS, koleksiyonlar, popup, site ayarları, yönlendirmeler                  |
| `i18n`          | site dilleri, çeviriler                                                                      |
| `search`        | filtreli arama, AI arama ayrıştırıcısı                                                       |
| `integrations`  | Kiraligim, KTB, TCMB                                                                         |
| `notifications` | mail şablonları, outbox                                                                      |
| `audit`         | aktivite kaydı                                                                               |

## Paket tüketim modeli

Workspace paketleri derlenmeden, TypeScript kaynağı olarak tüketilir (`exports: "./src/index.ts"`).
Derleme, son halkadaki uygulamada yapılır: API esbuild ile tek dosyaya paketlenir, web ve admin
Vite ile derlenir. Ara derleme adımı ve `dist` senkronizasyon sorunu yoktur.

Sürümler `pnpm-workspace.yaml` içindeki **catalog** ile tek yerden yönetilir.
