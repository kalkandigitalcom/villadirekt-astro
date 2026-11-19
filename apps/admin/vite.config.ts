import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { tanstackRouter } from "@tanstack/router-plugin/vite";

/**
 * Admin paneli statik bir SPA olarak derlenir. Üretimde API ile AYNI origin
 * altında sunulur (reverse proxy: /api → api servisi). Böylece CORS gerekmez
 * ve oturum çerezi `__Host-` önekli, SameSite=Strict kalabilir.
 * Geliştirmede aynı davranışı Vite proxy'si taklit eder.
 */
export default defineConfig({
  plugins: [tanstackRouter({ target: "react", autoCodeSplitting: true }), react()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:4000",
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
  build: { sourcemap: true },
});
