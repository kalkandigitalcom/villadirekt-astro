import { defineMiddleware } from "astro:middleware";
import { env } from "./lib/env.ts";
import { legacyRedirect } from "./lib/legacy.ts";

/** Eski site adresi → yeni adres (kalıcı). 1 saat önbellek: hatalı bir kural tarayıcıda sonsuza dek kalmasın. */
function legacyResponse(request: Request, url: URL): Response | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const location = legacyRedirect(url);
  return location
    ? new Response(null, {
        status: 301,
        headers: { Location: location, "Cache-Control": "public, max-age=3600" },
      })
    : null;
}

/**
 * Güvenlik başlıkları (her yanıt). Betik/stil CSP'si Astro tarafından hash'lerle üretilir (astro.config
 * security.csp); burada meta etiketiyle verilemeyen yönergeler (frame-ancestors) ve diğer başlıklar.
 */
export const onRequest = defineMiddleware(async (ctx, next) => {
  const res = legacyResponse(ctx.request, ctx.url) ?? (await next());
  const h = res.headers;
  h.set("X-Content-Type-Options", "nosniff");
  h.set("Referrer-Policy", "strict-origin-when-cross-origin");
  h.set("X-Frame-Options", "DENY");
  // Astro betik/stil hash'leriyle CSP başlığını kendisi koyar; ezmeden eksik yönergeler eklenir.
  const csp = h.get("Content-Security-Policy");
  const extra = ["frame-ancestors 'none'", "base-uri 'self'", "object-src 'none'"].filter(
    (d) => !csp?.includes(d.split(" ")[0] ?? d),
  );
  h.set("Content-Security-Policy", [csp, ...extra].filter(Boolean).join("; "));
  h.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  h.set("Cross-Origin-Opener-Policy", "same-origin");
  if (env.siteOrigin.startsWith("https://"))
    h.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  return res;
});
