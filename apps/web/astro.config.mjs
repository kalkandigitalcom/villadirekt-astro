// @ts-check
import { defineConfig } from "astro/config";
import node from "@astrojs/node";
import react from "@astrojs/react";

/**
 * Public site: sayfalar sunucuda (SSR) üretilir; varsayılan sıfır JavaScript. Yalnız gereken sayfada
 * küçük betik (rezervasyon kontrol) yüklenir.
 *
 * Veri: API'den sunucu tarafında, iç ağ üzerinden çekilir (bkz. docs/iletisim-modeli.md, ADR 0016).
 * CSP: Astro satır içi betik/stil hash'lerini üretir; `unsafe-inline` yok. Görseller medya alan adından
 * (https), gömülüler yalnız YouTube (nocookie) ve OpenStreetMap.
 */
export default defineConfig({
  output: "server",
  adapter: node({ mode: "standalone" }),
  // Etkileşimli parçalar (arama, takvim, rezervasyon formu) React adası olarak yalnız gereken sayfada yüklenir.
  integrations: [react()],
  server: { port: 4321, host: true },
  trailingSlash: "ignore",
  build: { inlineStylesheets: "never" },
  security: {
    checkOrigin: true,
    csp: {
      directives: [
        "default-src 'self'",
        "img-src 'self' https: data:",
        "font-src 'self'",
        "connect-src 'self'",
        "frame-src https://www.youtube-nocookie.com https://www.openstreetmap.org",
        "form-action 'self'",
        "upgrade-insecure-requests",
      ],
    },
  },
});
