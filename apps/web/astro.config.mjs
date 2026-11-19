// @ts-check
import { defineConfig } from "astro/config";
import node from "@astrojs/node";
import react from "@astrojs/react";

/**
 * Public site: sayfalar sunucuda (SSR) üretilir, etkileşim gereken parçalar
 * (rezervasyon takvimi, arama, favoriler) React "ada"ları olarak yalnız
 * gerektiği yerde istemciye yüklenir. Varsayılan sıfır JavaScript'tir.
 *
 * Veri: API'den sunucu tarafında, iç ağ üzerinden çekilir (bkz. docs/iletisim-modeli.md).
 */
export default defineConfig({
  output: "server",
  adapter: node({ mode: "standalone" }),
  integrations: [react()],
  server: { port: 4321, host: true },
  security: { checkOrigin: true },
});
