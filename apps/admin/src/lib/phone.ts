export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;
/** WhatsApp yalnız ülke kodlu numarada (kodsuz numara yanlış kişiye gidebilir); değilse boş. */
export const waNumber = (phone: string) =>
  /^(\+|00)/.test(phone.trim()) ? phone.replace(/^\s*00|\D/g, "") : "";
/** İzin yoksa sunucu maskeli gönderir ("+90 5** *** 33"): bağlantı verilmez. */
export const isMasked = (v: string) => v.includes("*");
