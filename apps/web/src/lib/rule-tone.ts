/**
 * Ev kuralının yönü addan: "no" yasak, "yes" izin/uygun, null belirsiz (işaret konmaz). Olumsuzluk önce bakılır
 * ("nicht erlaubt", "uygun değil"); emin olunmayan kurala olumlu işaret verilmez.
 */
const NO =
  /(^|[^\p{L}])(nicht|keine?|keinen?|verboten|untersagt|not?|without|prohibited|forbidden|yasak\p{L}*|değil|yok|hariç|\p{L}+(m[ae]z(l[ae]r)?|m[ıiuü]yor))($|[^\p{L}])/u;
const YES =
  /(^|[^\p{L}])(\p{L}*(geeignet|freundlich|erlaubt|willkommen)|suitable|friendly|allowed|welcome|permitted|uygun\p{L}*|serbest|edilir|izin verilir)($|[^\p{L}])/u;
export function ruleTone(name: string): "yes" | "no" | null {
  const n = name.toLocaleLowerCase("tr").normalize("NFC").replaceAll("ı", "i");
  if (NO.test(n)) return "no";
  return YES.test(n) ? "yes" : null;
}
