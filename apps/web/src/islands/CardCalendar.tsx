import {
  addDays,
  calendarDate,
  compareDates,
  startOfMonth,
  type CalendarDate,
} from "@villa/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Availability, Quote } from "../lib/api.ts";
import { fill, formatShortDate, t } from "../lib/i18n.ts";
import { Calendar } from "./booking/Calendar.tsx";
import { problemMessage } from "./booking/messages.ts";
import {
  initialSelection,
  selectDay,
  toStayCalendar,
  type Selection,
  nightlyMaps,
} from "./booking/model.ts";
import { QuoteDetails } from "./booking/QuoteDetails.tsx";
import { Icon } from "./Icon.tsx";
import { useCurrency } from "./useCurrency.ts";

/**
 * VİLLA KARTINDAN REZERVASYON PENCERESİ. Villa sayfasındaki takvimle aynı veri, kurallar ve sunucu teklifi:
 * 1) tarih, 2) kişi + fiyat dökümü, sonra doğrudan talep formu. Tutar yalnız sunucudan gelir.
 * Yalnız takvim düğmesine basılınca yüklenir (Layout.astro).
 */
interface Props {
  locale: string;
  villaId: string;
  villaSlug: string;
  title: string;
  maxGuests: number | null;
  /** Takvimin açılacağı gün (indirim döneminin başı); seçili tarih varsa o öndedir. */
  startAt?: string | null;
  /** Talep formu sayfası. */
  bookingPath: string;
  /** Villa sayfası (aramadan geliyorsa tarih/kişi sorgusuyla). */
  href: string;
  onClosed: () => void;
}

const API = "/api/public/v1";

type QuoteState =
  | { state: "idle" | "loading" }
  | { state: "error"; message: string }
  | { state: "ok"; data: Quote };

