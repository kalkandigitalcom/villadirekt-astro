/**
 * MİSAFİR FAVORİLERİ — tarayıcıda saklanır (hesap gerekmez). Liste: [{ id, path, title }], en yeni başta,
 * en çok 100. Değişince `villa:favorites` olayı yayılır (aynı sekme); diğer sekmeler `storage` olayıyla
 * öğrenir. Depolama kapalıysa (gizli mod vb.) favori düğmeleri gizli kalır.
 */
export const FAVORITES_KEY = "villa-favorites";
export const FAVORITES_EVENT = "villa:favorites";
export const FAVORITES_MAX = 100;
/** Paylaşım bağlantısına girebilecek en çok villa (API ile aynı). */
export const FAVORITES_SHARE_MAX = 50;

export interface Favorite {
  id: string;
  path: string;
  title: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Kayıtlı değeri doğrular: bozuk/yabancı kayıtlar atılır, tekrarlar teke indirilir. */
export function parseFavorites(raw: string | null): Favorite[] {
  let v: unknown;
  try {
    v = JSON.parse(raw ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: Favorite[] = [];
  for (const x of v as unknown[]) {
    if (!x || typeof x !== "object") continue;
    const { id, path, title } = x as Record<string, unknown>;
    if (typeof id !== "string" || !UUID.test(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      path: typeof path === "string" && path.startsWith("/") ? path : "",
      title: typeof title === "string" ? title : "",
    });
  }
  return out.slice(0, FAVORITES_MAX);
}

/** Ekle/çıkar: eklenen başa gelir; liste en çok 100. */
export function toggleFavorite(list: Favorite[], fav: Favorite): Favorite[] {
  return list.some((x) => x.id === fav.id)
    ? list.filter((x) => x.id !== fav.id)
    : [fav, ...list].slice(0, FAVORITES_MAX);
}

export function storageAvailable(): boolean {
  try {
    localStorage.getItem(FAVORITES_KEY);
    return true;
  } catch {
    return false;
  }
}

export function readFavorites(): Favorite[] {
  try {
    return parseFavorites(localStorage.getItem(FAVORITES_KEY));
  } catch {
    return [];
  }
}

/** Kaydeder ve olayı yayar. Depolama dolu/kapalıysa false. */
export function writeFavorites(list: Favorite[]): boolean {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(list.slice(0, FAVORITES_MAX)));
  } catch {
    return false;
  }
  window.dispatchEvent(new CustomEvent(FAVORITES_EVENT));
  return true;
}

/** Değişiklik dinleyicisi (bu sekme + diğer sekmeler). */
export function onFavoritesChange(fn: () => void): void {
  window.addEventListener(FAVORITES_EVENT, fn);
  window.addEventListener("storage", (e) => {
    if (e.key === FAVORITES_KEY || e.key === null) fn();
  });
}
