import { describe, expect, it } from "vitest";
import {
  isValidSlug,
  parseYoutubeVideoId,
  slugify,
  youtubeEmbedUrl,
} from "../../src/catalog/index.ts";

describe("YouTube bağlantısı → video kimliği", () => {
  it.each([
    ["dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10", "dQw4w9WgXcQ"],
    ["https://m.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://youtu.be/dQw4w9WgXcQ?si=abc", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/embed/dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://youtube.com/shorts/dQw4w9WgXcQ", "dQw4w9WgXcQ"],
  ])("%s → %s", (input, id) => {
    expect(parseYoutubeVideoId(input)).toBe(id);
  });

  it.each([
    "https://vimeo.com/123",
    "abc",
    "",
    "javascript:alert(1)",
    "https://evil.com/watch?v=dQw4w9WgXcQ",
    null,
  ])("tanınmayan girdi → null: %s", (input) => {
    expect(parseYoutubeVideoId(input)).toBeNull();
  });

  it("gömme adresi yalnız geçerli kimlikle ve çerezsiz alan adıyla üretilir", () => {
    expect(youtubeEmbedUrl("dQw4w9WgXcQ")).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    );
    expect(() => youtubeEmbedUrl('x"><script>')).toThrow();
  });
});

describe("slug", () => {
  it.each([
    ["Kaş'ta Deniz Manzaralı Villa", "kasta-deniz-manzarali-villa"],
    ["  ÇIRAĞAN   Konağı!! ", "ciragan-konagi"],
    ["Villa Ölüdeniz – Şükran", "villa-oludeniz-sukran"],
    ["Café Müller Straße", "cafe-muller-strasse"],
    ["İstanbul", "istanbul"],
  ])("%s → %s", (input, expected) => {
    expect(slugify(input)).toBe(expected);
    expect(isValidSlug(expected)).toBe(true);
  });

  it("yalnız simgeden oluşan başlık → null", () => {
    expect(slugify("!!! ---")).toBeNull();
  });

  it("160 karakteri aşmaz ve tireyle bitmez", () => {
    const slug = slugify(`${"a".repeat(159)} bbb`);
    expect(slug!.length).toBeLessThanOrEqual(160);
    expect(slug!.endsWith("-")).toBe(false);
  });

  it("biçim doğrulaması", () => {
    expect(isValidSlug("kas-villa")).toBe(true);
    for (const bad of ["Kas", "kas--villa", "-kas", "kas-", "kaş", "kas villa", "a".repeat(161)]) {
      expect(isValidSlug(bad)).toBe(false);
    }
  });
});