export function CardCalendar(props: Props) {
  const { locale, villaId, villaSlug, title, maxGuests, bookingPath, href, onClosed, startAt } =
    props;
  const L = t(locale);
  const { money } = useCurrency(locale);
  const target = useMemo(() => new URL(href, window.location.href), [href]);
  const guestLimit = maxGuests ?? 50;
  const [guests, setGuests] = useState(() =>
    Math.min(Math.max(Math.trunc(Number(target.searchParams.get("guests"))) || 2, 1), guestLimit),
  );
  const [poolHeating, setPoolHeating] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const dialog = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<Availability | null>(null);
  const [failed, setFailed] = useState(false);
  const [selection, setSelection] = useState<Selection>(() =>
    initialSelection(target.searchParams.get("checkIn"), target.searchParams.get("checkOut")),
  );
  const [hint, setHint] = useState<string | null>(null);
  const [quote, setQuote] = useState<QuoteState>({ state: "idle" });
  const [attempt, setAttempt] = useState(0);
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
        : startAt && startAt > cal.today
          ? calendarDate(startAt)
          : cal.today;
    setMonth(startOfMonth(start));
    setFocus(start);
  }, [cal, month, selection.checkIn, startAt]);

  const { price: nightly, deals } = useMemo(() => nightlyMaps(data?.nightly), [data]);
  const oldPriceOf = useCallback(
    (day: CalendarDate) => {
      const v = deals.get(day);
      return v === undefined ? null : money(v);
    },
    [deals, money],
  );
  const priceOf = useCallback(
    (day: CalendarDate) => {
      const v = nightly.get(day);
      return v === undefined ? null : money(v);
    },
    [nightly, money],
  );
  const minNightly = nightly.size ? Math.min(...nightly.values()) : null;

  // Canlı teklif: tarih, kişi veya ısıtma değişince (kısa gecikmeyle); eski istek iptal edilir.
  const { checkIn, checkOut } = selection;
  useEffect(() => {
    if (!checkIn || !checkOut) {
      setQuote({ state: "idle" });
      return;
    }
    const stop = new AbortController();
    setQuote({ state: "loading" });
    const run = async () => {
      try {
        const res = await fetch(`${API}/quote`, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ villaId, checkIn, checkOut, guests, poolHeating }),
          signal: stop.signal,
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as {
            error?: { message?: string };
          } | null;
          const message =
            res.status === 429
              ? L.quoteRateLimited
              : res.status === 400
                ? (body?.error?.message ?? L.quoteError)
                : L.quoteError;
          if (!stop.signal.aborted) setQuote({ state: "error", message });
          return;
        }
        const data = (await res.json()) as Quote;
        if (stop.signal.aborted) return;
        // Isıtma bu tarihte sunulmuyorsa seçim kaldırılır ve teklif ısıtmasız yenilenir.
        if (poolHeating && !data.bookable && data.reasons.some((r) => r.code === "POOL_HEATING"))
          setPoolHeating(false);
        else setQuote({ state: "ok", data });
      } catch {
        if (!stop.signal.aborted) setQuote({ state: "error", message: L.quoteError });
      }
    };
    const timer = window.setTimeout(() => void run(), 250);
    return () => {
      window.clearTimeout(timer);
      stop.abort();
    };
  }, [villaId, checkIn, checkOut, guests, poolHeating, attempt, L]);

  // Adım değişince pencere başa kayar (telefonda uzun içerik) ve odak yeni adıma geçer.
  const heading = useRef<HTMLHeadingElement>(null);
  const goTo = (n: 1 | 2) => {
    setStep(n);
    dialog.current?.scrollTo?.({ top: 0 });
    heading.current?.focus();
  };

  function onSelect(day: CalendarDate) {
    if (!cal) return;
    const r = selectDay(day, cal, selection);
    setSelection(r.selection);
    setHint(r.problem ? problemMessage(r.problem, L, cal.minNights ?? 0, cal.maxNights) : null);
  }

  const villaHref = useMemo(() => {
    const url = new URL(target);
    url.searchParams.delete("checkIn");
    url.searchParams.delete("checkOut");
    if (checkIn && checkOut) {
      url.searchParams.set("checkIn", checkIn);
      url.searchParams.set("checkOut", checkOut);
      url.searchParams.set("guests", String(guests));
    }
    return url.href;
  }, [target, checkIn, checkOut, guests]);
  const q = quote.state === "ok" ? quote.data : null;
  const total = q?.bookable ? (q.prepayment?.totalMinor ?? null) : null;
  const formHref = (() => {
    if (!q?.bookable || !checkIn || !checkOut) return null;
    const p = new URLSearchParams({ villa: villaSlug, checkIn, checkOut, guests: String(guests) });
    if (poolHeating) p.set("poolHeating", "1");
    return `${bookingPath}?${p.toString()}`;
  })();
  const problems =
    q && !q.bookable ? (
      <div className="alert" role="alert">
        <p>{L.notBookable}</p>
        <ul>
          {q.reasons.map((r) => (
            <li key={r.code}>{r.message}</li>
          ))}
        </ul>
      </div>
    ) : null;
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
            <p className="bk-step">
              {fill(L.stepOf, { n: step })}: {step === 1 ? L.whenComing : L.howMany}
            </p>
            <h2 id="card-cal-title" ref={heading} tabIndex={-1}>
              {title}
            </h2>
            <a className="cc-cal-villa" href={villaHref}>
              {L.cardCalVilla}
            </a>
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
        <div className="bk-progress" aria-hidden="true">
          <span className="is-on" />
          <span className={step === 2 ? "is-on" : ""} />
        </div>
        {step === 1 ? (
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
                oldPriceOf={oldPriceOf}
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
                {deals.size ? (
                  <li>
                    <span className="sw sw-deal" /> {L.legendDeal}
                  </li>
                ) : null}
              </ul>
              {nightly.size ? <p>{L.pricesUnderDays}</p> : null}
            </div>
            {problems}
          </div>
        ) : (
          <div className="bk-dlg-body cc-cal-two">
            <div className="cc-cal-stay">
              <div className="bk-box">
                {(
                  [
                    [L.checkIn, checkIn],
                    [L.checkOut, checkOut],
                  ] as const
                ).map(([label, d]) => (
                  <button key={label} type="button" className="bk-cell" onClick={() => goTo(1)}>
                    <small>{label}</small>
                    <strong>{d ? formatShortDate(d, locale) : L.addDate}</strong>
                  </button>
                ))}
              </div>
              <div className="booking-guests">
                <span id="cc-guests">{L.guestsLabel}</span>
                <div className="stepper" role="group" aria-labelledby="cc-guests">
                  <button
                    type="button"
                    onClick={() => setGuests((g) => Math.max(1, g - 1))}
                    disabled={guests <= 1}
                    aria-label={L.fewerGuests}
                  >
                    −
                  </button>
                  <output aria-live="polite">{guests}</output>
                  <button
                    type="button"
                    onClick={() => setGuests((g) => Math.min(guestLimit, g + 1))}
                    disabled={guests >= guestLimit}
                    aria-label={L.moreGuests}
                  >
                    +
                  </button>
                </div>
                {maxGuests ? (
                  <span className="muted small">{fill(L.maxGuestsNote, { n: maxGuests })}</span>
                ) : null}
              </div>
              {q?.poolHeatingOffered || poolHeating ? (
                <label className="booking-check">
                  <input
                    type="checkbox"
                    checked={poolHeating}
                    onChange={(e) => setPoolHeating(e.target.checked)}
                  />{" "}
                  {L.poolHeatingLabel}
                </label>
              ) : null}
            </div>
            <div className="quote" aria-live="polite" aria-busy={quote.state === "loading"}>
              {quote.state === "loading" ? <p className="muted">{L.quoteLoading}</p> : null}
              {quote.state === "error" ? (
                <p className="alert" role="alert">
                  {quote.message}{" "}
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => setAttempt((n) => n + 1)}
                  >
                    {L.retry}
                  </button>
                </p>
              ) : null}
              {problems}
              {q?.bookable ? <QuoteDetails quote={q} locale={locale} /> : null}
            </div>
          </div>
        )}
        <div className="bk-dlg-foot">
          {total !== null && q ? (
            <p className="bk-foot-price">
              <small>{fill(L.nightsTotal, { n: q.nights })}</small>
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
            {step === 1 ? (
              <>
                <button
                  type="button"
                  className="link-btn"
                  disabled={!checkIn}
                  onClick={() => (setSelection({ checkIn: null, checkOut: null }), setHint(null))}
                >
                  {L.clear}
                </button>
                <button
                  type="button"
                  className="bk-next"
                  disabled={!checkIn || !checkOut || Boolean(problems)}
                  onClick={() => goTo(2)}
                >
                  {L.nextStep} <Icon name="arrow-right" size={15} />
                </button>
              </>
            ) : (
              <>
                <button type="button" className="link-btn" onClick={() => goTo(1)}>
                  {L.backStep}
                </button>
                {formHref ? (
                  <a className="bk-next" href={formHref}>
                    {L.sendPreRequest} <Icon name="arrow-right" size={15} />
                  </a>
                ) : (
                  <button type="button" className="bk-next" disabled>
                    {L.sendPreRequest} <Icon name="arrow-right" size={15} />
                  </button>
                )}
              </>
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
      villaSlug={opener.dataset["slug"] ?? ""}
      title={opener.dataset["title"] ?? ""}
      maxGuests={Number(opener.dataset["maxGuests"]) || null}
      bookingPath={opener.dataset["booking"] ?? ""}
      startAt={opener.dataset["startAt"] ?? null}
      href={url.href}
      onClosed={() => {
        root.unmount();
        host.remove();
        opener.focus();
      }}
    />,
  );
}
