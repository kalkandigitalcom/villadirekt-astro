import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { ImageRejected, processImage } from "../src/media/process-image.ts";
import { MemoryStorage } from "../src/storage/memory.ts";
import { R2Storage } from "../src/storage/r2.ts";
import { sampleJpeg } from "./admin/fixtures.ts";

describe("görsel işleme", () => {
  it("WebP boyutları üretir, görseli büyütmez, meta veriyi (GPS, kamera) temizler", async () => {
    const input = await sampleJpeg();
    expect((await sharp(input).metadata()).exif).toBeDefined();
    const result = await processImage(input, null);
    expect(result).toMatchObject({ format: "jpeg", width: 2400, height: 1600 });
    expect(result.variants.map((v) => [v.width, v.height])).toEqual([
      [2048, 1365],
      [1280, 853],
      [800, 533],
      [400, 267],
    ]);
    for (const v of result.variants) {
      const meta = await sharp(v.body).metadata();
      expect(meta.format).toBe("webp");
      expect(meta.exif).toBeUndefined();
    }
  });

  it("EXIF yönünü uygular (dikey çekilmiş fotoğraf dik kalır)", async () => {
    const input = await sharp({
      create: { width: 1600, height: 1000, channels: 3, background: "#888" },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const result = await processImage(input, null);
    expect([result.width, result.height]).toEqual([1000, 1600]);
    expect(result.variants[0]!.height).toBeGreaterThan(result.variants[0]!.width);
  });

  it("görsel olmayan, desteklenmeyen, çok küçük dosyayı reddeder", async () => {
    await expect(processImage(Buffer.from("<svg onload=alert(1)>"), null)).rejects.toMatchObject({
      reason: "NOT_AN_IMAGE",
    });
    const gif = await sharp({
      create: { width: 800, height: 800, channels: 3, background: "#000" },
    })
      .gif()
      .toBuffer();
    await expect(processImage(gif, null)).rejects.toMatchObject({ reason: "UNSUPPORTED_FORMAT" });
    const tiny = await sharp({
      create: { width: 500, height: 900, channels: 3, background: "#000" },
    })
      .png()
      .toBuffer();
    await expect(processImage(tiny, null)).rejects.toBeInstanceOf(ImageRejected);
  });

  it("filigranı seçilen köşeye, saydamlıkla ekler", async () => {
    const input = await sharp({
      create: { width: 1000, height: 1000, channels: 3, background: "#000" },
    })
      .png()
      .toBuffer();
    const logo = await sharp({
      create: { width: 200, height: 100, channels: 4, background: "#fff" },
    })
      .png()
      .toBuffer();
    const result = await processImage(input, {
      logo,
      position: "bottom-right",
      opacity: 0.5,
      sizePercent: 20,
    });
    const v = result.variants.find((x) => x.width === 800)!;
    const { data, info } = await sharp(v.body).raw().toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number) => data[(y * info.width + x) * info.channels]!;
    expect(px(10, 10)).toBeLessThan(10); // sol üst: filigran yok
    const corner = px(info.width - 40, info.height - 30); // sağ alt: yarı saydam beyaz
    expect(corner).toBeGreaterThan(100);
    expect(corner).toBeLessThan(160);
  });
});

describe("depo", () => {
  it("bellek deposu imza koşullarını (tip, boyut) zorlar", async () => {
    const storage = new MemoryStorage();
    const grant = await storage.presignPut("private", "uploads/x", {
      contentType: "image/jpeg",
      contentLength: 3,
      expiresInSeconds: 60,
    });
    expect(() => storage.simulateUpload(grant.url, Buffer.from("abcd"), "image/jpeg")).toThrow();
    expect(() => storage.simulateUpload(grant.url, Buffer.from("abc"), "image/png")).toThrow();
    storage.simulateUpload(grant.url, Buffer.from("abc"), "image/jpeg");
    expect(await storage.get("private", "uploads/x", 10)).toEqual(Buffer.from("abc"));
    await expect(storage.get("private", "uploads/x", 2)).rejects.toThrow();
  });

  it("R2 imzalı yükleme bağlantısı: doğru kova, süre, imzalı tip ve boyut başlıkları", async () => {
    const r2 = new R2Storage({
      accountId: "acc",
      accessKeyId: "AKID",
      secretAccessKey: "secret",
      publicBucket: "media-public",
      privateBucket: "media-private",
      publicBaseUrl: "https://media.example.com/",
    });
    const grant = await r2.presignPut("private", "uploads/abc", {
      contentType: "image/jpeg",
      contentLength: 1234,
      expiresInSeconds: 600,
    });
    const url = new URL(grant.url);
    expect(url.host).toBe("acc.r2.cloudflarestorage.com");
    expect(url.pathname).toBe("/media-private/uploads/abc");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("600");
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toContain("content-length");
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toContain("content-type");
    expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
    expect(r2.publicUrl("villas/a b/x.webp")).toBe("https://media.example.com/villas/a%20b/x.webp");
  });
});
