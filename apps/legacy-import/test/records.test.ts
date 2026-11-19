import { describe, expect, it } from "vitest";
import {
  toPermissions,
  toPhone,
  toReservationStatus,
  toStorageKey,
  toYoutubeId,
  toYoutubeIds,
} from "../src/index.ts";

describe("rezervasyon durumu", () => {
  it("eski metin normalize edilir", () => {
    expect(toReservationStatus(" Confirmed ")).toMatchObject({ ok: true, value: "confirmed" });
  });
  it("bilinmeyen durum HATA", () => {
    expect(toReservationStatus("approved")).toMatchObject({
      ok: false,
      error: { code: "STATUS_UNKNOWN" },
    });
    expect(toReservationStatus(null)).toMatchObject({ ok: false });
  });
});

describe("telefon", () => {
  it("E.164'e çevrilir", () => {
    expect(toPhone("+90 532 123 45 67")).toMatchObject({
      ok: true,
      value: "+905321234567",
      warnings: [],
    });
  });
  it("çevrilemeyen telefon KAYBOLMAZ: aynen aktarılır, uyarı üretilir", () => {
    expect(toPhone("0532 123 45 67")).toMatchObject({
      ok: true,
      value: "0532 123 45 67",
      warnings: [{ code: "PHONE_NOT_E164" }],
    });
    expect(toPhone("")).toMatchObject({ ok: true, value: null });
  });
});

describe("izinler", () => {
  const catalog = new Set(["villas", "reservations", "settings"]);
  it("katalogdaki izinler aktarılır; bilinmeyenler raporlanır", () => {
    expect(toPermissions(["villas", "reservations", "villas", "legacy_x"], catalog)).toEqual({
      ok: true,
      value: ["villas", "reservations"],
      warnings: [expect.objectContaining({ code: "PERMISSION_UNKNOWN", value: "legacy_x" })],
    });
  });
  it("boş → izin yok; dizi değilse HATA", () => {
    expect(toPermissions(null, catalog)).toMatchObject({ ok: true, value: [] });
    expect(toPermissions("villas", catalog)).toMatchObject({ ok: false });
  });
});

describe("YouTube", () => {
  it.each([
    ["dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10", "dQw4w9WgXcQ"],
    ["https://youtu.be/dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/embed/dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://youtube.com/shorts/dQw4w9WgXcQ", "dQw4w9WgXcQ"],
  ])("%s → %s", (input, id) => {
    expect(toYoutubeId(input)).toMatchObject({ ok: true, value: id });
  });

  it("çözülemeyen bağlantı HATA", () => {
    expect(toYoutubeId("https://vimeo.com/123")).toMatchObject({ ok: false });
    expect(toYoutubeId("abc")).toMatchObject({ ok: false });
  });

  it("liste: tekrarlar atılır, hatalılar raporlanır", () => {
    const r = toYoutubeIds([
      "dQw4w9WgXcQ",
      { url: "https://youtu.be/dQw4w9WgXcQ" },
      { id: "aaaaaaaaaaa" },
      "bozuk",
    ]);
    expect(r.ids).toEqual(["dQw4w9WgXcQ", "aaaaaaaaaaa"]);
    expect(r.issues).toHaveLength(1);
    expect(toYoutubeIds(null)).toEqual({ ids: [], issues: [] });
  });
});

describe("görsel adresi → depolama anahtarı", () => {
  const bases = ["https://cdn.example.com", "https://pub-abc.r2.dev/"];
  it("bilinen depolama adresinden anahtar çıkarılır", () => {
    expect(toStorageKey("https://cdn.example.com/villas/a%20b.jpg?v=2", bases)).toMatchObject({
      ok: true,
      value: "villas/a b.jpg",
    });
    expect(toStorageKey("https://pub-abc.r2.dev/villas/x.webp", bases)).toMatchObject({
      ok: true,
      value: "villas/x.webp",
    });
    expect(toStorageKey("/villas/x.webp", bases)).toMatchObject({
      ok: true,
      value: "villas/x.webp",
    });
  });
  it("başka alan adındaki görsel HATA (karar gerekir)", () => {
    expect(toStorageKey("https://baska-site.com/x.jpg", bases)).toMatchObject({
      ok: false,
      error: { code: "IMAGE_EXTERNAL" },
    });
    expect(toStorageKey("", bases)).toMatchObject({ ok: false, error: { code: "IMAGE_MISSING" } });
  });
});
