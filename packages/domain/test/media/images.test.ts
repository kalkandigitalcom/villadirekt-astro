import { describe, expect, it } from "vitest";
import {
  checkImageDimensions,
  imageFileBase,
  isAllowedImageType,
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

  it("depo anahtarları sunucu tarafında, tahmin edilemez kimlikle", () => {
    expect(storageKeys.variant("v1", "i1", "kalkan-0001", 800)).toBe(
      "villas/v1/i1/kalkan-0001-800.webp",
    );
    expect(storageKeys.upload("i1")).toBe("uploads/i1");
    expect(storageKeys.original("v1", "i1")).toBe("originals/villas/v1/i1");
  });
});
