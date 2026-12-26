import {
  addDays,
  addMonths,
  compareDates,
  startOfMonth,
  type CalendarDate,
  type StayCalendar,
} from "@villa/domain";
import { useEffect, useMemo, useRef, type KeyboardEvent } from "react";
import { localeTag, t } from "../../lib/i18n.ts";
import {
  monthGrid,
  monthStates,
  type DayState,
  type Selection,
  type WebCalendar,
} from "./model.ts";
import { Icon } from "../Icon.tsx";

/**
 * Erişilebilir tarih seçici (WAI-ARIA "date picker grid" deseni):
 * - Her ay bir `role="grid"`; günler düğme, gezinen tek gün `tabIndex=0` (roving tabindex).
 * - Oklar ±1 gün / ±1 hafta, Home/End hafta başı/sonu, PageUp/PageDown ±1 ay, Enter/Space seçer.
 * - Seçilemeyen gün odaklanabilir kalır (`aria-disabled`), nedeni ekran okuyucuya okunur.
 * - Durum yalnız renkle verilmez: dolu gün üstü çizili, seçili günler kalın ve işaretli. Dolu dönem sınırları
 *   çapraz bölünür (sol üst sabah çıkışı, sağ alt öğleden sonra girişi); anlamı gün adında okunur.
 * - Onay bekleyen talep (sarı) takvimi kapatmaz: gün seçilebilir kalır, adında "onay bekleyen talep" okunur.
 */
interface Props {
  locale: string;
  cal: StayCalendar | WebCalendar;
  selection: Selection;
  /** Görünen ilk ay (ayın 1'i). */
  month: CalendarDate;
  months: number;
  lastMonth: CalendarDate;
  focus: CalendarDate;
  onFocus: (day: CalendarDate) => void;
  onMonth: (month: CalendarDate) => void;
  onSelect: (day: CalendarDate) => void;
  /** Gecelik fiyat (gün altına yazılır; bilgi amaçlı). Yoksa gösterilmez. */
  priceOf?: ((day: CalendarDate) => string | null) | undefined;
  /** İndirimli gecenin eski fiyatı (üstü çizili yazılır; gün adında "indirimli" okunur). */
  oldPriceOf?: ((day: CalendarDate) => string | null) | undefined;
  /** Gösterge (lejant) gizlensin mi (açılır pencere kendi göstergesini çizer). */
  hideLegend?: boolean | undefined;
  /** Ay başlığının düzeyi (sayfadaki başlık sırasına göre; varsayılan h3). */
  titleTag?: "h2" | "h3" | undefined;
}

const WEEK_START = Date.UTC(2024, 0, 1); // pazartesi

function toDate(day: CalendarDate): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
}

