import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { BlockList, isIP } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";

/**
 * DIŞ İSTEK İSTEMCİSİ (SSRF korumalı). Sunucunun dış dünyaya yaptığı TÜM istekler (iCal, TCMB, KTB,
 * mail sağlayıcısı) bu modülden geçer.
 *
 * - Yalnız `https:`; kullanıcı/şifre içeren URL yok; standart dışı port yok (443).
 * - Ad çözümlemesi bağlantı anında yapılır ve DÖNEN HER ADRES denetlenir: özel, loopback, link-local,
 *   CGNAT, çoklu yayın, ayrılmış ve IPv6 eşdeğerleri reddedilir. Doğrulanan adrese bağlanılır (DNS
 *   rebinding ile denetimden sonra iç adrese geçilemez).
 * - Yönlendirme elle izlenir; her adımda aynı denetim. En fazla `maxRedirects`.
 * - Zaman aşımı ve yanıt boyutu sınırı (akış okunurken; `content-length`'e güvenilmez).
 * - Hata mesajları URL sorgusu, başlık veya gövde içermez (sırlar loglara düşmez).
 */
export class HttpError extends Error {
  constructor(
    readonly code:
      | "invalid_url"
      | "blocked_address"
      | "timeout"
      | "network"
      | "too_large"
      | "too_many_redirects"
      | "redirect_not_allowed",
    readonly status: number | null = null,
  ) {
    super(`http_${code}`);
    this.name = "HttpError";
  }
}

export interface HttpRequest {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxBytes?: number;
  /** 0 = yönlendirme izlenmez (3xx yanıtı olduğu gibi döner). */
  maxRedirects?: number;
}

export interface HttpResponse {
  status: number;
  headers: Headers;
  /** Son URL (yönlendirmelerden sonra). */
  url: string;
  text(): string;
  bytes(): Buffer;
}

/** Testlerde sahte uygulama verilir; üretimde `createSafeHttp()`. */
export type HttpClient = (url: string, request?: HttpRequest) => Promise<HttpResponse>;

const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  blocked.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["100::", 64],
  ["2001::", 23],
  ["2001:db8::", 32],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const)
  blocked.addSubnet(net, prefix, "ipv6");

/** Herkese açık (internet) adres mi? IPv4-eşlemeli IPv6 adresleri IPv4 olarak denetlenir. */
export function isPublicAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped?.[1]) return isPublicAddress(mapped[1]);
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(address);
  if (hex?.[1] && hex[2]) {
    const hi = parseInt(hex[1], 16);
    const lo = parseInt(hex[2], 16);
    return isPublicAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, "ipv4");
  if (family === 6) return !blocked.check(address, "ipv6");
  return false;
}

export function assertSafeUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError("invalid_url");
  }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443"))
    throw new HttpError("invalid_url");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !isPublicAddress(host)) throw new HttpError("blocked_address");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  )
    throw new HttpError("blocked_address");
  return url;
}

type LookupFn = typeof dnsLookup;

/** Bağlantı anında çözümleme + denetim (undici `connect.lookup`). */
export function safeLookup(resolve: LookupFn = dnsLookup): LookupFn {
  const fn = (
    hostname: string,
    options: unknown,
    callback: (
      err: NodeJS.ErrnoException | null,
      address: string | LookupAddress[],
      family?: number,
    ) => void,
  ) => {
    resolve(hostname, { all: true }, (err, addresses) => {
      if (err) return callback(err, "", 0);
      const list = addresses as LookupAddress[];
      if (list.length === 0 || list.some((a) => !isPublicAddress(a.address))) {
        const e = new Error("blocked_address") as NodeJS.ErrnoException;
        e.code = "EBLOCKED";
        return callback(e, "", 0);
      }
      const all = (options as { all?: boolean } | undefined)?.all;
      if (all) return callback(null, list);
      const first = list[0] as LookupAddress;
      return callback(null, first.address, first.family);
    });
  };
  return fn as unknown as LookupFn;
}

export function createSafeHttp(options: { userAgent: string; lookup?: LookupFn }): HttpClient {
  const agent = new Agent({
    connect: { lookup: safeLookup(options.lookup) },
    connections: 16,
    headersTimeout: 30_000,
    bodyTimeout: 30_000,
  });
  return async (rawUrl, request = {}) => {
    const maxRedirects = request.maxRedirects ?? 0;
    const maxBytes = request.maxBytes ?? 2 * 1024 * 1024;
    const signal = AbortSignal.timeout(request.timeoutMs ?? 15_000);
    let url = assertSafeUrl(rawUrl);
    for (let hop = 0; ; hop++) {
      let res: Awaited<ReturnType<typeof undiciFetch>>;
      try {
        res = await undiciFetch(url, {
          method: request.method ?? "GET",
          headers: { "user-agent": options.userAgent, ...request.headers },
          ...(request.body !== undefined ? { body: request.body } : {}),
          redirect: "manual",
          dispatcher: agent,
          signal,
        });
      } catch (err) {
        throw classify(err, signal);
      }
      if (
        res.status >= 300 &&
        res.status < 400 &&
        res.headers.get("location") &&
        maxRedirects > 0
      ) {
        await res.body?.cancel().catch(() => undefined);
        if (hop >= maxRedirects) throw new HttpError("too_many_redirects", res.status);
        url = assertSafeUrl(new URL(res.headers.get("location") ?? "", url).toString());
        continue;
      }
      const body = await readLimited(res, maxBytes, signal);
      return {
        status: res.status,
        headers: res.headers as unknown as Headers,
        url: url.toString(),
        text: () => body.toString("utf8"),
        bytes: () => body,
      };
    }
  };
}

function classify(err: unknown, signal: AbortSignal): HttpError {
  if (err instanceof HttpError) return err;
  if (signal.aborted) return new HttpError("timeout");
  const cause = (err as { cause?: { code?: string; message?: string } }).cause;
  if (cause?.code === "EBLOCKED" || cause?.message === "blocked_address")
    return new HttpError("blocked_address");
  return new HttpError("network");
}

async function readLimited(
  res: Awaited<ReturnType<typeof undiciFetch>>,
  maxBytes: number,
  signal: AbortSignal,
): Promise<Buffer> {
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > maxBytes) {
    await res.body?.cancel().catch(() => undefined);
    throw new HttpError("too_large", res.status);
  }
  if (!res.body) return Buffer.alloc(0);
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of res.body) {
      size += chunk.byteLength;
      if (size > maxBytes) {
        await res.body.cancel().catch(() => undefined);
        throw new HttpError("too_large", res.status);
      }
      chunks.push(Buffer.from(chunk));
    }
  } catch (err) {
    throw classify(err, signal);
  }
  return Buffer.concat(chunks);
}
