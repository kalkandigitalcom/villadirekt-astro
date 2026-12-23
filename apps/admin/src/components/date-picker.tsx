import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import {
  DEFAULT_PRESETS,
  MONTHS_TR,
  WEEKDAYS_TR,
  WEEKDAYS_TR_SHORT,
  addDaysIso,
  addMonthsIso,
  clampIso,
  diffDays,
  formatTr,
  isIsoDate,
  longTr,
  monthGrid,
  monthOf,
  monthTitle,
  parseTypedDate,
  parseTypedTime,
  shiftMonth,
  shortTr,
  splitDateTime,
  todayIso,
  weekdayIndex,
  yearOf,
  ym,
  type DateRange,
  type RangePreset,
} from "../lib/dates.ts";
import { Field } from "./ui.tsx";
import { Icon } from "./icon.tsx";

/*
 * Kalkan Digital ortak tarih seçici sistemi.
 * - Değerler her zaman "YYYY-MM-DD" (DateTimeField: "YYYY-MM-DDTHH:mm") metni; biçim ve API değerleri
 *   önceki yerel <input type="date|datetime-local"> ile birebir aynıdır. Elle yazım da desteklenir.
 * - Panel üst katmanda (popover) açılır: modal/çekmece içinde de kırpılmaz. Dışarı tıklama ve Esc kapatır,
 *   odak açan düğmeye döner. Mobilde alt panel (sheet) olur.
 * - Takvim ızgarası: role="grid", gezinme ok tuşları, Home/End, PageUp/PageDown (Shift: yıl), Enter/Boşluk.
 */

/* ───────────────────────────── Açılır panel ───────────────────────────── */

const MOBILE = "(max-width: 640px)";
/** Popover API (üst katman) desteği; yoksa panel normal akışta sabit konumlu açılır. */
/** Panel girişin altına/üstüne yerleşip içinde kayabilmesi için gereken en az yükseklik (px). */
const MIN_SIDE = 200;
const POPOVER =
  typeof HTMLElement !== "undefined" && typeof HTMLElement.prototype.showPopover === "function";
const useMedia = (q: string) => {
  const get = () =>
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(q).matches;
  const [m, setM] = useState(get);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, [q]);
  return m;
};

function Popover({
  open,
  anchor,
  onClose,
  label,
  children,
  wide,
  id,
  pointerInside,
  manual,
}: {
  open: boolean;
  anchor: RefObject<HTMLElement | null>;
  onClose: (restoreFocus: boolean) => void;
  label: string;
  children: ReactNode;
  wide?: boolean;
  id?: string;
  /** Panel içinde işaretçi basılıyken true (Safari'de düğmeler odak almaz; alanın blur'u paneli kapatmasın). */
  pointerInside?: { current: boolean };
  /** Mobil alt panelde elle tarih yazma alanı(ları). */
  manual?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const mobile = useMedia(MOBILE);
  // Kapanış animasyonu için kısa süre DOM'da kalır.
  const [shown, setShown] = useState(open);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (open) {
      setShown(true);
      setClosing(false);
      return;
    }
    if (!shown) return;
    setClosing(true);
    const t = setTimeout(() => (setShown(false), setClosing(false)), 140);
    return () => clearTimeout(t);
  }, [open, shown]);

  const place = useCallback(() => {
    const el = ref.current;
    const a = anchor.current;
    if (!el || !a || mobile) return;
    // Önce doğal yükseklik; görünür alana sığmıyorsa panel içinde kaydırılır.
    el.style.maxHeight = "";
    el.style.overflowY = "";
    const r = a.getBoundingClientRect();
    const vh = window.innerHeight;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
    const spaceBelow = vh - r.bottom - 6 - 8;
    const spaceAbove = r.top - 6 - 8;
    const scrollWithin = (max: number) => {
      el.style.maxHeight = `${max}px`;
      el.style.overflowY = "auto"; // alt düğme satırı yapışkan: Onayla hep görünür
      return Math.min(h, max);
    };
    let top: number;
    if (h <= spaceBelow) top = r.bottom + 6;
    else if (h <= spaceAbove) top = r.top - h - 6;
    else if (Math.max(spaceBelow, spaceAbove) >= MIN_SIDE) {
      // İki yana da tam sığmıyor: geniş tarafa yerleş, panel içinde kaydır — giriş ÖRTÜLMEZ (yazılan görünür kalır).
      top = spaceBelow >= spaceAbove ? r.bottom + 6 : r.top - 6 - scrollWithin(spaceAbove);
      if (spaceBelow >= spaceAbove) scrollWithin(spaceBelow);
    } else {
      // Çok kısa görünüm: görünür alanın içine kaydır (Onayla erişilebilir kalsın).
      const fit = h > vh - 16 ? scrollWithin(vh - 16) : h;
      top = Math.max(8, vh - fit - 8);
    }
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }, [anchor, mobile]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!shown || !el) return;
    // Üst katman: <dialog> (modal/çekmece) üstünde de görünür. Desteklenmeyen ortamda normal akışta kalır.
    // Mobil arka plan da üst katmanda (yapışkan üst çubuğun da üstünde) ve panelden ÖNCE açılır: panel üstte kalır.
    const bd = backdrop.current;
    if (POPOVER && bd && !bd.matches(":popover-open")) {
      try {
        // Panel zaten açıksa (ör. ekran döndürülüp mobile geçildi) sırayı korumak için önce kapat.
        if (el.matches(":popover-open")) el.hidePopover();
        bd.showPopover();
      } catch {
        /* zaten açık */
      }
    }
    if (POPOVER && !el.matches(":popover-open")) {
      try {
        el.showPopover();
      } catch {
        /* zaten açık */
      }
    }
    place();
  }, [shown, place, mobile]);

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor.current?.contains(t)) return;
      onClose(false);
    };
    const re = () => place();
    document.addEventListener("pointerdown", down, true);
    window.addEventListener("resize", re);
    window.addEventListener("scroll", re, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      window.removeEventListener("resize", re);
      window.removeEventListener("scroll", re, true);
    };
  }, [open, onClose, anchor, place]);

  if (!shown) return null;
  return (
    <>
      {mobile ? (
        <div
          ref={backdrop}
          {...(POPOVER ? { popover: "manual" as const } : {})}
          className={`dp-backdrop ${closing ? "is-closing" : ""}`}
          aria-hidden
          onPointerDown={() => onClose(false)}
        />
      ) : null}
      <div
        ref={ref}
        id={id}
        onPointerDown={() => {
          if (!pointerInside) return;
          pointerInside.current = true;
          const up = () => setTimeout(() => (pointerInside.current = false), 0);
          window.addEventListener("pointerup", up, { once: true });
          window.addEventListener("pointercancel", up, { once: true });
        }}
        {...(POPOVER ? { popover: "manual" as const } : {})}
        role="dialog"
        aria-modal="false"
        aria-label={label}
        // Kapanış animasyonunda odaklanamaz: Tab panele değil sonraki alana gider.
        inert={!open}
        className={`dp-pop ${mobile ? "dp-sheet" : ""} ${wide ? "dp-wide" : ""} ${closing ? "is-closing" : ""}`}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation(); // modal/çekmecenin kendi Esc kapanışını tetiklemesin
            onClose(true);
          }
        }}
      >
        {mobile ? (
          <div className="dp-sheet-head">
            <strong>{label}</strong>
            <button
              type="button"
              className="dp-x"
              aria-label="Tarih seçimini kapat"
              onClick={() => onClose(true)}
            >
              <Icon name="x" />
            </button>
          </div>
        ) : null}
        {mobile && manual ? <div className="dp-manual">{manual}</div> : null}
        {children}
      </div>
    </>
  );
}

