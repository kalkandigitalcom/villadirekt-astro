import { describe, expect, it } from "vitest";
import {
  checkImageDimensions,
  imageFileBase,
  isAllowedImageType,
  shortCode,
  storageKeys,
  variantWidthsFor,
} from "../../src/index.ts";

describe("görsel kuralları", () => {
  it("yalnız izinli içerik tipleri", () => {
    expect(isAllowedImageType("image/jpeg")).toBe(true);
    expect(isAllowedImageType("image/svg+xml")).toBe(false);
    expect(isAllowedImageType("application/pdf")).toBe(false);
  });

  it("görsel büyütülmez; dar görselde tek varyant", () => {
    expect(variantWidthsFor(4000)).toEqual([2048, 1280, 800, 400]);
    expect(variantWidthsFor(1000)).toEqual([800, 400]);
    expect(variantWidthsFor(390)).toEqual([390]);
  });

  it("boyut sınırları", () => {
    expect(checkImageDimensions(500, 800)).toBe("TOO_SMALL");
    expect(checkImageDimensions(13_000, 800)).toBe("TOO_LARGE");
    expect(checkImageDimensions(11_000, 11_000)).toBe("TOO_LARGE");
    expect(checkImageDimensions(1920, 1280)).toBeNull();
  });

  it("SEO dosya adı villa slug'ından", () => {
    expect(imageFileBase("Kalkan Deniz Villası", 3)).toBe("kalkan-deniz-villasi-0003");
    expect(imageFileBase(null, 12)).toBe("villa-0012");
  });

  it("depo anahtarları okunur: başlık-kod klasörü, dosyada görsel kodu", () => {
    const villa = "f9cd7087-8be8-4196-b54c-ee24b0d33303";
    const img = "A91D2C3E-1111-2222-3333-444455556666";
    expect(shortCode(villa)).toBe("f9cd7087");
    expect(shortCode(img)).toBe("a91d2c3e");
    expect(storageKeys.variant(villa, img, "villa-in-love-0011", 1600)).toBe(
      "villas/villa-in-love-f9cd7087/villa-in-love-0011-a91d2c3e-1600.webp",
    );
    expect(storageKeys.original(villa, img, "villa-in-love-0011")).toBe(
      "originals/villas/villa-in-love-f9cd7087/villa-in-love-0011-a91d2c3e",
    );
    // Slug'sız villa ("villa-0003") yine okunur bir klasöre düşer.
    expect(storageKeys.variant(villa, img, "villa-0003", 320)).toBe(
      "villas/villa-f9cd7087/villa-0003-a91d2c3e-320.webp",
    );
    expect(storageKeys.assetVariant(villa, "site-logo", 320)).toBe(
      "site/site-logo-f9cd7087/site-logo-320.webp",
    );
    expect(storageKeys.assetOriginal(villa, "site-logo")).toBe("originals/site/site-logo-f9cd7087");
    expect(storageKeys.upload("i1")).toBe("uploads/i1");
  });
});