export function Calendar(props: Props) {
  const { locale, cal, selection, month, months, lastMonth, focus, onFocus, onMonth, onSelect } =
    props;
  const { priceOf, oldPriceOf, hideLegend } = props;
  const Title = props.titleTag ?? "h3";
  const L = t(locale);
  const tag = localeTag(locale);
  const grids = useRef<HTMLDivElement>(null);
  const focusRequested = useRef(false);

  const visible = useMemo(
    () => Array.from({ length: months }, (_, i) => addMonths(month, i)),
    [month, months],
  );
  const states = useMemo(() => {
    const map = new Map<CalendarDate, DayState>();
    for (const m of visible) for (const s of monthStates(m, cal, selection)) map.set(s.date, s);
    return map;
  }, [visible, cal, selection]);

  const fmtMonth = new Intl.DateTimeFormat(tag, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const fmtDay = new Intl.DateTimeFormat(tag, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const fmtWeekday = new Intl.DateTimeFormat(tag, { weekday: "short", timeZone: "UTC" });
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    fmtWeekday.format(new Date(WEEK_START + i * 86_400_000)),
  );

  // Klavyeyle gezinirken odak yeni güne taşınır (yalnız kullanıcı gezindiyse; ilk açılışta sayfa kaymasın).
  useEffect(() => {
    if (!focusRequested.current) return;
    focusRequested.current = false;
    grids.current?.querySelector<HTMLButtonElement>(`button[data-day="${focus}"]`)?.focus();
  }, [focus, month]);

  const firstVisible = startOfMonth(month);
  const lastVisible = addDays(addMonths(visible.at(-1) ?? month, 1), -1);
  const canPrev = compareDates(firstVisible, startOfMonth(cal.today)) > 0;
  const canNext = compareDates(visible.at(-1) ?? month, lastMonth) < 0;

  function move(to: CalendarDate) {
    const min = cal.today;
    const max = addDays(addMonths(lastMonth, 1), -1);
    const target = compareDates(to, min) < 0 ? min : compareDates(to, max) > 0 ? max : to;
    focusRequested.current = true;
    if (compareDates(target, firstVisible) < 0) onMonth(startOfMonth(target));
    else if (compareDates(target, lastVisible) > 0)
      onMonth(addMonths(startOfMonth(target), -(months - 1)));
    onFocus(target);
  }

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, day: CalendarDate) {
    const weekday = (toDate(day).getUTCDay() + 6) % 7;
    const keys: Record<string, () => CalendarDate> = {
      ArrowLeft: () => addDays(day, -1),
      ArrowRight: () => addDays(day, 1),
      ArrowUp: () => addDays(day, -7),
      ArrowDown: () => addDays(day, 7),
      Home: () => addDays(day, -weekday),
      End: () => addDays(day, 6 - weekday),
      PageUp: () => addMonths(day, -1),
      PageDown: () => addMonths(day, 1),
    };
    const next = keys[e.key];
    if (next) {
      e.preventDefault();
      move(next());
    }
  }

  const problemText = (s: DayState) => {
    if (s.kind === "past" || s.kind === "check-out") return null;
    // Çıkış seçerken bir sonraki konaklamanın giriş günü geçerli çıkıştır (gecesi dolu olsa da).
    if (s.night === "booked") return s.selectable ? L.dayCheckOutPossible : L.dayBooked;
    if (s.night === "unpriced" || s.problem === "UNPRICED") return L.dayNoPrice;
    if (!s.selectable)
      return selection.checkIn && !selection.checkOut ? L.dayNotCheckOut : L.dayNotCheckIn;
    return L.dayAvailable;
  };
  /** Çapraz günün anlamı dolu yarılara göre; yalnız bekleyen talep sınırıysa "onay bekleyen talep". */
  const splitText = (s: DayState) => {
    if (!s.split) return null;
    const am = s.am === "booked";
    const pm = s.pm === "booked";
    if (am && pm) return L.daySplitBoth;
    if (am) return L.daySplitOut;
    if (pm) return L.daySplitIn;
    return L.dayPending;
  };
  const roleText = (s: DayState) =>
    s.kind === "check-in"
      ? L.dayCheckIn
      : s.kind === "check-out"
        ? L.dayCheckOut
        : s.kind === "in-range"
          ? L.dayInRange
          : null;

  return (
    <div className="cal">
      <div className="cal-nav">
        <button
          type="button"
          className="cal-arrow"
          onClick={() => onMonth(addMonths(month, -1))}
          disabled={!canPrev}
          aria-label={L.prevMonth}
        >
          <Icon name="chevron-left" size={18} />
        </button>
        <button
          type="button"
          className="cal-arrow"
          onClick={() => onMonth(addMonths(month, 1))}
          disabled={!canNext}
          aria-label={L.nextMonth}
        >
          <Icon name="chevron-right" size={18} />
        </button>
      </div>
      <div className="cal-months" ref={grids}>
        {visible.map((m) => {
          const id = `cal-${m}`;
          return (
            <div className="cal-month" key={m}>
              <Title id={id} className="cal-title">
                {fmtMonth.format(toDate(m))}
              </Title>
              <table role="grid" aria-labelledby={id} className="cal-grid">
                <thead>
                  <tr>
                    {weekdays.map((w) => (
                      <th key={w} scope="col" abbr={w}>
                        {w}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {monthGrid(m).map((week, wi) => (
                    <tr key={wi}>
                      {week.map((day, di) => {
                        if (!day) return <td key={di} role="gridcell" aria-hidden="true" />;
                        const s = states.get(day);
                        if (!s) return <td key={di} role="gridcell" />;
                        const selected = s.kind === "check-in" || s.kind === "check-out";
                        // Seçim görünümü öndedir: seçili gün ve aralık içi çapraz çizilmez (anlamı adında kalır).
                        const split =
                          s.split && !selected && s.kind !== "in-range" ? s.split : null;
                        const pendingHalf = split && (s.am === "pending" || s.pm === "pending");
                        const oldPrice =
                          !s.closedNight && s.kind !== "past" ? (oldPriceOf?.(day) ?? null) : null;
                        const label = [
                          fmtDay.format(toDate(day)),
                          roleText(s),
                          s.split ? splitText(s) : null,
                          s.pending && splitText(s) !== L.dayPending ? L.dayPending : null,
                          s.split && s.pm === "booked" ? null : problemText(s),
                          oldPrice ? L.dayDeal : null,
                        ]
                          .filter(Boolean)
                          .join(", ");
                        return (
                          <td
                            key={di}
                            role="gridcell"
                            aria-selected={selected || s.kind === "in-range"}
                          >
                            <button
                              type="button"
                              data-day={day}
                              className={`cal-day ${s.kind}${s.night ? ` night-${s.night}` : ""}${s.pending && !split ? " night-pending" : ""}${split ? ` split-${split}` : ""}${pendingHalf && s.am === "pending" ? " am-pending" : ""}${pendingHalf && s.pm === "pending" ? " pm-pending" : ""}${day === cal.today ? " today" : ""}${oldPrice ? " is-deal" : ""}`}
                              title={split ? (splitText(s) ?? undefined) : undefined}
                              tabIndex={day === focus ? 0 : -1}
                              aria-label={label}
                              aria-disabled={!s.selectable || undefined}
                              aria-pressed={selected}
                              onClick={() => {
                                onFocus(day);
                                onSelect(day);
                              }}
                              onKeyDown={(e) => onKeyDown(e, day)}
                            >
                              <span className="cal-num">{Number(day.slice(8))}</span>
                              {oldPrice ? (
                                <s className="cal-old" aria-hidden="true">
                                  {oldPrice}
                                </s>
                              ) : null}
                              {priceOf && s.kind !== "past" && !s.closedNight ? (
                                <span className="cal-price" aria-hidden="true">
                                  {priceOf(day)}
                                </span>
                              ) : null}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>
      {/* Ekran okuyucu her günün durumunu adında duyar; gösterge yalnız görsel. */}
      <ul className="cal-legend" aria-hidden="true" hidden={hideLegend}>
        <li>
          <span className="swatch available" /> {L.legendAvailable}
        </li>
        {cal.blocks.length ? (
          <li>
            <span className="swatch night-booked" /> {L.legendBooked}
          </li>
        ) : null}
        {cal.blocks.length ? (
          <>
            <li>
              <span className="swatch split-out" /> {L.legendSplitOut}
            </li>
            <li>
              <span className="swatch split-in" /> {L.legendSplitIn}
            </li>
          </>
        ) : null}
        {"pending" in cal && cal.pending.length ? (
          <li>
            <span className="swatch night-pending" /> {L.legendPending}
          </li>
        ) : null}
        {cal.unpriced.length ? (
          <li>
            <span className="swatch night-unpriced" /> {L.legendNoPrice}
          </li>
        ) : null}
        <li>
          <span className="swatch selected" /> {L.legendSelected}
        </li>
      </ul>
    </div>
  );
}
