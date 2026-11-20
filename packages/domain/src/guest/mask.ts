/**
 * KİŞİSEL VERİ MASKELEME. Misafir kişisel verisini görme izni (`guests.view_pii`) olmayan
 * kullanıcıya rezervasyon ve taleplerde bu biçimler gösterilir. Maskeli değerden asıl değer
 * çıkarılamaz; yalnız ayırt etmeye yetecek kadar ipucu kalır.
 */
export function maskName(name: string | null | undefined): string | null {
  if (!name) return null;
  return name
    .trim()
    .split(/\s+/)
    .map((part) => `${[...part][0] ?? ""}***`)
    .join(" ");
}

export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 4 ? `***${digits.slice(-2)}` : "***";
}

export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const [local = "", domain = ""] = email.split("@");
  return `${[...local][0] ?? ""}***@${domain ? `${[...domain][0]}***` : "***"}`;
}

export function maskFreeText(value: string | null | undefined): string | null {
  return value ? "***" : null;
}
