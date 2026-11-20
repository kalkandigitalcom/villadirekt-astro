import { HttpError, type HttpClient } from "../http.ts";
import type {
  KiraligimAccountChanges,
  KiraligimConnection,
  KiraligimProperty,
  KiraligimSnapshot,
  KiraligimWebhook,
} from "./types.ts";

/**
 * Kiraligim API istemcisi. Anahtar yalnız başlıkta; hata nesnesinde URL/gövde/anahtar yok.
 * 429 → Retry-After (≤ 60 sn) kadar bekleyip en fazla 2 kez yeniden dener. Yönlendirme izlenmez.
 */
export class KiraligimApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`kiraligim_${code}`);
    this.name = "KiraligimApiError";
  }
}

export function createKiraligimClient(opts: {
  base: string;
  apiKey: string;
  http: HttpClient;
  sleep?: (ms: number) => Promise<void>;
}) {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  async function request<T>(
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    body?: unknown,
  ) {
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await opts.http(opts.base + path, {
          method,
          headers: {
            authorization: `Bearer ${opts.apiKey}`,
            accept: "application/json",
            ...(body !== undefined ? { "content-type": "application/json" } : {}),
          },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
          timeoutMs: 15_000,
          maxBytes: 4 * 1024 * 1024,
        });
      } catch (err) {
        throw new KiraligimApiError(0, err instanceof HttpError ? err.code : "network");
      }
      if (res.status === 429 && attempt < 2) {
        await sleep(Math.min(Number(res.headers.get("retry-after")) || 5, 60) * 1000);
        continue;
      }
      let json: unknown;
      try {
        json = JSON.parse(res.text());
      } catch {
        json = null;
      }
      if (res.status >= 200 && res.status < 300) {
        if (json === null || typeof json !== "object")
          throw new KiraligimApiError(res.status, "bad_response");
        return { status: res.status, data: json as T };
      }
      const code = (json as { error?: { code?: unknown } } | null)?.error?.code;
      throw new KiraligimApiError(
        res.status,
        typeof code === "string" && /^[a-z_]{1,64}$/.test(code) ? code : `http_${res.status}`,
      );
    }
  }
  const enc = encodeURIComponent;
  return {
    properties: async (): Promise<KiraligimProperty[]> => {
      const out: KiraligimProperty[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < 50; i++) {
        const r: { data: { data: KiraligimProperty[]; next_cursor: string | null } } =
          await request(
            "GET",
            `/api/v1/properties?limit=500${cursor ? `&cursor=${enc(cursor)}` : ""}`,
          );
        out.push(
          ...r.data.data.map((p) => ({ id: String(p.id), name: String(p.name).slice(0, 200) })),
        );
        if (!r.data.next_cursor) break;
        cursor = r.data.next_cursor;
      }
      return out;
    },
    connect: (propertyId: string, externalPropertyId: string) =>
      request<KiraligimConnection>("POST", "/api/v1/calendar-connections", {
        property_id: propertyId,
        external_property_id: externalPropertyId,
      }).then((r) => r.data),
    connection: (id: string) =>
      request<KiraligimConnection>("GET", `/api/v1/calendar-connections/${enc(id)}`).then(
        (r) => r.data,
      ),
    disconnect: (id: string) =>
      request<KiraligimConnection>("DELETE", `/api/v1/calendar-connections/${enc(id)}`).then(
        (r) => r.data,
      ),
    snapshot: (id: string) =>
      request<KiraligimSnapshot>("GET", `/api/v1/calendar-connections/${enc(id)}/snapshot`).then(
        (r) => r.data,
      ),
    accountChanges: (cursor: string | null, limit = 200) =>
      request<KiraligimAccountChanges>(
        "GET",
        `/api/v1/calendar-changes?limit=${limit}${cursor ? `&cursor=${enc(cursor)}` : ""}`,
      ).then((r) => r.data),
    putWebhook: (url: string) =>
      request<KiraligimWebhook>("PUT", "/api/v1/webhook", { url }).then((r) => r.data),
    deleteWebhook: () =>
      request<{ deleted: true }>("DELETE", "/api/v1/webhook").then((r) => r.data),
    rotateWebhookSecret: () =>
      request<{ secret: string }>("POST", "/api/v1/webhook/rotate-secret").then((r) => r.data),
  };
}

export type KiraligimClient = ReturnType<typeof createKiraligimClient>;
