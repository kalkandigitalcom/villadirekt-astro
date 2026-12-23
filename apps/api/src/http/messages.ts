import type { z } from "zod";

/**
 * Panel için Türkçe doğrulama mesajları. Şemada elle yazılmış mesajı olmayan kurallar burada karşılanır (zod'un
 * İngilizce varsayılanı yerine). Mesaj girilen DEĞERİ içermez (kişisel veri/şifre sızmaz); yalnız uzunluğunu söyler.
 */
const FORMATS: Record<string, string> = {
  email: "Geçerli bir e-posta adresi girin",
  url: "Geçerli bir bağlantı girin (https:// ile başlamalı)",
  date: "Geçerli bir tarih girin",
  datetime: "Geçerli bir tarih ve saat girin",
  uuid: "Geçersiz seçim",
};

export const turkishIssue: z.core.$ZodErrorMap = (issue) => {
  const empty = issue.input === undefined || issue.input === null || issue.input === "";
  switch (issue.code) {
    case "too_big": {
      const max = String(issue.maximum);
      if (issue.origin === "string") {
        const now = typeof issue.input === "string" ? ` (şu an ${issue.input.length})` : "";
        return `En fazla ${max} karakter olabilir${now}`;
      }
      if (issue.origin === "array" || issue.origin === "set")
        return `En fazla ${max} tane olabilir`;
      return issue.inclusive === false
        ? `${max} değerinden küçük olmalı`
        : `En fazla ${max} olabilir`;
    }
    case "too_small": {
      const min = String(issue.minimum);
      if (issue.origin === "string")
        return empty || issue.minimum === 1 ? "Boş bırakılamaz" : `En az ${min} karakter olmalı`;
      if (issue.origin === "array" || issue.origin === "set") return `En az ${min} tane gerekli`;
      return issue.inclusive === false ? `${min} değerinden büyük olmalı` : `En az ${min} olmalı`;
    }
    case "invalid_type":
      if (empty) return "Bu alan zorunlu";
      if (issue.expected === "int") return "Tam sayı girin";
      return issue.expected === "number" ? "Sayı girin" : "Geçersiz değer";
    case "invalid_format":
      return empty ? "Boş bırakılamaz" : (FORMATS[issue.format] ?? "Biçimi geçersiz");
    case "invalid_value":
      return empty ? "Seçim yapın" : "Geçersiz seçim";
    case "not_multiple_of":
      return "Geçersiz ondalık basamak";
    case "unrecognized_keys":
      return "Tanınmayan alan";
    default:
      return "Geçersiz değer";
  }
};
