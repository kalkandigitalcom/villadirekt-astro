/**
 * Site sunucusunun ortam ayarları (yalnız sunucu; tarayıcıya gitmez). Sır yoktur.
 * - API_INTERNAL_URL: API'nin iç ağ adresi (SSR veri çekimi), ör. http://api:4000
 * - SITE_ORIGIN: sitenin kanonik adresi (canonical, hreflang, sitemap, paylaşım), ör. https://alanadi.com
 */
function url(name: string, fallback: string): string {
  const raw = process.env[name] ?? fallback;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`${name} geçerli bir URL değil`);
  }
  if (!/^https?:$/.test(parsed.protocol)) throw new Error(`${name} http(s) olmalı`);
  return parsed.origin;
}

export const env = {
  apiUrl: url("API_INTERNAL_URL", "http://localhost:4000"),
  siteOrigin: url("SITE_ORIGIN", "http://localhost:4321"),
};
