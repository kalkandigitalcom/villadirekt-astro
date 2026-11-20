import type { APIRoute } from "astro";
import { env } from "../lib/env.ts";

/** Token'lı ve kişisel sayfalar taranmaz (zaten noindex); sitemap bildirilir. */
export const GET: APIRoute = () => {
  const body = [
    "User-agent: *",
    "Allow: /",
    "Disallow: /api/",
    "Disallow: /*/ozel-villa/",
    "Disallow: /*/private-villa/",
    "Disallow: /*/villa-listesi/",
    "Disallow: /*/villa-list/",
    "Disallow: /*/rezervasyon-kontrol",
    "Disallow: /*/reservation-check",
    `Sitemap: ${env.siteOrigin}/sitemap.xml`,
    "",
  ].join("\n");
  return new Response(body, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
};
