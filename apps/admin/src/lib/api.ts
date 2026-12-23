import { describeIssue, issuesText } from "./issues.ts";

/**
 * API İSTEMCİSİ. Admin, API ile aynı origin altında çalışır (`/api` → API). Oturum yalnız HttpOnly çerezde;
 * JavaScript token görmez. Tüm yetki kontrolleri API'dedir — arayüzdeki gizleme yalnız kolaylıktır.
 */
export const API_BASE = `${(import.meta.env["VITE_API_BASE"] as string | undefined) ?? "/api"}/admin/v1`;

export interface ApiIssue {
  path: string;
  message: string;
  /** Alanın formdaki adı ve dili: "SEO başlığı (DE)" (istemcide eklenir). */
  label?: string;
  /** Dizin yerine dil kodlu yol: "translations.de.seoTitle". */
  localePath?: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly issues: ApiIssue[] = [],
  ) {
    super(message);
    this.name = "ApiError";
  }
  get isConflict() {
    return this.status === 409;
  }
  get isForbidden() {
    return this.status === 403;
  }
  get isNotFound() {
    return this.status === 404;
  }
  /** Alan bazlı hata eşlemesi: "translations.0.title" ve dil koduyla "translations.de.title" → mesaj. */
  fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const i of this.issues) {
      out[i.path] ??= i.message;
      if (i.localePath) out[i.localePath] ??= i.message;
    }
    return out;
  }
}

let unauthorizedHandler: (() => void) | null = null;
/** Oturum düştüğünde (401) uygulamanın tepkisi (giriş sayfasına yönlendirme). */
export function onUnauthorized(handler: () => void) {
  unauthorizedHandler = handler;
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export async function api<T>(
  method: Method,
  path: string,
  body?: unknown,
  init: { signal?: AbortSignal } = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      credentials: "same-origin",
      headers: {
        accept: "application/json",
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      ...(init.signal ? { signal: init.signal } : {}),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError(0, "NETWORK", "Sunucuya ulaşılamadı. Bağlantınızı kontrol edin.");
  }
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const e = (data as { error?: { code?: string; message?: string; issues?: ApiIssue[] } } | null)
      ?.error;
    const err = new ApiError(
      res.status,
      e?.code ?? `HTTP_${res.status}`,
      e?.message ?? (res.status >= 500 ? "Beklenmeyen bir hata oluştu." : "İstek başarısız."),
      (e?.issues ?? []).map((i) => ({ ...i, ...describeIssue(i, body) })),
    );
    if (res.status === 401 && !path.startsWith("/auth/")) unauthorizedHandler?.();
    throw err;
  }
  return data as T;
}

export const get = <T>(path: string, init?: { signal?: AbortSignal }) =>
  api<T>("GET", path, undefined, init);
export const post = <T>(path: string, body?: unknown) => api<T>("POST", path, body ?? {});
export const put = <T>(path: string, body: unknown) => api<T>("PUT", path, body);
export const patch = <T>(path: string, body: unknown) => api<T>("PATCH", path, body);
export const del = <T>(path: string) => api<T>("DELETE", path);

/** Sorgu dizesi (boş değerler atlanır). */
export function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params))
    if (v !== undefined && v !== null && v !== "") u.set(k, String(v));
  const s = u.toString();
  return s ? `?${s}` : "";
}

/** Dosya indirme (CSV vb.): çerezle aynı origin'den alınır. */
export async function download(path: string, filename: string) {
  const res = await fetch(`${API_BASE}${path}`, { credentials: "same-origin" });
  if (!res.ok) throw new ApiError(res.status, `HTTP_${res.status}`, "Dosya indirilemedi.");
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Kullanıcıya gösterilecek hata; alan hataları varsa hangi alanda ne olduğu satır satır eklenir. */
export const errorMessage = (err: unknown) =>
  err instanceof ApiError
    ? err.issues.length
      ? issuesText(err.message, err.issues)
      : err.message
    : err instanceof Error
      ? err.message
      : "Beklenmeyen hata.";
