import { useEffect, useSyncExternalStore } from "react";

/**
 * Gece / Gündüz / Sistem tema tercihi — yalnız tarayıcıda (localStorage) saklanır; API ve veritabanı değişmez.
 *
 * - Kullanıcıya özel anahtar: `kd-admin-theme:<kullanıcı id>`. Aynı tarayıcıyı kullanan iki yönetici kendi
 *   tercihini görür.
 * - `kd-admin-theme:last`: son kullanılan tercih. Giriş ekranında ve sayfa ilk açılırken (oturum bilgisi
 *   gelmeden) kullanılır; `public/theme-init.js` bunu boyamadan önce okur, böylece açılışta renk sıçraması olmaz.
 * - "system": işletim sisteminin açık/koyu ayarını izler ve o ayar değişince anında güncellenir.
 * - Kayıtlı tercih yoksa varsayılan Gece'dir (Kalkan Digital kimliği).
 */
export type ThemePref = "dark" | "light" | "system";
export type ResolvedTheme = "dark" | "light";

export const THEME_PREFS: readonly ThemePref[] = ["dark", "light", "system"];
export const DEFAULT_THEME: ThemePref = "dark";
export const THEME_LAST_KEY = "kd-admin-theme:last";
export const themeKey = (userId: string) => `kd-admin-theme:${userId}`;

const isPref = (v: unknown): v is ThemePref => v === "dark" || v === "light" || v === "system";

function read(key: string): ThemePref | null {
  try {
    const v = window.localStorage.getItem(key);
    return isPref(v) ? v : null;
  } catch {
    return null; // gizli mod / depolama kapalı: varsayılanla devam
  }
}

function write(key: string, v: ThemePref) {
  try {
    window.localStorage.setItem(key, v);
  } catch {
    /* depolama kapalıysa tercih yalnız bu oturumda geçerli kalır */
  }
}

function systemQuery(): MediaQueryList | null {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;
}

export function resolveTheme(pref: ThemePref): ResolvedTheme {
  if (pref !== "system") return pref;
  const q = systemQuery();
  return q && !q.matches ? "light" : "dark";
}

const THEME_COLOR: Record<ResolvedTheme, string> = { dark: "#050B1F", light: "#EEF3FB" };
let transitionTimer: ReturnType<typeof setTimeout> | undefined;

/** Tercihi <html>'e uygular. `animate` yalnız kullanıcı değiştirdiğinde açıktır (yumuşak renk geçişi). */
export function applyTheme(pref: ThemePref, animate = false) {
  const root = document.documentElement;
  const resolved = resolveTheme(pref);
  if (animate) {
    root.classList.add("theme-transition");
    clearTimeout(transitionTimer);
    transitionTimer = setTimeout(() => root.classList.remove("theme-transition"), 450);
  }
  root.dataset["theme"] = resolved;
  root.dataset["themePref"] = pref;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", THEME_COLOR[resolved]);
}

/* ── Küçük dış depo: tüm ThemeSwitcher örnekleri aynı durumu görür ── */
type State = { pref: ThemePref; resolved: ResolvedTheme };
let state: State | null = null;
let userId: string | null = null;
const listeners = new Set<() => void>();

function initial(): State {
  const pref = read(THEME_LAST_KEY) ?? DEFAULT_THEME;
  return { pref, resolved: resolveTheme(pref) };
}

function getState(): State {
  state ??= initial();
  return state;
}

function set(pref: ThemePref, animate: boolean) {
  state = { pref, resolved: resolveTheme(pref) };
  applyTheme(pref, animate);
  listeners.forEach((l) => l());
}

let systemBound = false;
function bindSystem() {
  if (systemBound) return;
  const q = systemQuery();
  if (!q) return;
  systemBound = true;
  q.addEventListener("change", () => {
    if (getState().pref === "system") set("system", true);
  });
}

function subscribe(l: () => void) {
  bindSystem();
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Uygulama açılışında (main.tsx): theme-init.js'in yaptığını React tarafında da garantiler. */
export function initTheme() {
  const s = getState();
  applyTheme(s.pref, false);
  bindSystem();
}

/** Kullanıcı seçimi: hem kullanıcıya özel anahtara hem "son tercih"e yazılır. */
export function setThemePref(pref: ThemePref) {
  write(THEME_LAST_KEY, pref);
  if (userId) write(themeKey(userId), pref);
  set(pref, true);
}

/**
 * Oturum bilgisi gelince çağrılır: kullanıcının kendi kayıtlı tercihi varsa o uygulanır; yoksa şu an
 * geçerli tercih bu kullanıcı adına kaydedilir. Oturum kapanınca (id null) kullanıcı bağı çözülür.
 */
export function syncThemeUser(id: string | null) {
  userId = id;
  if (!id) return;
  const own = read(themeKey(id));
  if (own) {
    write(THEME_LAST_KEY, own);
    if (own !== getState().pref) set(own, false);
  } else {
    write(themeKey(id), getState().pref);
  }
}

export function useTheme() {
  const s = useSyncExternalStore(subscribe, getState, getState);
  return { pref: s.pref, resolved: s.resolved, setPref: setThemePref };
}

/** AppShell'de: oturumdaki kullanıcının tercihini bağlar. */
export function useThemeUser(id: string | undefined) {
  useEffect(() => {
    syncThemeUser(id ?? null);
  }, [id]);
}

/** Yalnız testler için: modül durumunu sıfırlar. */
export function __resetThemeForTests() {
  state = null;
  userId = null;
  listeners.clear();
  systemBound = false;
}
