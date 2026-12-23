import type { APIRoute } from "astro";
import { env } from "../../lib/env.ts";

/**
 * Yerel geliştirme görsel köprüsü: /media/* → API /local-storage/public/* (yalnız STORAGE_DRIVER=local'de
 * vardır; üretimde görseller R2/CDN adresinden gelir ve API bu ucu hiç bağlamaz → 404). Görseller sitenin
 * kendi origin'inden sunulur, böylece CSP (img-src 'self') gevşetilmez. Yalnız açık kova okunur; kapalı
 * kova (yüklemeler, orijinaller) bu yoldan hiçbir koşulda erişilemez.
 */
const KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;

const notFound = () =>
  new Response("Bulunamadı", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });

export const GET: APIRoute = async ({ params }) => {
  const path = params["path"] ?? "";
  if (!KEY_RE.test(path) || path.split("/").some((s) => s === "." || s === "..")) return notFound();
  let res: Response;
  try {
    res = await fetch(`${env.apiUrl}/local-storage/public/${path}`, {
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return new Response("Hizmet geçici olarak kullanılamıyor", { status: 503 });
  }
  if (!res.ok || !res.body) return notFound();
  return new Response(res.body, {
    status: 200,
    headers: {
      "content-type": res.headers.get("content-type") ?? "application/octet-stream",
      "cache-control": res.headers.get("cache-control") ?? "public, max-age=3600",
      "x-content-type-options": "nosniff",
    },
  });
};
