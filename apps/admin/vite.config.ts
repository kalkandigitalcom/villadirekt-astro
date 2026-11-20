import { defineConfig } from "vite";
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

export default defineConfig({
  plugins: [tanstackRouter({ target: "react", autoCodeSplitting: true }), react()],
  server: {
    port: 5173,
    proxy: apiProxy,
  },
  // `vite preview` (E2E) aynı proxy'yi kullanır: üretimdeki tek-origin düzeni.
  preview: { port: 4173, proxy: apiProxy },
  build: { sourcemap: true },
});
