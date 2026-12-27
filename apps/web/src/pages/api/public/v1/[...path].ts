import type { APIRoute } from "astro";
import { env } from "../../../../lib/env.ts";

/**
 * Tarayıcı adaları için aynı-origin köprü: /api/public/v1/* → API (iç ağ). Üretimde reverse proxy aynı işi
 * yapabilir; bu köprü geliştirmede ve tek süreçli kurulumda kullanılır. Yalnız izinli uçlar geçer; gövde
 * sınırlı; çerez ve diğer başlıklar iletilmez; ziyaretçi IP'si hız sınırı için X-Real-IP olarak iletilir
 * (API'de TRUST_PROXY=true ve API yalnız iç ağdan erişilebilir olmalı).
 */
const ALLOWED: { method: string; re: RegExp }[] = [
  { method: "POST", re: /^reservation-check$/ },
  { method: "POST", re: /^reservation-lookup$/ },
  { method: "POST", re: /^quote$/ },
  { method: "POST", re: /^reservations$/ },
  { method: "POST", re: /^offer-requests$/ },
  { method: "POST", re: /^contact-messages$/ },
  { method: "POST", re: /^favorite-lists$/ },
  { method: "POST", re: /^villas\/[0-9a-f-]{36}\/reviews$/ },
  { method: "GET", re: /^villas\/[0-9a-f-]{36}\/availability$/ },
  { method: "GET", re: /^search\/[a-z]{2}\/villas$/ },
];
const MAX_BODY = 16 * 1024;

const forward: APIRoute = async ({ params, request, clientAddress, url }) => {
  const path = params["path"] ?? "";
  if (!ALLOWED.some((a) => a.method === request.method && a.re.test(path)))
    return new Response(JSON.stringify({ error: { code: "NOT_FOUND", message: "Bulunamadı." } }), {
      status: 404,
      headers: { "content-type": "application/json" },
    });
  const body = request.method === "POST" ? await request.text() : undefined;
  if (body !== undefined && body.length > MAX_BODY)
    return new Response(
      JSON.stringify({ error: { code: "VALIDATION_FAILED", message: "İstek gövdesi çok büyük." } }),
      { status: 413, headers: { "content-type": "application/json" } },
    );
  let res: Response;
  try {
    res = await fetch(`${env.apiUrl}/public/v1/${path}${url.search}`, {
      method: request.method,
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "x-real-ip": clientAddress,
      },
      ...(body !== undefined ? { body } : {}),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return new Response(
      JSON.stringify({
        error: { code: "UNAVAILABLE", message: "Hizmet geçici olarak kullanılamıyor." },
      }),
      { status: 503, headers: { "content-type": "application/json" } },
    );
  }
  return new Response(await res.text(), {
    status: res.status,
    headers: {
      "content-type": res.headers.get("content-type") ?? "application/json",
      "cache-control": "no-store",
    },
  });
};

export const GET = forward;
export const POST = forward;
