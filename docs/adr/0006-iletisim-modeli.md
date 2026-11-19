# 0006 — API tek yazma noktası, aynı origin, çerez oturumu

**Durum:** Kabul · **Tarih:** 2026-11-20

## Karar

- Veritabanına yalnız API erişir. Web ve admin, API'nin HTTP istemcileridir.
- Sözleşme `@villa/contracts` Zod şemalarıdır. Hono RPC kullanılmaz (istemciyi API iç tiplerine bağlar).
- Admin ve web, API'ye kendi origin'leri altındaki `/api` yolundan (reverse proxy) erişir: CORS yok.
- Admin oturumu `__Host-`, `HttpOnly`, `Secure`, `SameSite=Strict` çerezlerde; token JS'e verilmez.
- Astro SSR, API'yi iç ağdan çağırır.
  Ayrıntı: [iletisim-modeli.md](../iletisim-modeli.md).

## Sonuçlar

- Tek güvenlik sınırı (API), tek doğrulama noktası.
- Public sayfa render'ı bir ağ atlaması ekler; Redis önbellek ve CDN ile dengelenir.
