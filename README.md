# Astro Villa Kiralama

Villa kiralama platformunun yeni nesli: public site, yönetim paneli ve API tek monorepo'da.
Eski Next.js uygulaması (`tatilin-yeri-next`) yalnız **referans** olarak kullanılır; kod kopyalanmaz,
iş kuralları analiz edilip yeniden tasarlanır.

## Yapı

| Yol                  | Ne                                             | Teknoloji                          |
| -------------------- | ---------------------------------------------- | ---------------------------------- |
| `apps/api`           | Tek yazma noktası, tüm iş akışları             | Hono, Node.js                      |
| `apps/web`           | Public site (SSR)                              | Astro + React adaları              |
| `apps/admin`         | Yönetim paneli (SPA)                           | React, Vite, TanStack Router/Query |
| `packages/domain`    | Saf iş kuralları (fiyat, doluluk, rezervasyon) | bağımlılıksız TypeScript           |
| `packages/contracts` | API sözleşmesi                                 | Zod                                |
| `packages/db`        | Şema, migration'lar, bağlantı                  | Drizzle ORM, PostgreSQL            |
| `tools/legacy`       | Eski sistemle davranış karşılaştırma araçları  |                                    |

Paket sınırları lint ile zorlanır: arayüzler veritabanına erişemez, domain hiçbir şeye bağımlı değildir.

## Başlarken

Gereksinimler: Node 24 (`.nvmrc`), pnpm 10 (`corepack enable`), Docker.

```bash
pnpm install
cp .env.example .env
docker compose up -d          # PostgreSQL + Redis

pnpm dev:api                  # http://localhost:4000/health/ready
pnpm dev:web                  # http://localhost:4321
pnpm dev:admin                # http://localhost:5173
```

## Komutlar

| Komut                             | Açıklama                                                           |
| --------------------------------- | ------------------------------------------------------------------ |
| `pnpm check`                      | format + lint + typecheck + test (PR öncesi)                       |
| `pnpm test`                       | tüm testler (`TEST_DATABASE_URL` tanımlıysa DB entegrasyonu dahil) |
| `pnpm typecheck`                  | tüm paketlerde strict tip denetimi                                 |
| `pnpm lint`                       | ESLint + paket sınırı kuralları                                    |
| `pnpm build`                      | tüm uygulamaları derler                                            |
| `pnpm db:generate` / `db:migrate` | şemadan migration üret / uygula                                    |

## Dokümanlar

- [Mevcut sistem analizi](docs/mevcut-sistem-analizi.md) — modüller, bağımlılıklar, korunacaklar, teknik borç
- [Monorepo yapısı ve paket sınırları](docs/monorepo-yapisi.md)
- [Test ve güvenlik senaryoları](docs/test-ve-guvenlik-senaryolari.md)
- [Domain iş kuralları envanteri](docs/domain-kurallari.md)
- [API / admin / web iletişim modeli](docs/iletisim-modeli.md)
- [Güvenlik ve deployment](docs/guvenlik-ve-deployment.md)
- [Şifreleme anahtarı: yedekleme ve kurtarma](docs/sifreleme-anahtari.md)
- [Veritabanı tasarımı](docs/veritabani-tasarimi.md)
- [İyileştirme envanteri](docs/iyilestirme-envanteri.md)
- [Yol haritası](docs/yol-haritasi.md)
- [Mimari kararlar (ADR)](docs/adr/README.md)
- [Eski test envanteri](docs/legacy/test-envanteri.md)

## Çalışma kuralları

1. Eski projeye dokunulmaz.
2. Kod kopyalanmaz; iş kuralı analiz edilir, yeniden tasarlanır.
3. TypeScript strict; `any` yok.
4. Her modül bağımsız ve testli; gereksiz soyutlama yok.
5. Güvenlik, performans ve veri bütünlüğü baştan tasarlanır.
6. Her faz sonunda testler çalıştırılır, rapor verilir; onaysız sonraki büyük faza geçilmez.
