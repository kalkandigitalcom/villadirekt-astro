import {
  assertSafeUrl,
  HttpError,
  type HttpClient,
  type HttpRequest,
} from "../../src/integrations/http.ts";

type Reply = { status?: number; body?: string | Buffer; headers?: Record<string, string> };

/** Testler için: tanımlı URL'lere sabit yanıt veren istemci; çağrıları kaydeder. */
export function fakeHttp(
  routes: Record<string, (req: HttpRequest, url: URL) => Reply | Promise<Reply>>,
): HttpClient & { calls: { url: string; request: HttpRequest }[] } {
  const calls: { url: string; request: HttpRequest }[] = [];
  const client = async (rawUrl: string, request: HttpRequest = {}) => {
    const url = assertSafeUrl(rawUrl);
    calls.push({ url: url.toString(), request });
    const key = Object.keys(routes)
      .filter((k) => url.toString().startsWith(k))
      .sort((a, b) => b.length - a.length)[0];
    if (!key) throw new HttpError("network");
    const route = routes[key];
    if (!route) throw new HttpError("network");
    const r = await route(request, url);
    const body = Buffer.from(r.body ?? "");
    if (body.length > (request.maxBytes ?? 2 * 1024 * 1024))
      throw new HttpError("too_large", r.status ?? 200);
    return {
      status: r.status ?? 200,
      headers: new Headers(r.headers ?? {}),
      url: url.toString(),
      text: () => body.toString("utf8"),
      bytes: () => body,
    };
  };
  return Object.assign(client, { calls });
}
