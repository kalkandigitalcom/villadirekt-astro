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
 * (https), gömülüler yalnız YouTube (nocookie) ve OpenStreetMap. Google Tag Manager çerez izniyle yüklenir (aşağıda).
 */
/**
 * Üretimde site bir ters vekil (Coolify/Traefik) arkasında çalışır. Ziyaretçi IP'si (hız sınırları) ve istek
 * adresi yalnız bu alan adları için `X-Forwarded-*` başlıklarından okunur; diğer Host değerleri yok sayılır.
 * Derleme anında `SITE_HOSTNAMES` (virgülle ayrılmış, ör. "yeni.villadirekt.com") ile verilir; boşsa yerel davranış.
 */
const siteHostnames = (process.env["SITE_HOSTNAMES"] ?? "")
  .split(",")
  .map((h) => h.trim())
  .filter(Boolean);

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
    ...(siteHostnames.length
      ? { allowedDomains: siteHostnames.map((hostname) => ({ protocol: "https", hostname })) }
      : {}),
    csp: {
      // strict-dynamic: sitenin kendi (hash'li) betiklerinin eklediği betikler çalışabilir. Google Tag Manager
      // ve panelde girilen araçlar yalnız ziyaretçi izin verince çerez bandı betiğiyle eklenir; onların eklediği
      // betikler de bu zincirle çalışır. Başka yoldan eklenen satır içi betik çalışmaz.
      scriptDirective: { strictDynamic: true },
      directives: [
        "default-src 'self'",
        "img-src 'self' https: data:",
        "font-src 'self'",
        // Ölçüm istekleri (yalnız izin verilince gider): Google Analytics / Tag Manager / Ads, Meta, Clarity, TikTok.
        "connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://*.g.doubleclick.net https://*.google.com https://www.googleadservices.com https://*.googlesyndication.com https://www.google.de https://www.google.com.tr https://www.google.co.uk https://*.facebook.com https://*.facebook.net https://*.clarity.ms https://c.bing.com https://*.tiktok.com https://*.tiktokw.us",
        "frame-src https://www.youtube-nocookie.com https://www.openstreetmap.org https://www.googletagmanager.com https://td.doubleclick.net https://*.facebook.com",
        "form-action 'self'",
        "upgrade-insecure-requests",
      ],
    },
  },
});