/* ───────────────────────────── Ay ızgarası ───────────────────────────── */

/**
 * İsteğe bağlı takvim katmanı (yalnız görsel bilgi): günlere ek sınıf/işaret, ekran okuyucu açıklaması,
 * üzerine gelinen/seçilen gün için bilgi satırı ve renk açıklaması. Verilmezse takvim aynen eskisi gibi çizilir.
 */
export interface DayDecor {
  /** Hücreye eklenecek sınıf(lar) */
  className?: string;
  /** Gün düğmesinin erişilebilir adına eklenecek açıklama */
  label?: string;
  /** Hücre içinde, düğmenin altında çizilen dekor (tıklamayı engellemez) */
  content?: ReactNode;
}
export interface CalendarOverlay {
  decorate: (iso: string) => DayDecor | null;
  /** Bilgi satırı: üzerine gelinen / dokunulan / klavyeyle odaklanan gün */
  describe?: (iso: string) => ReactNode;
  /** Henüz gün gösterilmediğinde bilgi satırı */
  idle?: ReactNode;
  /** Renk açıklaması (li öğeleri) */
  legend?: ReactNode;
  /**
   * İsteğe bağlı seçilebilirlik (ör. dolu geceler). `phase` "to" ve `from` doluyken gün bitiş adayıdır;
   * aksi halde başlangıç adayı. Yalnız takvimden seçimi sınırlar; elle yazım ve son karar sunucudadır.
   */
  disabledDay?: (iso: string, ctx: { phase: "from" | "to"; from: string }) => boolean;
}

export interface DayState {
  selected?: boolean;
  rangeStart?: boolean;
  rangeEnd?: boolean;
  inRange?: boolean;
  disabled?: boolean;
}

