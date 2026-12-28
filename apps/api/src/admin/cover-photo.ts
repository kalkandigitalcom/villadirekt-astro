import type { AdminServices } from "../http/context.ts";

/** Kart fotoğrafı: kaydın kendi kapağı; yoksa (own: false) içindeki bir villanınki. */
export interface CardPhoto {
  url: string;
  largeUrl: string;
  own: boolean;
}

export function cardPhoto(
  storage: AdminServices["storage"],
  variants: { width: number; key: string }[] | null,
  own: boolean,
): CardPhoto | null {
  const sizes = [...(variants ?? [])].sort((a, b) => a.width - b.width);
  const large = sizes.findLast((v) => v.width <= 1920) ?? sizes[0];
  const card = sizes.find((v) => v.width >= 640) ?? large;
  return large && card
    ? { url: storage.publicUrl(card.key), largeUrl: storage.publicUrl(large.key), own }
    : null;
}
