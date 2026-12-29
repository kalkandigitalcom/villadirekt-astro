import { routeSegments } from "@villa/domain";
import { parseMonth, parseNights } from "./short-stays.ts";

/**
 * Dile göre yerelleştirilmiş adres → görünüm. Dosya tabanlı rotalar bölüm adlarını dile göre değiştiremediği
 * için tek bir yakalayıcı sayfa bu çözümleyiciyi kullanır (kural domain'de: sitePath ile aynı kaynak).
 */
export type View =
  | { kind: "home" }
  | { kind: "blog" }
  | { kind: "blog_category"; slug: string }
  | { kind: "blog_post"; slug: string }
  | { kind: "villa"; slug: string }
  | { kind: "region"; slug: string }
  | { kind: "villa_type"; slug: string }
  | { kind: "page"; slug: string }
  | { kind: "reservation_check" }
  | { kind: "search" }
  | { kind: "all_villas" }
  | { kind: "short_stays"; month: number | null; nights: number | null }
  | { kind: "booking_request" }
  | { kind: "contact" }
  | { kind: "offer_request" }
  /** `villaId`: paylaşım listesinin içinden açılan yayında olmayan villa (token listenindir). */
  | { kind: "private_villa"; token: string; villaId?: string }
  | { kind: "shared_list"; token: string }
  | { kind: "favorites" }
  | { kind: "shared_favorites"; token: string }
  | { kind: "not_found" };

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const VILLA_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const TOKEN = /^[A-Za-z0-9_-]{20,200}$/;

export function resolveView(locale: string, path: string | undefined): View {
  const parts = (path ?? "")
    .split("/")
    .filter(Boolean)
    .map((p) => {
      try {
        return decodeURIComponent(p);
      } catch {
        return "\u0000";
      }
    });
  const s = routeSegments(locale);
  const slug = (v: string | undefined, make: (x: string) => View): View =>
    v && SLUG.test(v) ? make(v) : { kind: "not_found" };
  const token = (v: string | undefined, make: (x: string) => View): View =>
    v && TOKEN.test(v) ? make(v) : { kind: "not_found" };
  const [a, b, c] = parts;
  if (parts.length === 0) return { kind: "home" };
  if (a === s.blog) {
    if (parts.length === 1) return { kind: "blog" };
    if (parts.length === 3 && b === s.blog_category)
      return slug(c, (x) => ({ kind: "blog_category", slug: x }));
    if (parts.length === 2) return slug(b, (x) => ({ kind: "blog_post", slug: x }));
    return { kind: "not_found" };
  }
  if (parts.length === 1 && a === s.reservation_check) return { kind: "reservation_check" };
  if (parts.length === 1 && a === s.search) return { kind: "search" };
  if (parts.length === 1 && a === s.all_villas) return { kind: "all_villas" };
  if (a === s.short_stays) {
    if (parts.length === 1) return { kind: "short_stays", month: null, nights: null };
    const month = parseMonth(b);
    const nights = parseNights(c);
    return parts.length === 3 && month && nights
      ? { kind: "short_stays", month, nights }
      : { kind: "not_found" };
  }
  if (parts.length === 1 && a === s.booking_request) return { kind: "booking_request" };
  if (parts.length === 1 && a === s.contact) return { kind: "contact" };
  if (parts.length === 1 && a === s.offer_request) return { kind: "offer_request" };
  if (parts.length === 1 && a === s.favorites) return { kind: "favorites" };
  if (parts.length === 3 && a === s.shared_list)
    return c && VILLA_ID.test(c)
      ? token(b, (x) => ({ kind: "private_villa", token: x, villaId: c }))
      : { kind: "not_found" };
  if (parts.length === 2) {
    if (a === s.villa) return slug(b, (x) => ({ kind: "villa", slug: x }));
    if (a === s.region) return slug(b, (x) => ({ kind: "region", slug: x }));
    if (a === s.villa_type) return slug(b, (x) => ({ kind: "villa_type", slug: x }));
    if (a === s.private_villa) return token(b, (x) => ({ kind: "private_villa", token: x }));
    if (a === s.shared_list) return token(b, (x) => ({ kind: "shared_list", token: x }));
    if (a === s.shared_favorites) return token(b, (x) => ({ kind: "shared_favorites", token: x }));
  }
  if (parts.length === 1) return slug(a, (x) => ({ kind: "page", slug: x }));
  return { kind: "not_found" };
}

/** Bulunamayan görünüm için eski slug yönlendirmesinde aranacak tür. */
export function redirectKindOf(view: View): string | null {
  switch (view.kind) {
    case "villa":
    case "region":
    case "villa_type":
    case "page":
    case "blog_post":
    case "blog_category":
      return view.kind;
    default:
      return null;
  }
}
