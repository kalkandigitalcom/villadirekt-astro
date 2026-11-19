# 0001 — Teknoloji yığını

**Durum:** Kabul · **Tarih:** 2026-11-20

## Bağlam

Mevcut Next.js uygulaması public site, admin ve API'yi tek süreçte birleştiriyor; iş mantığı
çatının önbellek ve sunucu eylemi kavramlarına dağılmış durumda. Ürün uzun yıllar yaşayacak.

## Karar

pnpm workspaces monorepo; public web **Astro + React adaları**, admin **React + Vite + TanStack
Router/Query**, API **Hono + Node.js**, **PostgreSQL + Drizzle**, **Zod**, depolama **Cloudflare R2**,
önbellek/rate limit **Redis**, test **Vitest**, dil **TypeScript (strict)**.

TypeScript 6.0 kullanılır (7.x yerel derleyici henüz typescript-eslint ve Astro araçlarınca
desteklenmiyor); destek geldiğinde yükseltme ayrı bir iş olarak yapılır.

## Sonuçlar

- Üç uygulama bağımsız ölçeklenir ve dağıtılır; public site varsayılan olarak sıfır JS gönderir.
- İş mantığı çatıdan bağımsız paketlerde yaşar; çatı değişimi iş kurallarını etkilemez.
- Ekip üç farklı çalışma modelini (SSR, SPA, API) bilmelidir.
