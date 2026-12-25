/**
 * "Panelinize yeni özellikler" bölümünün ne zaman görüneceği. Bu tarayıcıda, kullanıcı başına tutulur; kayıt
 * tutulamıyorsa (gizli pencere) bölüm her seferinde görünür, başka bir şey bozulmaz.
 */
const DAY = 86_400_000;
/** "Şimdi değil" denince bu kadar gizlenir; ikincisinde bir daha çıkmaz. */
export const SNOOZE_DAYS = 30;
/** Satın alınan özelliğin "kullanmaya başla" kartı bu kadar durur. */
export const WELCOME_DAYS = 5;

export interface OffersMemory {
  /** "Şimdi değil" denen anlar. */
  no: number[];
  /** Özelliğin açık görüldüğü ilk an. */
  open: Record<string, number>;
}

const key = (userId: string) => `kd-offers:${userId}`;

export function readOffers(userId: string): OffersMemory {
  try {
    const v = JSON.parse(localStorage.getItem(key(userId)) ?? "{}") as Partial<OffersMemory>;
    return {
      no: Array.isArray(v.no) ? v.no.filter((x) => typeof x === "number") : [],
      open: v.open && typeof v.open === "object" ? v.open : {},
    };
  } catch {
    return { no: [], open: {} };
  }
}

export function writeOffers(userId: string, memory: OffersMemory) {
  try {
    localStorage.setItem(key(userId), JSON.stringify(memory));
  } catch {
    // Kayıt tutulamazsa bölüm yalnız yeniden görünür.
  }
}

export function offerVisible(
  memory: OffersMemory,
  feature: { key: string; enabled: boolean },
  now: number,
): boolean {
  if (feature.enabled) {
    const since = memory.open[feature.key];
    return since === undefined || now - since < WELCOME_DAYS * DAY;
  }
  const last = memory.no.at(-1);
  return memory.no.length < 2 && (last === undefined || now - last >= SNOOZE_DAYS * DAY);
}
