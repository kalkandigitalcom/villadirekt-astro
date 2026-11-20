import type { APIRoute } from "astro";
import { ApiUnavailable, apiGet } from "../lib/api.ts";
import { env } from "../lib/env.ts";

/** XML sitemap (hreflang alternatifleriyle). Veri API'den: yalnız yayındaki ve indekslenebilir adresler. */
interface Entry {
  path: string;
  lastmod: string | null;
  alternates: { locale: string; path: string }[];
}
const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const GET: APIRoute = async () => {
  let data: { defaultLocale: string; entries: Entry[] } | null;
  try {
    data = await apiGet("/sitemap");
  } catch (error) {
    if (error instanceof ApiUnavailable) return new Response("unavailable", { status: 503 });
    throw error;
  }
  const entries = data?.entries ?? [];
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...entries.map((e) =>
      [
        "<url>",
        `<loc>${esc(env.siteOrigin + e.path)}</loc>`,
        e.lastmod ? `<lastmod>${esc(e.lastmod)}</lastmod>` : "",
        ...(e.alternates.length > 1
          ? e.alternates.map(
              (a) =>
                `<xhtml:link rel="alternate" hreflang="${esc(a.locale)}" href="${esc(env.siteOrigin + a.path)}"/>`,
            )
          : []),
        "</url>",
      ].join(""),
    ),
    "</urlset>",
  ].join("\n");
  return new Response(xml, {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      "cache-control": "public, max-age=0, s-maxage=900",
    },
  });
};
