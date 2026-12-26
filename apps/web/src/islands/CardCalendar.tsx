import { addDays, compareDates, startOfMonth, type CalendarDate } from "@villa/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Availability, Quote } from "../lib/api.ts";
import { fill, formatShortDate, t } from "../lib/i18n.ts";
import { Calendar } from "./booking/Calendar.tsx";
import { problemMessage } from "./booking/messages.ts";
import { initialSelection, selectDay, toStayCalendar, type Selection } from "./booking/model.ts";
import { Icon } from "./Icon.tsx";
import { useCurrency } from "./useCurrency.ts";

/**
 * VİLLA KARTINDAN AÇILAN TAKVİM. Villa sayfasındaki takvimle aynı veri ve kurallar; seçilen tarihler villa
 * sayfasına taşınır, talep orada tamamlanır. Yalnız takvim düğmesine basılınca yüklenir (Layout.astro).
 */
interface Props {
  locale: string;
  villaId: string;
  title: string;
  /** Villa sayfası (aramadan geliyorsa tarih/kişi sorgusuyla). */
  href: string;
  onClosed: () => void;
}

const API = "/api/public/v1";

export function CardCalendar({ locale, villaId, title, href, onClosed }: Props) {
  const L = t(locale);
  const { money } = useCurrency(locale);
  const target = useMemo(() => new URL(href, window.location.href), [href]);
  const guests = Math.max(1, Number(target.searchParams.get("guests")) || 2);
  const dialog = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<Availability | null>(null);
  const [failed, setFailed] = useState(false);
  const [selection, setSelection] = useState<Selection>(() =>
    initialSelection(target.searchParams.get("checkIn"), target.searchParams.get("checkOut")),
  );
  const [hint, setHint] = useState<string | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [months, setMonths] = useState(() => (window.innerWidth >= 860 ? 2 : 1));
  const [month, setMonth] = useState<CalendarDate | null>(null);
  const [focus, setFocus] = useState<CalendarDate | null>(null);

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) {
      if (typeof d.showModal === "function") d.showModal();
      else d.setAttribute("open", "");
    }
    document.documentElement.classList.add("lb-open");
    const resize = () => setMonths(window.innerWidth >= 860 ? 2 : 1);
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
      document.documentElement.classList.remove("lb-open");
    };
  }, []);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const res = await fetch(`${API}/villas/${villaId}/availability`, {
        headers: { accept: "application/json" },
      });
      if (!res.ok) throw new Error(String(res.status));
      setData((await res.json()) as Availability);
    } catch {
      setFailed(true);
    }
  }, [villaId]);
  useEffect(() => {
    void load();
  }, [load]);

  const cal = useMemo(() => (data ? toStayCalendar(data) : null), [data]);
  useEffect(() => {
    if (!cal || month) return;
    const start =
      selection.checkIn && compareDates(selection.checkIn, cal.today) >= 0
        ? selection.checkIn
        : cal.today;
    setMonth(startOfMonth(start));
    setFocus(start);
  }, [cal, month, selection.checkIn]);

  const nightly = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of data?.nightly ?? [])
      for (
        let d = r.checkIn as CalendarDate;
        compareDates(d, r.checkOut as CalendarDate) < 0;
        d = addDays(d, 1)
      )
        map.set(d, r.nightlyMinor);
    return map;
  }, [data]);
  const priceOf = useCallback(
    (day: CalendarDate) => {
      const v = nightly.get(day);
      return v === undefined ? null : money(v);
    },
    [nightly, money],
  );
  const minNightly = nightly.size ? Math.min(...nightly.values()) : null;

  // Toplam yalnız sunucudan gelir (tarayıcı tutar hesaplamaz); alınamazsa villa sayfasında gösterilir.
  const { checkIn, checkOut } = selection;
  useEffect(() => {
    setQuote(null);
    if (!checkIn || !checkOut) return;
    const stop = new AbortController();
    fetch(`${API}/quote`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ villaId, checkIn, checkOut, guests, poolHeating: false }),
      signal: stop.signal,
    })
      .then(async (res) => {
        if (res.ok) setQuote((await res.json()) as Quote);
      })
      .catch(() => undefined);
    return () => stop.abort();
  }, [villaId, checkIn, checkOut, guests]);

  function onSelect(day: CalendarDate) {
    if (!cal) return;
    const r = selectDay(day, cal, selection);
    setSelection(r.selection);
    setHint(r.problem ? problemMessage(r.problem, L, cal.minNights ?? 0, cal.maxNights) : null);
  }

  const next = useMemo(() => {
    const url = new URL(target);
    url.searchParams.delete("checkIn");
    url.searchParams.delete("checkOut");
    if (checkIn && checkOut) {
      url.searchParams.set("checkIn", checkIn);
      url.searchParams.set("checkOut", checkOut);
    }
    url.hash = "rezervasyon";
    return url.href;
  }, [target, checkIn, checkOut]);
  const total = quote?.bookable ? (quote.prepayment?.totalMinor ?? null) : null;
  const refused = quote && !quote.bookable ? quote.reasons[0]?.message : null;
  const lastMonth = data ? startOfMonth(addDays(data.to as CalendarDate, -1)) : null;

  return (
    <dialog
      ref={dialog}
      className="bk-dialog cc-cal"
      aria-labelledby="card-cal-title"
      onClose={onClosed}
      onClick={(e) => {
        if (e.target === dialog.current) dialog.current?.close();
      }}
    >
      <div className="bk-dlg-inner">
        <div className="bk-dlg-head">
          <div>
            <p className="bk-step">{L.availabilityCalendar}</p>
            <h2 id="card-cal-title">{title}</h2>
          </div>
          <button
            type="button"
            className="bk-x"
            aria-label={L.close}
            onClick={() => dialog.current?.close()}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <div className="bk-dlg-body">
          {failed ? (
            <p className="alert" role="alert">
              {L.calendarError}{" "}
              <button type="button" className="link-btn" onClick={() => void load()}>
                {L.retry}
              </button>
            </p>
          ) : (
            <p className="bk-pick" role="status">
              <i aria-hidden="true" />
              {!data
                ? L.calendarLoading
                : (hint ??
                  refused ??
                  (checkIn && checkOut
                    ? `${L.datesChosen}: ${formatShortDate(checkIn, locale)} – ${formatShortDate(checkOut, locale)}`
                    : checkIn
                      ? L.pickCheckOut
                      : L.pickCheckIn))}
            </p>
          )}
          {cal && month && focus && lastMonth ? (
            <Calendar
              locale={locale}
              cal={cal}
              selection={selection}
              month={month}
              months={months}
              lastMonth={lastMonth}
              focus={focus}
              onFocus={setFocus}
              onMonth={setMonth}
              onSelect={onSelect}
              priceOf={nightly.size ? priceOf : undefined}
              hideLegend
            />
          ) : failed ? null : (
            <div className="cc-cal-wait" aria-hidden="true" />
          )}
          <div className="bk-legend" aria-hidden="true">
            <ul>
              <li>
                <span className="sw sw-sel" /> {L.legendSelected}
              </li>
              <li>
                <span className="sw sw-free" /> {L.legendSelectable}
              </li>
              <li>
                <span className="sw sw-busy" /> {L.legendBooked}
              </li>
              {cal?.pending.length ? (
                <li>
                  <span className="sw sw-pending" /> {L.legendPending}
                </li>
              ) : null}
            </ul>
            {nightly.size ? <p>{L.pricesUnderDays}</p> : null}
          </div>
        </div>
        <div className="bk-dlg-foot">
          {total !== null && quote ? (
            <p className="bk-foot-price">
              <small>{fill(L.nightsTotal, { n: quote.nights })}</small>
              <strong>{money(total)}</strong>
            </p>
          ) : (
            <p className="bk-foot-price">
              <small>{L.pickDatesForPrice}</small>
              {minNightly !== null ? (
                <span>
                  <strong>{money(minNightly)}</strong>{" "}
                  {cal?.minNights
                    ? fill(L.minNightsShort, { n: cal.minNights })
                    : L.fromNightlyShort}
                </span>
              ) : null}
            </p>
          )}
          <div className="bk-dlg-actions">
            <button
              type="button"
              className="link-btn"
              disabled={!checkIn}
              onClick={() => (setSelection({ checkIn: null, checkOut: null }), setHint(null))}
            >
              {L.clear}
            </button>
            {checkIn && checkOut ? (
              <a className="bk-next" href={next}>
                {L.nextStep} <Icon name="arrow-right" size={15} />
              </a>
            ) : (
              <button type="button" className="bk-next" disabled>
                {L.nextStep} <Icon name="arrow-right" size={15} />
              </button>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}

/** Pencereyi açar; kapanınca kaldırır ve odağı düğmeye geri verir. */
export function openCardCalendar(opener: HTMLAnchorElement) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const url = new URL(opener.href);
  url.hash = "";
  root.render(
    <CardCalendar
      locale={document.documentElement.lang}
      villaId={opener.dataset["cardCal"] ?? ""}
      title={opener.dataset["title"] ?? ""}
      href={url.href}
      onClosed={() => {
        root.unmount();
        host.remove();
        opener.focus();
      }}
    />,
  );
}
