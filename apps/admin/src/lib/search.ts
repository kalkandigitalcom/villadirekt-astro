/** Türkçe duyarsız arama anahtarı: küçük harf + aksan/şapka farkı yok (Kamile = kâmile, Şirin = sirin). */
export const searchKey = (t: string) =>
  t
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
