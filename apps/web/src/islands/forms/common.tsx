import type { ReactNode } from "react";

/**
 * Public formların ortak parçaları (rezervasyon talebi, iletişim, teklif al): tekrar anahtarı, KVKK onay metni,
 * sunucuya gönderim ve sunucu hatasının alanlara eşlenmesi. Formlar yalnız `/api/public/v1` köprüsüne yazar.
 */
export const PUBLIC_API = "/api/public/v1";

/** Form başına bir mükerrer gönderim anahtarı (sunucu aynı anahtarla ikinci kayıt oluşturmaz). */
export function newKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // Eski tarayıcı: rastgele v4 biçimi (yalnız tekrar anahtarı; güvenlik sırrı değil)
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = ((b[6] ?? 0) & 0x0f) | 0x40;
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Telefon: 7–15 rakam (uluslararası biçimin son kararı sunucuda). */
export function phoneLooksValid(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
}

/** "{link} okudum." → metin + yeni sekmede açılan yasal sayfa bağlantısı. */
export function consent(template: string, link: { title: string; path: string }): ReactNode {
  const [before, after] = template.split("{link}");
  return (
    <>
      {before}
      <a href={link.path} target="_blank" rel="noopener">
        {link.title}
      </a>
      {after}
    </>
  );
}

export interface ApiIssue {
  path: string;
  message: string;
}

export type PostResult =
  | { kind: "ok" }
  | { kind: "invalid"; issues: ApiIssue[]; message: string | null }
  | { kind: "conflict"; message: string | null }
  | { kind: "rate_limited" }
  | { kind: "failed"; message: string | null };

/** Formu gönderir; ağ hatası ve 5xx "failed" (aynı anahtarla yeniden denenebilir). */
export async function postForm(path: string, body: unknown): Promise<PostResult> {
  let res: Response;
  try {
    res = await fetch(`${PUBLIC_API}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    return { kind: "failed", message: null };
  }
  if (res.ok) return { kind: "ok" };
  const err = (await res.json().catch(() => null)) as {
    error?: { message?: string; issues?: ApiIssue[] };
  } | null;
  const message = err?.error?.message ?? null;
  if (res.status === 400) return { kind: "invalid", issues: err?.error?.issues ?? [], message };
  if (res.status === 409) return { kind: "conflict", message };
  if (res.status === 429) return { kind: "rate_limited" };
  return { kind: "failed", message: res.status >= 500 ? null : message };
}
