/** Ay seçilince gidilecek gece sayısı: istenen varsa o, yoksa ilk dolu seçenek; hiç yoksa null. */
export function pickNights(
  nights: readonly { nights: number; villas: number }[],
  wanted: number | null,
): number | null {
  const open = nights.filter((n) => n.villas > 0);
  return (open.find((n) => n.nights === wanted) ?? open[0])?.nights ?? null;
}
