import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { tanstackRouter } from "@tanstack/router-plugin/vite";

/**
 * Admin paneli statik bir SPA olarak derlenir. Üretimde API ile AYNI origin
 * altında sunulur (reverse proxy: /api → api servisi). Böylece CORS gerekmez
 * ve oturum çerezi `__Host-` önekli, SameSite=Strict kalabilir.
 * Geliştirmede aynı davranışı Vite proxy'si taklit eder.
 */
const apiProxy = {
  "/api": {
    target: process.env["API_PROXY_TARGET"] ?? "http://localhost:4000",
    rewrite: (path: string) => path.replace(/^\/api/, ""),
  },
};

/**
 * Fotoğraf okuyucunun Türkçe dil dosyası kendi sitemizden, sabit adla sunulur (okuyucu adı kendisi kurar).
 * Dosya paketten gelir; depoya kopyalanmaz.
 */
function ocrLanguage(): Plugin {
  const path = "assets/ocr-1/tur.traineddata.gz";
  const load = () =>
    readFileSync(
      fileURLToPath(
        new URL(
          "./node_modules/@tesseract.js-data/tur/4.0.0_best_int/tur.traineddata.gz",
          import.meta.url,
        ),
      ),
    );
  return {
    name: "ocr-language",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: path, source: load() });
    },
    configureServer(server) {
      server.middlewares.use(`/${path}`, (_req, res) => {
        res.setHeader("content-type", "application/octet-stream");
        res.end(load());
      });
    },
  };
}

export default defineConfig({
  plugins: [ocrLanguage(), tanstackRouter({ target: "react", autoCodeSplitting: true }), react()],
  server: {
    port: 5173,
    proxy: apiProxy,
  },
  // `vite preview` (E2E) aynı proxy'yi kullanır: üretimdeki tek-origin düzeni.
  preview: { port: 4173, proxy: apiProxy },
  build: { sourcemap: true },
});
