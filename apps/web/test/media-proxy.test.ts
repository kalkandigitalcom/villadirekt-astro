// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "../src/pages/media/[...path].ts";

/** Yerel geliştirme görsel köprüsü (/media/* → API açık kova). */
afterEach(() => vi.unstubAllGlobals());

const call = (path: string) =>
  GET({ params: { path } } as unknown as Parameters<typeof GET>[0]) as Promise<Response>;

describe("/media köprüsü", () => {
  it("açık kova nesnesini içerik tipiyle geçirir", async () => {
    const fetchMock = vi.fn(
      async () => new Response("WEBP", { status: 200, headers: { "content-type": "image/webp" } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const res = await call("villas/a/b/c-400.webp");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toMatch(
      /\/local-storage\/public\/villas\/a\/b\/c-400\.webp$/,
    );
  });

  it("yol oyunları API'ye hiç gitmez; API 404'ü aynen 404", async () => {
    const fetchMock = vi.fn(async () => new Response("x", { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);
    for (const p of ["../private/originals/x", "a/../../b", "a//b", ".env", "a\\b"])
      expect((await call(p)).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await call("yok.webp")).status).toBe(404);
  });

  it("API'ye ulaşılamazsa 503", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new TypeError("down"))),
    );
    expect((await call("a.webp")).status).toBe(503);
  });
});
