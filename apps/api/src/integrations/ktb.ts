import type { LicenseCheckResult } from "@villa/domain";
import { HttpError, type HttpClient } from "./http.ts";

/**
 * KTB "turizm amaçlı kiralanan konut" sorgu sayfası: istemci + ayrıştırıcı (eski sistemde gerçek yanıtlarla
 * doğrulanmış kurallar korunur).
 *
 * Ayrıştırma:
 *   VALID        → sorgu yankısı doğru + gömülü `var jsondata = [...]` ≥1 kayıt + birebir belge no eşleşmesi
 *                  + tüm kayıtlar sorguyu içeriyor (filtre uygulanmış)
 *   NOT_FOUND    → sorgu yankısı doğru + jsondata tam olarak []
 *   CHECK_FAILED → diğer her durum (sayfa yapısı değişti, başka sorgunun yanıtı, tanınmayan alan, filtresiz liste…)
 * KTB sayfası iptali göstermez; iptal edilen belge listeden düşer ve NOT_FOUND olur (inceleme gerekli).
 * Yalnız belge numarası okunur; kayıttaki kişisel veriler (sahip adı, adres) okunmaz ve saklanmaz.
 */
export const KTB_HOST = "www.ktb.gov.tr";
export const KTB_PATH = "/genel/bakanlikbelgelikonutlar.aspx";

export function ktbUrl(documentNumber: string): string {
  const url = new URL(`https://${KTB_HOST}${KTB_PATH}`);
  url.searchParams.set("belgeno", documentNumber);
  return url.toString();
}

export interface KtbParse {
  status: LicenseCheckResult;
  reason: string | null;
  /** Sayfa yapısı beklenenden farklı (art arda gelirse tarama durdurulur). */
  structural: boolean;
}

const KNOWN_KEYS = new Set([
  "il",
  "ilce",
  "belgeSahip",
  "belgeNo",
  "belgeKonutTip",
  "adres",
  "konutAdet",
  "odaSayi",
  "yatakSayi",
]);
const START = "var jsondata = ";
const END = ";filtrele();";
const failed = (reason: string, structural = true): KtbParse => ({
  status: "CHECK_FAILED",
  reason,
  structural,
});

export function parseKtbPage(html: string, documentNumber: string): KtbParse {
  if (!html) return failed("html_changed");
  if (/captcha|g-recaptcha|cf-challenge/i.test(html)) return failed("captcha");
  if (!html.includes(`action="${KTB_PATH}?belgeno=${documentNumber}"`))
    return failed("query_mismatch");
  const start = html.indexOf(START);
  if (start < 0 || html.indexOf(START, start + 1) >= 0) return failed("html_changed");
  const end = html.indexOf(END, start + START.length);
  if (end < 0) return failed("html_changed");
  let entries: unknown;
  try {
    entries = JSON.parse(html.slice(start + START.length, end));
  } catch {
    return failed("html_changed");
  }
  if (!Array.isArray(entries)) return failed("html_changed");
  if (entries.length === 0) return { status: "NOT_FOUND", reason: null, structural: false };
  const numbers: string[] = [];
  for (const e of entries) {
    if (!e || typeof e !== "object" || Array.isArray(e)) return failed("html_changed");
    const rec = e as Record<string, unknown>;
    if (Object.keys(rec).some((k) => !KNOWN_KEYS.has(k))) return failed("unknown_fields");
    if (typeof rec["belgeNo"] !== "string") return failed("html_changed");
    numbers.push(rec["belgeNo"].trim());
  }
  if (!numbers.every((n) => n.includes(documentNumber))) return failed("unexpected_entries");
  if (numbers.includes(documentNumber)) return { status: "VALID", reason: null, structural: false };
  return failed("ambiguous_result", false);
}

export type KtbFetch =
  | { ok: true; body: string; httpStatus: number }
  | { ok: false; reason: string; httpStatus: number | null; stopRun: boolean; structural: boolean };

/** Sayfayı getirir; asla VALID/NOT_FOUND üretmez. 403/429 → taramayı durdur. */
export async function fetchKtbPage(http: HttpClient, documentNumber: string): Promise<KtbFetch> {
  let res;
  try {
    res = await http(ktbUrl(documentNumber), {
      headers: { accept: "text/html,application/xhtml+xml" },
      timeoutMs: 15_000,
      maxBytes: 2 * 1024 * 1024,
      maxRedirects: 0,
    });
  } catch (err) {
    const code = err instanceof HttpError ? err.code : "network";
    return {
      ok: false,
      reason:
        code === "too_large"
          ? "response_too_large"
          : code === "timeout"
            ? "timeout"
            : "network_error",
      httpStatus: err instanceof HttpError ? err.status : null,
      stopRun: false,
      structural: code === "too_large",
    };
  }
  const s = res.status;
  if (s === 403 || s === 429)
    return { ok: false, reason: `http_${s}`, httpStatus: s, stopRun: true, structural: false };
  if (s >= 500)
    return { ok: false, reason: "http_5xx", httpStatus: s, stopRun: false, structural: false };
  if (s >= 300 && s < 400)
    return { ok: false, reason: "redirect", httpStatus: s, stopRun: false, structural: true };
  if (s !== 200)
    return { ok: false, reason: `http_${s}`, httpStatus: s, stopRun: false, structural: true };
  if (!(res.headers.get("content-type") ?? "").toLowerCase().includes("text/html"))
    return {
      ok: false,
      reason: "unexpected_content_type",
      httpStatus: s,
      stopRun: false,
      structural: true,
    };
  return { ok: true, body: res.text(), httpStatus: s };
}