export function CalendarMonth({
  month,
  focused,
  today,
  dayState,
  onSelect,
  onFocusDay,
  onHover,
  showOutside = true,
  titleId,
  decorate,
}: {
  month: string;
  focused: string;
  today: string;
  dayState: (iso: string) => DayState;
  onSelect: (iso: string, viaKeyboard: boolean) => void;
  onFocusDay: (iso: string) => void;
  onHover?: (iso: string | null) => void;
  showOutside?: boolean;
  titleId: string;
  decorate?: ((iso: string) => DayDecor | null) | undefined;
}) {
  const days = useMemo(() => monthGrid(month), [month]);
  const grid = useRef<HTMLDivElement>(null);
  // Klavyeyle gezinirken (ay değişip eski gün düğmesi kaldırılsa da) odağı yeni güne taşı.
  const kbNav = useRef(false);
  useEffect(() => {
    const g = grid.current;
    if (!g || !(kbNav.current || g.contains(document.activeElement))) return;
    kbNav.current = false;
    g.querySelector<HTMLButtonElement>(`button[data-day="${focused}"]`)?.focus();
  }, [focused, month]);
  const key = (e: KeyboardEvent) => {
    const moves: Record<string, () => string> = {
      ArrowLeft: () => addDaysIso(focused, -1),
      ArrowRight: () => addDaysIso(focused, 1),
      ArrowUp: () => addDaysIso(focused, -7),
      ArrowDown: () => addDaysIso(focused, 7),
      Home: () => addDaysIso(focused, -weekdayIndex(focused)),
      End: () => addDaysIso(focused, 6 - weekdayIndex(focused)),
      PageUp: () => addMonthsIso(focused, e.shiftKey ? -12 : -1),
      PageDown: () => addMonthsIso(focused, e.shiftKey ? 12 : 1),
    };
    const mv = moves[e.key];
    if (mv) {
      e.preventDefault();
      kbNav.current = true;
      onFocusDay(mv());
      return;
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!dayState(focused).disabled) onSelect(focused, true);
    }
  };
  return (
    <div
      className="dp-grid"
      role="grid"
      aria-labelledby={titleId}
      ref={grid}
      onKeyDown={key}
      onMouseLeave={() => onHover?.(null)}
    >
      <div className="dp-row dp-wk" role="row">
        {WEEKDAYS_TR_SHORT.map((w, i) => (
          <span key={w} role="columnheader" className="dp-wd" aria-label={WEEKDAYS_TR[i]}>
            <abbr title={WEEKDAYS_TR[i]}>{w}</abbr>
          </span>
        ))}
      </div>
      {[0, 1, 2, 3, 4, 5].map((w) => (
        <div className="dp-row" role="row" key={w}>
          {days.slice(w * 7, w * 7 + 7).map((d) => {
            const out = monthOf(d) !== month;
            if (out && !showOutside)
              return <span key={d} role="gridcell" className="dp-cell dp-empty" />;
            const st = dayState(d);
            const dec = decorate?.(d) ?? null;
            const cls = [
              "dp-day",
              out ? "is-out" : "",
              d === today ? "is-today" : "",
              st.selected ? "is-selected" : "",
              st.rangeStart ? "is-start" : "",
              st.rangeEnd ? "is-end" : "",
              st.inRange ? "is-in" : "",
              weekdayIndex(d) >= 5 ? "is-weekend" : "",
            ].join(" ");
            return (
              <span
                key={d}
                role="gridcell"
                className={`dp-cell ${st.inRange || st.rangeStart || st.rangeEnd ? "in-band" : ""} ${st.rangeStart ? "band-start" : ""} ${st.rangeEnd ? "band-end" : ""}${dec?.className ? ` ${dec.className}` : ""}`}
                aria-selected={
                  st.selected || st.rangeStart || st.rangeEnd || st.inRange ? true : undefined
                }
              >
                <button
                  type="button"
                  data-day={d}
                  className={cls}
                  tabIndex={d === focused ? 0 : -1}
                  aria-disabled={st.disabled ? true : undefined}
                  aria-label={`${longTr(d)}${d === today ? ", bugün" : ""}${st.rangeStart ? ", başlangıç" : ""}${st.rangeEnd ? ", bitiş" : ""}${dec?.label ? `, ${dec.label}` : ""}`}
                  aria-current={d === today ? "date" : undefined}
                  aria-pressed={st.selected || st.rangeStart || st.rangeEnd ? true : undefined}
                  onClick={() => (onFocusDay(d), st.disabled ? undefined : onSelect(d, false))}
                  onMouseEnter={() => onHover?.(d)}
                  onFocus={() => onHover?.(d)}
                >
                  {Number(d.slice(8))}
                </button>
                {dec?.content ? (
                  <span className="dp-decor" aria-hidden>
                    {dec.content}
                  </span>
                ) : null}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/* ─────────────────────── Ay / yıl başlığı ve hızlı seçim ─────────────────────── */

type View = "days" | "months" | "years";

function CalHeader({
  month,
  onMonth,
  view,
  setView,
  titleId,
  second,
  hidePrev,
  hideNext,
}: {
  month: string;
  onMonth: (m: string) => void;
  view: View;
  setView: (v: View) => void;
  titleId: string;
  second?: boolean;
  hidePrev?: boolean;
  hideNext?: boolean;
}) {
  return (
    <div className="dp-head">
      {hidePrev ? (
        <span className="dp-nav-gap" />
      ) : (
        <button
          type="button"
          className="dp-nav"
          aria-label="Önceki ay"
          onClick={() => onMonth(shiftMonth(month, -1))}
        >
          <Chevron dir="left" />
        </button>
      )}
      {second ? (
        <span className="dp-title" id={titleId} aria-live="polite">
          {monthTitle(month)}
        </span>
      ) : (
        <button
          type="button"
          className="dp-title is-btn"
          id={titleId}
          aria-live="polite"
          aria-expanded={view !== "days"}
          aria-label={`${monthTitle(month)} — ay ve yıl seç`}
          onClick={() => setView(view === "days" ? "months" : "days")}
        >
          {monthTitle(month)}
          <Chevron dir={view === "days" ? "down" : "up"} />
        </button>
      )}
      {hideNext ? (
        <span className="dp-nav-gap" />
      ) : (
        <button
          type="button"
          className="dp-nav"
          aria-label="Sonraki ay"
          onClick={() => onMonth(shiftMonth(month, 1))}
        >
          <Chevron dir="right" />
        </button>
      )}
    </div>
  );
}

function MonthYearView({
  month,
  view,
  setView,
  onPick,
  min,
  max,
  current,
}: {
  month: string;
  view: "months" | "years";
  setView: (v: View) => void;
  onPick: (m: string) => void;
  min?: string | undefined;
  max?: string | undefined;
  current?: string | undefined;
}) {
  const [year, setYear] = useState(yearOf(month));
  const page = Math.floor(year / 12) * 12;
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), [view]);
  const monthOff = (m: string) => (!!min && m < monthOf(min)) || (!!max && m > monthOf(max));
  if (view === "years")
    return (
      <div className="dp-my">
        <div className="dp-head">
          <button
            type="button"
            className="dp-nav"
            aria-label="Önceki 12 yıl"
            onClick={() => setYear(page - 12)}
          >
            <Chevron dir="left" />
          </button>
          <span className="dp-title" aria-live="polite">
            {page} – {page + 11}
          </span>
          <button
            type="button"
            className="dp-nav"
            aria-label="Sonraki 12 yıl"
            onClick={() => setYear(page + 12)}
          >
            <Chevron dir="right" />
          </button>
        </div>
        <div className="dp-my-grid" role="group" aria-label="Yıl seç">
          {Array.from({ length: 12 }, (_, i) => page + i).map((y) => (
            <button
              key={y}
              ref={y === year ? first : undefined}
              type="button"
              className={`dp-my-btn ${y === yearOf(month) ? "is-selected" : ""} ${current && y === yearOf(current) ? "is-today" : ""}`}
              aria-pressed={y === yearOf(month)}
              onClick={() => (setYear(y), setView("months"))}
            >
              {y}
            </button>
          ))}
        </div>
      </div>
    );
  return (
    <div className="dp-my">
      <div className="dp-head">
        <button
          type="button"
          className="dp-nav"
          aria-label="Önceki yıl"
          onClick={() => setYear(year - 1)}
        >
          <Chevron dir="left" />
        </button>
        <button
          type="button"
          className="dp-title is-btn"
          aria-label={`${year} — yıl seç`}
          onClick={() => setView("years")}
        >
          {year}
          <Chevron dir="down" />
        </button>
        <button
          type="button"
          className="dp-nav"
          aria-label="Sonraki yıl"
          onClick={() => setYear(year + 1)}
        >
          <Chevron dir="right" />
        </button>
      </div>
      <div className="dp-my-grid" role="group" aria-label={`${year} ayları`}>
        {MONTHS_TR.map((label, i) => {
          const m = ym(year, i);
          return (
            <button
              key={m}
              ref={m === month ? first : undefined}
              type="button"
              className={`dp-my-btn ${m === month ? "is-selected" : ""} ${current && m === monthOf(current) ? "is-today" : ""}`}
              aria-label={`${label} ${year}`}
              aria-pressed={m === month}
              disabled={monthOff(m)}
              onClick={() => onPick(m)}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Chevron({ dir }: { dir: "left" | "right" | "down" | "up" }) {
  const d = {
    left: "M15 18l-6-6 6-6",
    right: "M9 18l6-6-6-6",
    down: "M6 9l6 6 6-6",
    up: "M18 15l-6-6-6 6",
  }[dir];
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={d} />
    </svg>
  );
}
function CalIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <rect x="3" y="4.5" width="18" height="16" rx="3" />
      <path d="M3 9.5h18M8 2.5v4M16 2.5v4" />
    </svg>
  );
}

const inBounds = (d: string, min?: string, max?: string) => !(min && d < min) && !(max && d > max);

/* ───────────────────────────── Tek tarih paneli ───────────────────────────── */

function SinglePanel({
  value,
  min,
  max,
  onCommit,
  onCancel,
  titleSuffix,
  autoFocus = true,
}: {
  value: string;
  min?: string | undefined;
  max?: string | undefined;
  onCommit: (v: string) => void;
  onCancel: () => void;
  titleSuffix: string;
  /** false: alan odağı korur (giriş alanına tıklama/odak ile açılış — elle yazım sürer). */
  autoFocus?: boolean;
}) {
  const today = todayIso();
  const start = clampIso(isIsoDate(value) ? value : today, min, max);
  const [pending, setPending] = useState(isIsoDate(value) ? value : "");
  const [focused, setFocused] = useState(start);
  const [month, setMonth] = useState(monthOf(start));
  const [view, setView] = useState<View>("days");
  const titleId = useId();
  const body = useRef<HTMLDivElement>(null);
  // Açılışta (yalnız bir kez) odak seçili/bugün gününe; kapanırken değer değişince odak çalınmaz.
  const firstFocus = useRef(start);
  useEffect(() => {
    if (!autoFocus) return;
    body.current
      ?.querySelector<HTMLButtonElement>(`button[data-day="${firstFocus.current}"]`)
      ?.focus();
  }, []);
  const focusDay = (d: string) => {
    setFocused(d);
    if (monthOf(d) !== month) setMonth(monthOf(d));
  };
  return (
    <div className="dp-panel" ref={body}>
      {view === "days" ? (
        <>
          <CalHeader
            month={month}
            onMonth={(m) => (
              setMonth(m),
              setFocused(
                `${m}-01` > focused || focused > addDaysIso(`${shiftMonth(m, 1)}-01`, -1)
                  ? `${m}-01`
                  : focused,
              )
            )}
            view={view}
            setView={setView}
            titleId={titleId}
          />
          <CalendarMonth
            month={month}
            focused={focused}
            today={today}
            titleId={titleId}
            dayState={(d) => ({ selected: d === pending, disabled: !inBounds(d, min, max) })}
            onFocusDay={focusDay}
            onSelect={(d, kb) => (kb ? onCommit(d) : setPending(d))}
          />
        </>
      ) : (
        <MonthYearView
          month={month}
          view={view}
          setView={setView}
          min={min}
          max={max}
          current={today}
          onPick={(m) => {
            setMonth(m);
            setFocused(
              clampIso(
                `${m}-${focused.slice(8, 10) > "28" ? "01" : focused.slice(8, 10)}`,
                min,
                max,
              ),
            );
            setView("days");
          }}
        />
      )}
      <div className="dp-foot">
        <span className="dp-summary" aria-live="polite">
          {pending ? longTr(pending) : `${titleSuffix} seçilmedi`}
        </span>
        <div className="dp-actions">
          <button
            type="button"
            className="dp-link"
            disabled={!inBounds(today, min, max)}
            onClick={() => (setPending(today), focusDay(today), setView("days"))}
          >
            Bugün
          </button>
          <button type="button" className="dp-link" onClick={() => onCommit("")}>
            Temizle
          </button>
          <button type="button" className="dp-link dp-cancel" onClick={onCancel}>
            Vazgeç
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!pending}
            onClick={() => onCommit(pending)}
          >
            Onayla
          </button>
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────────── Ortak alan iskeleti ───────────────────────────── */

function useTypedDate(value: string, onChange: (v: string) => void) {
  const [text, setText] = useState(formatTr(value));
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setText(formatTr(value));
  }, [value]);
  return {
    text,
    onChange: (raw: string) => {
      editing.current = true;
      setText(raw);
      if (!raw.trim()) return onChange("");
      const iso = parseTypedDate(raw);
      if (iso && iso !== value) onChange(iso);
    },
    onBlur: () => {
      editing.current = false;
      const iso = parseTypedDate(text);
      setText(iso ? formatTr(iso) : text.trim() ? formatTr(value) : "");
    },
  };
}

type FieldBase = {
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
  required?: boolean | undefined;
  disabled?: boolean | undefined;
  min?: string | undefined;
  max?: string | undefined;
};

/* ───────────────────────────── Açılma davranışı (ortak) ───────────────────────────── */

/**
 * Alanın tamamı tek açılma bölgesi:
 * - Girişe tıklama/dokunma veya odaklanma paneli açar; odak GİRİŞTE kalır (elle yazım, imleç bozulmaz).
 * - İkon, ↓ / Alt+↓ / F4 paneli açar ve odağı takvime taşır (açıksa yalnız odağı taşır; kapatmaz).
 * - Esc, dışarı tıklama, odağın alandan/panelden çıkması (Tab) kapatır. Onay/Vazgeç sonrası odak girişe
 *   döner ama paneli yeniden açmaz.
 * - Mobilde giriş salt okunur (klavye açılmaz): dokunma alt paneli açar; elle yazım alt paneldeki alanla yapılır.
 */
type OpenMode = null | "input" | "grid";
function useOpener(mobile: boolean) {
  const [mode, setMode] = useState<OpenMode>(null);
  const suppressFocusOpen = useRef(false);
  const pointerInside = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const close = useCallback((restore: boolean) => {
    setMode(null);
    if (restore && inputRef.current) {
      suppressFocusOpen.current = true; // odak geri gelince yeniden açılmasın
      inputRef.current.focus();
      setTimeout(() => (suppressFocusOpen.current = false), 0);
    }
  }, []);
  const openFromField = () => setMode((m) => m ?? (mobile ? "grid" : "input"));
  return {
    mode,
    open: mode !== null,
    setMode,
    close,
    pointerInside,
    inputRef,
    inputProps: {
      onFocus: () => {
        if (!suppressFocusOpen.current) openFromField();
      },
      // Odaktayken (panel kapalı) yeniden tıklama da açar.
      onMouseDown: () => {
        if (document.activeElement === inputRef.current) openFromField();
      },
      readOnly: mobile || undefined,
    },
    /** İkon: kapalıysa aç + takvime odak; açıksa yalnız takvime odak (çift aç/kapa yok). */
    triggerProps: {
      // Girişten odak kaçmasın diye fare basışı engellenir; tıklama yine çalışır.
      onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
      onClick: () => setMode("grid"),
    },
    /**
     * Panel açık, odak girişteyken Tab: paneli kapatıp tarayıcının sonraki alana geçmesine izin ver
     * (formda Tab ile ilerleyen kullanıcı panelin düğmelerinde dolaşmasın; takvime ↓ ile girilir).
     */
    tabOut: (e: KeyboardEvent) => {
      if (e.key !== "Tab" || e.shiftKey || mode !== "input") return;
      flushSync(() => setMode(null)); // varsayılan Tab işlemeden önce panel inert olsun
    },
    /** Odak alan + panel bütününden çıkınca kapat (ör. Tab ile sonraki alana geçiş). */
    onBlurWithin: (e: React.FocusEvent) => {
      const host = e.currentTarget as Node; // zamanlayıcıdan sonra React olayı boşalır; önce sakla
      const next = e.relatedTarget as Node | null;
      if (next && host.contains(next)) return;
      if (pointerInside.current) return;
      // İlişkili hedef yoksa (Safari düğme tıklaması/pencere değişimi) bir tur bekleyip bak.
      setTimeout(() => {
        if (pointerInside.current) return;
        if (document.activeElement && host.contains(document.activeElement)) return;
        setMode(null);
      }, 0);
    },
  };
}

/* ───────────────────────────── DateField ───────────────────────────── */

/** Tek tarih alanı. value/onChange: "YYYY-MM-DD" veya "" (yerel date input ile aynı). */
export function DateField({
  value,
  onChange,
  label,
  error,
  hint,
  required,
  disabled,
  min,
  max,
  onPick,
}: FieldBase & {
  value: string;
  onChange: (v: string) => void;
  /** Yalnız takvimden seçim onaylanınca (elle yazımda çağrılmaz). */
  onPick?: (v: string) => void;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const mobile = useMedia(MOBILE);
  const o = useOpener(mobile);
  const t = useTypedDate(value, onChange);
  const tm = useTypedDate(value, onChange); // mobil alt paneldeki elle yazım alanı
  const popId = useId();
  const manualId = useId();
  return (
    <Field label={label} error={error} hint={hint} required={required ?? false}>
      {(p) => (
        <div
          className={`dp-control ${o.open ? "is-open" : ""} ${disabled ? "is-disabled" : ""}`}
          ref={anchor}
          onBlur={o.onBlurWithin}
        >
          <input
            {...p}
            ref={o.inputRef}
            type="text"
            role="combobox"
            aria-haspopup="dialog"
            aria-expanded={o.open}
            aria-controls={o.open ? popId : undefined}
            aria-autocomplete="none"
            inputMode={mobile ? "none" : "numeric"}
            autoComplete="off"
            placeholder="GG.AA.YYYY"
            required={required}
            disabled={disabled}
            value={t.text}
            {...o.inputProps}
            onChange={(e) => t.onChange(e.target.value)}
            onBlur={t.onBlur}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "F4") {
                e.preventDefault();
                o.setMode("grid");
              }
              if (e.key === "Escape" && o.open) {
                e.preventDefault();
                e.stopPropagation();
                o.close(false);
              }
              if (e.key === "Enter" && o.open) {
                e.preventDefault(); // yazılan tarih zaten iletildi; paneli kapat (form gönderilmesin)
                o.close(false);
              }
              o.tabOut(e);
            }}
          />
          <button
            type="button"
            className="dp-trigger"
            aria-label={`Takvimi aç — ${label}`}
            aria-haspopup="dialog"
            aria-expanded={o.open}
            disabled={disabled}
            tabIndex={-1}
            {...o.triggerProps}
          >
            <CalIcon />
          </button>
          <Popover
            open={o.open}
            anchor={anchor}
            onClose={o.close}
            label={`${label} — tarih seç`}
            id={popId}
            pointerInside={o.pointerInside}
            manual={
              <div className="field">
                <label htmlFor={manualId}>Elle yazın</label>
                <input
                  id={manualId}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="GG.AA.YYYY"
                  value={tm.text}
                  onChange={(e) => {
                    tm.onChange(e.target.value);
                    // Takvim yazılan tarihi izlesin; odak elle yazım alanında kalsın (otomatik odak yok).
                    o.setMode("input");
                  }}
                  onBlur={tm.onBlur}
                />
              </div>
            }
          >
            <SinglePanel
              // Girişten açıkken yazılan tarih takvime anında yansısın (yeniden kurulur, odak girişte kalır).
              key={o.mode === "grid" ? "grid" : `in-${value}`}
              autoFocus={o.mode === "grid"}
              value={value}
              min={min}
              max={max}
              titleSuffix={label}
              onCancel={() => o.close(true)}
              onCommit={(v) => {
                if (v !== value) onChange(v);
                o.close(true);
                if (v) onPick?.(v);
              }}
            />
          </Popover>
        </div>
      )}
    </Field>
  );
}

/* ───────────────────────────── DateTimeField ───────────────────────────── */

/**
 * Tarih + saat. value/onChange: "YYYY-MM-DDTHH:mm" veya "" — yerel datetime-local ile aynı:
 * yalnız tarih VE saat girilince değer üretilir; biri eksikse alan TAMAMLANMAMIŞ sayılır, "" iletilir
 * (saat varsayılanı yok) ve onIncomplete(true) bildirilir. Üst bileşen bu durumda gönderimi engeller.
 */
export function DateTimeField({
  value,
  onChange,
  onIncomplete,
  label,
  error,
  hint,
  required,
  disabled,
  min,
  max,
}: FieldBase & {
  value: string;
  onChange: (v: string) => void;
  onIncomplete?: (incomplete: boolean) => void;
}) {
  const init = splitDateTime(value);
  const [date, setDate] = useState(init.date);
  const [timeText, setTimeText] = useState(init.time);
  const [incomplete, setIncomplete] = useState(false);
  // Bizim ilettiğimiz son değer: dış değişiklikleri (yeniden yükleme/sıfırlama) ayırt etmek için.
  const emitted = useRef(value);
  useEffect(() => {
    if (value === emitted.current) return;
    const v = splitDateTime(value);
    emitted.current = value;
    setDate(v.date);
    setTimeText(v.time);
    setIncomplete(false);
  }, [value]);
  const notify = useRef(onIncomplete);
  notify.current = onIncomplete;
  useEffect(() => notify.current?.(incomplete), [incomplete]);
  const timeRef = useRef<HTMLInputElement>(null);
  const emit = (d: string, tText: string) => {
    const t = parseTypedTime(tText);
    const out = d && t ? `${d}T${t}` : "";
    setIncomplete(!!d && !t);
    emitted.current = out;
    if (out !== value) onChange(out);
  };
  const timeId = useId();
  const missing = incomplete
    ? timeText.trim()
      ? "Saat geçersiz (SS:DD, ör. 14:30)."
      : "Saat girilmedi; tarih ve saat birlikte gerekli."
    : undefined;
  return (
    <div className="dp-datetime">
      <DateField
        label={label}
        value={date}
        error={error ?? missing}
        hint={hint}
        required={required}
        disabled={disabled}
        min={min}
        max={max}
        onChange={(d) => {
          setDate(d);
          emit(d, timeText);
        }}
        onPick={() => {
          // Takvimden tarih seçilip saat boşsa saate geç (tamamlanmamış alanı doldurmaya yönlendir).
          // Elle yazımda odak girişte kalır: yazım/düzeltme kesilmez.
          if (!parseTypedTime(timeText)) setTimeout(() => timeRef.current?.focus(), 0);
        }}
      />
      <div className={`field dp-time ${incomplete ? "field-error" : ""}`}>
        <label htmlFor={timeId}>Saat</label>
        <input
          ref={timeRef}
          id={timeId}
          type="text"
          inputMode="numeric"
          placeholder="SS:DD"
          aria-label={`${label} — saat`}
          aria-invalid={incomplete || undefined}
          aria-required={date ? true : undefined}
          disabled={disabled || !date}
          value={timeText}
          maxLength={5}
          onChange={(e) => {
            setTimeText(e.target.value);
            emit(date, e.target.value);
          }}
          onBlur={() => {
            const t = parseTypedTime(timeText);
            if (t) setTimeText(t);
          }}
        />
      </div>
    </div>
  );
}

/* ───────────────────────────── Aralık ───────────────────────────── */

export type RangeUnit = "checkout" | "inclusive-nights" | "days";

function spanText(r: DateRange, unit: RangeUnit) {
  if (!isIsoDate(r.from) || !isIsoDate(r.to)) return "";
  const n = diffDays(r.from, r.to) + (unit === "checkout" ? 0 : 1);
  return unit === "days" ? `${n} gün` : `${n} gece`;
}

function RangePanel({
  value,
  min,
  max,
  minSpan,
  unit,
  presets,
  months,
  onCommit,
  onCancel,
  startPhase,
  autoFocus = true,
  overlay,
}: {
  value: DateRange;
  min?: string | undefined;
  max?: string | undefined;
  minSpan: number;
  unit: RangeUnit;
  presets: RangePreset[];
  months: 1 | 2;
  onCommit: (r: DateRange) => void;
  onCancel: () => void;
  startPhase: "from" | "to";
  autoFocus?: boolean;
  overlay?: CalendarOverlay | undefined;
}) {
  const today = todayIso();
  const init = clampIso(isIsoDate(value.from) ? value.from : today, min, max);
  // Bilgi satırındaki gün: son üzerine gelinen, dokunulan ya da klavyeyle odaklanan gün.
  const [infoDay, setInfoDay] = useState<string | null>(null);
  const [r, setR] = useState<DateRange>({
    from: isIsoDate(value.from) ? value.from : "",
    to: isIsoDate(value.to) ? value.to : "",
  });
  const [phase, setPhase] = useState<"from" | "to">(r.from ? startPhase : "from");
  const [hover, setHover] = useState<string | null>(null);
  const [focused, setFocused] = useState(phase === "to" && r.to ? r.to : init);
  const [month, setMonth] = useState(monthOf(phase === "to" && r.to ? r.to : init));
  const [view, setView] = useState<View>("days");
  const t1 = useId();
  const t2 = useId();
  const body = useRef<HTMLDivElement>(null);
  // Açılışta odak başlangıç gününe (ilk değer; sonraki değişimleri aşağıdaki etki izler).
  const firstFocus = useRef(focused);
  useEffect(() => {
    if (!autoFocus) return;
    body.current
      ?.querySelector<HTMLButtonElement>(`button[data-day="${firstFocus.current}"]`)
      ?.focus();
  }, []);
  const visible = months === 2 ? [month, shiftMonth(month, 1)] : [month];
  // Panel kendi içinde kaydığında sabit üst (açıklama/bilgi) ve alt (düğmeler) alanlar odaklanan günü
  // örtmesin: kaydırma kabına bu yükseklikleri bildir (tarayıcı odağı aradaki görünür alana getirir).
  useLayoutEffect(() => {
    const b = body.current;
    const pop = b?.closest<HTMLElement>(".dp-pop");
    if (!b || !pop) return;
    const head = b.querySelector<HTMLElement>(".dp-ovhead");
    const foot = b.querySelector<HTMLElement>(".dp-foot");
    pop.style.scrollPaddingTop = head ? `${head.offsetHeight + 4}px` : "";
    pop.style.scrollPaddingBottom = foot ? `${foot.offsetHeight + 4}px` : "";
  });
  // Klavyeyle ay sınırı geçilince (iki ay görünümünde diğer ızgara) odağı yeni güne taşı.
  useEffect(() => {
    const b = body.current;
    if (!b || !(document.activeElement as HTMLElement | null)?.dataset?.["day"]) return;
    b.querySelector<HTMLButtonElement>(`button[data-day="${focused}"]`)?.focus();
  }, [focused, month]);
  const focusDay = (d: string) => {
    setFocused(d);
    if (overlay) setInfoDay(d);
    if (!visible.includes(monthOf(d)))
      setMonth(
        months === 2 && monthOf(d) < month
          ? monthOf(d)
          : months === 2 && monthOf(d) > (visible[1] ?? month)
            ? shiftMonth(monthOf(d), -1)
            : monthOf(d),
      );
  };
  const endPreview = phase === "to" && r.from && hover && hover >= r.from ? hover : null;
  const lo = r.from;
  const hi = r.to || endPreview || "";
  const state = (d: string): DayState => {
    let disabled = !inBounds(d, min, max);
    // Bitiş seçilirken en az gece kuralı (ör. çıkış girişten en az 1 gün sonra).
    if (phase === "to" && r.from && d > r.from && diffDays(r.from, d) < minSpan) disabled = true;
    if (!disabled && overlay?.disabledDay?.(d, { phase, from: r.from })) disabled = true;
    return {
      rangeStart: !!lo && d === lo,
      rangeEnd: !!hi && d === hi,
      inRange: !!lo && !!hi && d > lo && d < hi,
      disabled,
    };
  };
  const pick = (d: string) => {
    if (phase === "from" || !r.from || d < r.from) {
      setR({ from: d, to: "" });
      setPhase("to");
      return;
    }
    if (diffDays(r.from, d) < minSpan) return;
    setR({ from: r.from, to: d });
    setPhase("from");
  };
  const ready = isIsoDate(r.from) && isIsoDate(r.to) && diffDays(r.from, r.to) >= minSpan;
  const phaseRow = (
    <div className="dp-phase" aria-live="polite">
      <span className={phase === "from" ? "is-on" : ""}>
        Başlangıç: {r.from ? shortTr(r.from, true) : "—"}
      </span>
      <Icon name="arrow-right" size={14} />
      <span className={phase === "to" ? "is-on" : ""}>
        Bitiş: {r.to ? shortTr(r.to, true) : "—"}
      </span>
    </div>
  );
  return (
    <div
      className={`dp-panel dp-range-panel ${months === 2 ? "is-two" : ""}${overlay ? " has-overlay" : ""}`}
      ref={body}
    >
      {presets.length ? (
        <div className="dp-presets" role="group" aria-label="Hızlı seçim">
          {presets.map((p) => {
            const pr = p.range(today);
            const on = pr.from === r.from && pr.to === r.to;
            return (
              <button
                key={p.label}
                type="button"
                className={`dp-preset ${on ? "is-on" : ""}`}
                aria-pressed={on}
                onClick={() => {
                  setR(pr);
                  setPhase("from");
                  setMonth(monthOf(pr.from));
                  setFocused(pr.from);
                }}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      ) : null}
      <div className="dp-range-main">
        {overlay ? (
          // Katmanlı görünüm: renk açıklaması ve gün bilgisi üstte (panel kaydırılsa da görünür kalır).
          <div className="dp-ovhead">
            <div className="dp-top">
              {phaseRow}
              {overlay.legend ? (
                <ul className="dp-legend" aria-label="Renklerin anlamı">
                  {overlay.legend}
                </ul>
              ) : null}
            </div>
            {view === "days" ? (
              <p className="dp-info">
                {infoDay && overlay.describe ? overlay.describe(infoDay) : overlay.idle}
              </p>
            ) : null}
          </div>
        ) : (
          phaseRow
        )}
        {view === "days" ? (
          <div className="dp-months">
            {visible.map((m, i) => (
              <div className="dp-month" key={m}>
                <CalHeader
                  month={m}
                  onMonth={(nm) => setMonth(i === 0 ? nm : shiftMonth(nm, -1))}
                  view={view}
                  setView={setView}
                  titleId={i === 0 ? t1 : t2}
                  second={i === 1}
                  hideNext={months === 2 && i === 0}
                  hidePrev={i === 1}
                />
                <CalendarMonth
                  month={m}
                  focused={
                    visible.includes(monthOf(focused)) && monthOf(focused) === m
                      ? focused
                      : `${m}-01`
                  }
                  today={today}
                  titleId={i === 0 ? t1 : t2}
                  showOutside={months === 1}
                  dayState={state}
                  onFocusDay={focusDay}
                  onHover={(d) => {
                    setHover(d);
                    if (d && overlay) setInfoDay(d);
                  }}
                  onSelect={pick}
                  decorate={overlay?.decorate}
                />
              </div>
            ))}
          </div>
        ) : (
          <MonthYearView
            month={month}
            view={view}
            setView={setView}
            min={min}
            max={max}
            current={today}
            onPick={(m) => (setMonth(m), setFocused(`${m}-01`), setView("days"))}
          />
        )}
        <div className="dp-foot">
          <span className="dp-summary" aria-live="polite">
            {r.from && r.to
              ? `${shortTr(r.from, r.from.slice(0, 4) !== r.to.slice(0, 4))} – ${shortTr(r.to, true)} · ${spanText(r, unit)}`
              : r.from
                ? "Bitiş tarihini seçin"
                : "Başlangıç tarihini seçin"}
          </span>
          <div className="dp-actions">
            <button
              type="button"
              className="dp-link"
              onClick={() => (setMonth(monthOf(today)), setFocused(today), setView("days"))}
            >
              Bugün
            </button>
            <button
              type="button"
              className="dp-link"
              onClick={() => onCommit({ from: "", to: "" })}
            >
              Temizle
            </button>
            <button type="button" className="dp-link dp-cancel" onClick={onCancel}>
              Vazgeç
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!ready}
              onClick={() => onCommit(r)}
            >
              Onayla
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Tarih aralığı: iki yazılabilir alan + ortak takvim paneli (masaüstü 2 ay, mobil 1 ay) ve hızlı seçimler.
 * Değerler bağımsız "YYYY-MM-DD" (önceki iki date input ile aynı); onChange yalnız değişen alanları taşır.
 * minSpan: bitiş − başlangıç en az kaç gün (giriş/çıkış: 1; dahil geceler/filtreler: 0).
 */
export function DateRangeField({
  from,
  to,
  onChange,
  fromLabel,
  toLabel,
  fromError,
  toError,
  required,
  disabled,
  min,
  max,
  minSpan = 0,
  unit = "days",
  presets = DEFAULT_PRESETS,
  hint,
  className,
  overlay,
}: {
  from: string;
  to: string;
  onChange: (r: DateRange) => void;
  fromLabel: string;
  toLabel: string;
  fromError?: string | undefined;
  toError?: string | undefined;
  required?: boolean | undefined;
  disabled?: boolean | undefined;
  min?: string | undefined;
  max?: string | undefined;
  minSpan?: number;
  unit?: RangeUnit;
  presets?: RangePreset[];
  hint?: string | undefined;
  className?: string | undefined;
  /** İsteğe bağlı görsel katman (ör. kayıtlı fiyat dönemleri); seçim mantığını değiştirmez. */
  overlay?: CalendarOverlay | undefined;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const mobile = useMedia(MOBILE);
  const o = useOpener(mobile);
  const toRef = useRef<HTMLInputElement | null>(null);
  const [phase, setPhase] = useState<"from" | "to">("from");
  const tf = useTypedDate(from, (v) => onChange({ from: v, to }));
  const tt = useTypedDate(to, (v) => onChange({ from, to: v }));
  const mf = useTypedDate(from, (v) => onChange({ from: v, to }));
  const mt = useTypedDate(to, (v) => onChange({ from, to: v }));
  const popId = useId();
  const mfId = useId();
  const mtId = useId();
  const order = isIsoDate(from) && isIsoDate(to) && diffDays(from, to) < minSpan;
  const span = spanText({ from, to }, unit);
  const keyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "F4") {
      e.preventDefault();
      o.setMode("grid");
    }
    if (e.key === "Escape" && o.open) {
      e.preventDefault();
      e.stopPropagation();
      o.close(false);
    }
    if (e.key === "Enter" && o.open) {
      e.preventDefault();
      o.close(false);
    }
    // Başlangıç girişinden Tab bitiş girişine gider (panel açık kalır); bitişten Tab alanı terk eder.
    if (e.currentTarget !== o.inputRef.current) o.tabOut(e);
  };
  const inputBase = (which: "from" | "to") => ({
    type: "text" as const,
    role: "combobox" as const,
    "aria-haspopup": "dialog" as const,
    "aria-expanded": o.open,
    "aria-controls": o.open ? popId : undefined,
    "aria-autocomplete": "none" as const,
    inputMode: mobile ? ("none" as const) : ("numeric" as const),
    autoComplete: "off",
    placeholder: "GG.AA.YYYY",
    required,
    disabled,
    readOnly: o.inputProps.readOnly,
    onFocus: () => {
      setPhase(which);
      o.inputProps.onFocus();
    },
    onMouseDown: (e: React.MouseEvent<HTMLInputElement>) => {
      setPhase(which);
      if (document.activeElement === e.currentTarget)
        o.setMode((m) => m ?? (mobile ? "grid" : "input"));
    },
    onKeyDown: keyDown,
  });
  return (
    <div className={`dp-range ${className ?? ""}`}>
      <div
        className={`dp-range-box ${o.open ? "is-open" : ""}`}
        ref={anchor}
        onBlur={o.onBlurWithin}
      >
        <Field label={fromLabel} error={fromError} required={required ?? false}>
          {(p) => (
            <input
              {...p}
              {...inputBase("from")}
              ref={o.inputRef}
              value={tf.text}
              onChange={(e) => tf.onChange(e.target.value)}
              onBlur={tf.onBlur}
            />
          )}
        </Field>
        <span className="dp-range-arrow" aria-hidden>
          <Icon name="arrow-right" />
        </span>
        <Field label={toLabel} error={toError} required={required ?? false}>
          {(p) => (
            <input
              {...p}
              {...inputBase("to")}
              ref={toRef}
              value={tt.text}
              onChange={(e) => tt.onChange(e.target.value)}
              onBlur={tt.onBlur}
            />
          )}
        </Field>
        <button
          type="button"
          className="dp-trigger dp-range-trigger"
          aria-label={`Takvimi aç — ${fromLabel} ve ${toLabel}${span ? `, ${span}` : ""}`}
          aria-haspopup="dialog"
          aria-expanded={o.open}
          disabled={disabled}
          tabIndex={-1}
          {...o.triggerProps}
        >
          <CalIcon />
          {span ? <span className="dp-span">{span}</span> : null}
        </button>
        <Popover
          open={o.open}
          anchor={anchor}
          onClose={o.close}
          label={`${fromLabel} – ${toLabel} seç`}
          wide
          id={popId}
          pointerInside={o.pointerInside}
          manual={
            <div className="dp-manual-pair">
              <div className="field">
                <label htmlFor={mfId}>{fromLabel}</label>
                <input
                  id={mfId}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="GG.AA.YYYY"
                  value={mf.text}
                  onChange={(e) => {
                    mf.onChange(e.target.value);
                    setPhase("from");
                    o.setMode("input");
                  }}
                  onBlur={mf.onBlur}
                />
              </div>
              <div className="field">
                <label htmlFor={mtId}>{toLabel}</label>
                <input
                  id={mtId}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="GG.AA.YYYY"
                  value={mt.text}
                  onChange={(e) => {
                    mt.onChange(e.target.value);
                    setPhase("to");
                    o.setMode("input");
                  }}
                  onBlur={mt.onBlur}
                />
              </div>
            </div>
          }
        >
          <RangePanel
            // Girişten açıkken yazılan tarihler takvime anında yansısın (odak girişte kalır).
            key={o.mode === "grid" ? `grid-${phase}` : `in-${from}-${to}-${phase}`}
            autoFocus={o.mode === "grid"}
            value={{ from, to }}
            min={min}
            max={max}
            minSpan={minSpan}
            unit={unit}
            presets={presets}
            months={mobile ? 1 : 2}
            startPhase={phase}
            overlay={overlay}
            onCancel={() => o.close(true)}
            onCommit={(r) => {
              if (r.from !== from || r.to !== to) onChange(r);
              o.close(true);
            }}
          />
        </Popover>
      </div>
      {order ? (
        <p className="field-msg" role="alert">
          {minSpan > 0
            ? `${toLabel}, ${fromLabel.toLocaleLowerCase("tr")} tarihinden en az ${minSpan} gün sonra olmalı.`
            : `${fromLabel}, ${toLabel.toLocaleLowerCase("tr")} tarihinden sonra olamaz.`}
        </p>
      ) : hint ? (
        <p className="field-hint">{hint}</p>
      ) : null}
    </div>
  );
}

/* ───────────────────────────── Ay seçici (ana takvim) ───────────────────────────── */

/** "YYYY-MM" değeri için ay/yıl hızlı seçimi (takvim başlığı). */
export function MonthPicker({
  month,
  onChange,
  className,
  label,
}: {
  month: string;
  onChange: (m: string) => void;
  className?: string;
  /** Düğme metni (verilmezse ay ve yıl). Erişilebilir ad her zaman seçili ayı söyler. */
  label?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const [view, setView] = useState<View>("months");
  const close = useCallback((restore: boolean) => {
    setOpen(false);
    setView("months");
    if (restore) anchor.current?.focus();
  }, []);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={`dp-month-btn ${className ?? ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${monthTitle(month)} — ay ve yıl seç`}
        onClick={() => setOpen((o) => !o)}
      >
        {label ?? monthTitle(month)}
        <Chevron dir={open ? "up" : "down"} />
      </button>
      <Popover open={open} anchor={anchor} onClose={close} label="Ay ve yıl seç">
        <div className="dp-panel">
          <MonthYearView
            month={month}
            view={view === "years" ? "years" : "months"}
            setView={setView}
            current={todayIso()}
            onPick={(m) => (onChange(m), close(true))}
          />
          <div className="dp-foot">
            <span />
            <div className="dp-actions">
              <button
                type="button"
                className="dp-link"
                onClick={() => (onChange(monthOf(todayIso())), close(true))}
              >
                Bu ay
              </button>
            </div>
          </div>
        </div>
      </Popover>
    </>
  );
}
