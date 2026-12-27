import { Icon } from "./Icon.tsx";
import { addDays, compareDates, startOfMonth, type CalendarDate } from "@villa/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Availability, Quote } from "../lib/api.ts";
import { fill, formatShortDate, t } from "../lib/i18n.ts";
import "../styles/booking-bar.css";
import { useCurrency } from "./useCurrency.ts";
import { Calendar } from "./booking/Calendar.tsx";
import { problemMessage } from "./booking/messages.ts";
import { QuoteDetails } from "./booking/QuoteDetails.tsx";
import {
  initialSelection,
  selectDay,
  toStayCalendar,
  type Selection,
  nightlyMaps,
} from "./booking/model.ts";

/**
 * VİLLA SAYFASI TAKVİM + CANLI TEKLİF ADASI (Faz 8.3, ADR 0016 §9)
 *
 * - Takvim verisi: `GET /api/public/v1/villas/:id/availability` (aynı-origin köprü; bugünden 12 ay). Seçim kolaylığı için domain
 *   kuralları (müsaitlik, minimum konaklama, boş gün, fiyatsız gece) tarayıcıda da uygulanır.
 * - Fiyat: YALNIZ sunucu (`POST /api/public/v1/quote`). Tarayıcı tutar hesaplamaz; sunucu uygun olmayan
 *   tarihte tutar döndürmez. Talep oluşturulurken kurallar ve fiyat sunucuda yeniden uygulanır.
 * - Sayfada ayrı kutu yoktur: "Tarih seç" düğmesi pencereyi açar; bilgi kartı ekrandan çıkınca
 *   altta ince bir çubuk kalır (fiyat + sıradaki adım). Döküm pencerenin ikinci adımındadır.
 * - Seçim adres çubuğuna yazılır (paylaşılabilir, yenilemede kaybolmaz); aramadan gelen tarihler seçili açılır.
 */
interface Props {
  locale: string;
  villaId: string;
  maxGuests: number | null;
  minNights: number | null;
  bookingPath: string;
  villaSlug: string;
  initial: {
    checkIn: string | null;
    checkOut: string | null;
    guests: number | null;
    poolHeating: boolean;
  };
}

const API = "/api/public/v1";

type Load<T> =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ok"; data: T };

export default function BookingWidget(props: Props) {
  const { locale, villaId, maxGuests, minNights, bookingPath, villaSlug, initial } = props;
  const L = t(locale);
  const { money } = useCurrency(locale);
  const guestLimit = maxGuests ?? 50;
  const [availability, setAvailability] = useState<Load<Availability>>({ state: "loading" });
  const [selection, setSelection] = useState<Selection>(() =>
    initialSelection(initial.checkIn, initial.checkOut),
  );
  const [guests, setGuests] = useState(() =>
    Math.min(Math.max(initial.guests ?? 2, 1), guestLimit),
  );
  const [poolHeating, setPoolHeating] = useState(initial.poolHeating);
  const [hint, setHint] = useState<string | null>(null);
  const [quote, setQuote] = useState<Load<Quote>>({ state: "idle" });
  const [months, setMonths] = useState(1);
  const [month, setMonth] = useState<CalendarDate | null>(null);
  const [focus, setFocus] = useState<CalendarDate | null>(null);
  const quoteSeq = useRef(0);

  const cal = useMemo(
    () => (availability.state === "ok" ? toStayCalendar(availability.data) : null),
    [availability],
  );

  const loadAvailability = useCallback(async () => {
    setAvailability({ state: "loading" });
    try {
      // Varsayılan pencere: bugünden 365 gün (API bugünü iş saat diliminde belirler).
      const res = await fetch(`${API}/villas/${villaId}/availability`, {
        headers: { accept: "application/json" },
      });
      if (!res.ok) throw new Error(String(res.status));
      setAvailability({ state: "ok", data: (await res.json()) as Availability });
    } catch {
      setAvailability({ state: "error", message: L.calendarError });
    }
  }, [villaId, L.calendarError]);

  useEffect(() => {
    void loadAvailability();
  }, [loadAvailability]);

  // Takvim açılır pencerede: ay sayısı pencerenin genişliğine göre (dar ekranda tek ay, genişte iki ay).
  const dialog = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const update = () => setMonths(window.innerWidth >= 860 ? 2 : 1);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  const openAt = (s: 1 | 2) => {
    setStep(s);
    setOpen(true);
    const d = dialog.current;
    if (d && !d.open) {
      if (typeof d.showModal === "function") d.showModal();
      else d.setAttribute("open", "");
    }
    document.documentElement.classList.add("lb-open");
  };
  const close = () => {
    dialog.current?.close();
  };
  // Sayfadaki "Tarih seç" düğmeleri bu pencereyi açar (ada hazır olduğunu işaretler; hazır değilse düğme
  // adrese #rezervasyon yazar; ada yüklenince pencere yine açılır).
  const openRef = useRef(openAt);
  openRef.current = openAt;
  const showFromRef = useRef((_day: CalendarDate) => {});
  showFromRef.current = (day) => {
    const start = cal && compareDates(day, cal.today) < 0 ? cal.today : day;
    setMonth(startOfMonth(start));
    setFocus(start);
  };
  const chosenRef = useRef(false);
  chosenRef.current = Boolean(selection.checkIn && selection.checkOut);
  useEffect(() => {
    const onOpen = (e: Event) => {
      // Fiyat satırından gelindiyse takvim o dönemin ayında açılır.
      const from = (e as CustomEvent<{ from?: string } | null>).detail?.from as
        CalendarDate | undefined;
      if (from) showFromRef.current(from);
      openRef.current(!from && chosenRef.current ? 2 : 1);
    };
    window.addEventListener("villa:open-dates", onOpen);
    document.documentElement.dataset["bookingReady"] = "1";
    if (window.location.hash === "#rezervasyon") openRef.current(1);
    return () => {
      window.removeEventListener("villa:open-dates", onOpen);
      delete document.documentElement.dataset["bookingReady"];
    };
  }, []);
  // Alt çubuk: bilgi kartı (üstteki "Tarih seç") görünürken ve alt bilgide gizli.
  const [cardGone, setCardGone] = useState(false);
  const [atFooter, setAtFooter] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const watch = (selector: string, below: string, done: (seen: boolean) => void) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const io = new IntersectionObserver(
        (entries) => done(entries.at(-1)?.isIntersecting ?? false),
        { rootMargin: `0px 0px ${below} 0px` },
      );
      io.observe(el);
      return io;
    };
    const observers = [
      // Ekranın altı da "görünür" sayılır; böylece kart yalnız yukarıda kaldığında gitmiş olur (hızlı kaydırmada da).
      watch("[data-pick-dates]", "100000px", (seen) => setCardGone(!seen)),
      watch(".site-footer", "0px", setAtFooter),
    ];
    return () => observers.forEach((io) => io?.disconnect());
  }, []);
  // Gecelik fiyat haritası (takvimde gün altı).
  const { price: nightly, deals } = useMemo(
    () => nightlyMaps(availability.state === "ok" ? availability.data.nightly : undefined),
    [availability],
  );
  const minNightly = useMemo(() => {
    let min: number | null = null;
    for (const v of nightly.values()) if (min === null || v < min) min = v;
    return min;
  }, [nightly]);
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

  // Takvim yüklenince görünen ay: seçili giriş ayı, yoksa bu ay.
  useEffect(() => {
    if (!cal || month) return;
    const start =
      selection.checkIn && compareDates(selection.checkIn, cal.today) >= 0
        ? selection.checkIn
        : cal.today;
    setMonth(startOfMonth(start));
    setFocus(start);
  }, [cal, month, selection.checkIn]);

  // Seçimi adrese yaz (sayfa yenilenmez).
  useEffect(() => {
    const url = new URL(window.location.href);
    for (const k of ["checkIn", "checkOut", "guests", "poolHeating"]) url.searchParams.delete(k);
    if (selection.checkIn && selection.checkOut) {
      url.searchParams.set("checkIn", selection.checkIn);
      url.searchParams.set("checkOut", selection.checkOut);
    }
    url.searchParams.set("guests", String(guests));
    if (poolHeating) url.searchParams.set("poolHeating", "1");
    if (url.hash === "#rezervasyon") url.hash = "";
    window.history.replaceState(window.history.state, "", url);
  }, [selection, guests, poolHeating]);

  // Canlı teklif: tarih/kişi/ısıtma değişince (kısa gecikmeyle), eski istek iptal edilir.
  const runQuote = useCallback(async () => {
    if (!selection.checkIn || !selection.checkOut) {
      setQuote({ state: "idle" });
      return;
    }
    const seq = ++quoteSeq.current;
    setQuote({ state: "loading" });
    try {
      const res = await fetch(`${API}/quote`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          villaId,
          checkIn: selection.checkIn,
          checkOut: selection.checkOut,
          guests,
          poolHeating,
        }),
      });
      if (seq !== quoteSeq.current) return;
      if (res.status === 429) return setQuote({ state: "error", message: L.quoteRateLimited });
      if (res.status === 400) {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        return setQuote({ state: "error", message: body?.error?.message ?? L.quoteError });
      }
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as Quote;
      if (seq !== quoteSeq.current) return;
      // Isıtma bu tarihte sunulmuyorsa seçim kaldırılır ve teklif ısıtmasız yenilenir.
      if (poolHeating && !data.bookable && data.reasons.some((r) => r.code === "POOL_HEATING")) {
        setPoolHeating(false);
        return;
      }
      setQuote({ state: "ok", data });
    } catch {
      if (seq === quoteSeq.current) setQuote({ state: "error", message: L.quoteError });
    }
  }, [selection, guests, poolHeating, villaId, L.quoteError, L.quoteRateLimited]);

  useEffect(() => {
    const timer = window.setTimeout(() => void runQuote(), 250);
    return () => window.clearTimeout(timer);
  }, [runQuote]);

  function onSelect(day: CalendarDate) {
    if (!cal) return;
    const r = selectDay(day, cal, selection);
    setSelection(r.selection);
    setHint(r.problem ? problemMessage(r.problem, L, cal.minNights ?? 0, cal.maxNights) : null);
  }

  const q = quote.state === "ok" ? quote.data : null;
  const total = q?.bookable ? (q.prepayment?.totalMinor ?? null) : null;
  const ctaHref = (() => {
    if (!q?.bookable || !selection.checkIn || !selection.checkOut) return null;
    const p = new URLSearchParams({
      villa: villaSlug,
      checkIn: selection.checkIn,
      checkOut: selection.checkOut,
      guests: String(guests),
    });
    if (poolHeating) p.set("poolHeating", "1");
    return `${bookingPath}?${p.toString()}`;
  })();
  const lastMonth =
    availability.state === "ok"
      ? startOfMonth(addDays(availability.data.to as CalendarDate, -1))
      : null;
  const datesChosen = Boolean(selection.checkIn && selection.checkOut);
  const effMinNights = cal?.minNights ?? minNights;

  // Pencerenin altındaki fiyat özeti (seçim varsa sunucu teklifi, yoksa en düşük gecelik).
  const footerPrice =
    total !== null && q ? (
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
            {effMinNights ? fill(L.minNightsShort, { n: effMinNights }) : L.fromNightlyShort}
          </span>
        ) : null}
      </p>
    );

  // Bilgi kartındaki "Tarih seç" düğmesi seçimi de gösterir (tarihler + toplam) ve dökümü açar.
  const stayText = datesChosen
    ? `${formatShortDate(selection.checkIn ?? "", locale)} – ${formatShortDate(selection.checkOut ?? "", locale)}`
    : null;
  const stayNote =
    total !== null && q
      ? `${fill(L.nightsTotal, { n: q.nights })} ${money(total)}`
      : q && !q.bookable
        ? L.notBookable.replace(/:$/, "")
        : "";
  useEffect(() => {
    const label = document.querySelector("[data-go-label]");
    const note = document.querySelector("[data-go-note]");
    if (label) label.textContent = stayText ?? L.pickDates;
    if (note) note.textContent = stayText ? stayNote : "";
  }, [stayText, stayNote, L.pickDates]);
  const barOn = cardGone && !atFooter && !open;
  const quoteError =
    quote.state === "error" ? (
      <p className="alert" role="alert">
        {quote.message}{" "}
        <button type="button" className="link-btn" onClick={() => void runQuote()}>
          {L.retry}
        </button>
      </p>
    ) : null;
  const notBookable =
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

  return (
    <>
      <section className={barOn ? "bkbar is-on" : "bkbar"} aria-label={L.bkTitle} inert={!barOn}>
        <div className="bkbar-in">
          {stayText ? (
            <button type="button" className="bkbar-stay" onClick={() => openAt(2)}>
              <strong>{stayText}</strong>
              <span>{fill(L.guestsCount, { n: guests })}</span>
            </button>
          ) : null}
          {open ? null : quoteError}
          {open ? null : notBookable}
          {quote.state === "loading" ? <p className="bkbar-note">{L.quoteLoading}</p> : null}
          {total !== null && q ? (
            <p className="bkbar-price">
              <span>{fill(L.nightsTotal, { n: q.nights })}</span>
              <strong>{money(total)}</strong>
            </p>
          ) : null}
          {!datesChosen && minNightly !== null ? (
            <p className="bkbar-price">
              <span>{L.barFrom}</span>
              <strong>{money(minNightly)}</strong>
            </p>
          ) : null}
          {ctaHref ? (
            <a className="bkbar-go" href={ctaHref}>
              {L.sendPreRequest}
            </a>
          ) : (
            <button type="button" className="bkbar-go" onClick={() => openAt(1)}>
              {L.pickDates}
            </button>
          )}
        </div>
      </section>

      <dialog
        ref={dialog}
        className="bk-dialog"
        aria-labelledby="bk-dialog-title"
        onClose={() => {
          setOpen(false);
          document.documentElement.classList.remove("lb-open");
        }}
        onClick={(e) => {
          // Arka plana (pencere dışına) tıklanınca kapanır.
          if (e.target === dialog.current) close();
        }}
      >
        <div className="bk-dlg-inner">
          <div className="bk-dlg-head">
            <div>
              <p className="bk-step">{fill(L.stepOf, { n: step })}</p>
              <h2 id="bk-dialog-title">{step === 1 ? L.whenComing : L.howMany}</h2>
            </div>
            <button type="button" className="bk-x" aria-label={L.close} onClick={close}>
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
              <p className="bk-pick" role="status">
                <i aria-hidden="true" />
                {hint ??
                  (selection.checkIn && !selection.checkOut
                    ? L.pickCheckOut
                    : datesChosen
                      ? `${L.datesChosen}: ${formatShortDate(selection.checkIn ?? "", locale)} – ${formatShortDate(selection.checkOut ?? "", locale)}`
                      : L.pickCheckIn)}
              </p>
              {availability.state === "error" ? (
                <p className="alert" role="alert">
                  {availability.message}{" "}
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => void loadAvailability()}
                  >
                    {L.retry}
                  </button>
                </p>
              ) : null}
              {availability.state === "loading" ? (
                <p className="muted">{L.calendarLoading}</p>
              ) : null}
              {open && cal && month && focus && lastMonth ? (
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
              ) : null}
              <div className="bk-legend" aria-hidden="true">
                <ul>
                  <li>
                    <span className="sw sw-sel" /> {L.legendSelected}
                  </li>
                  <li>
                    <span className="sw sw-stay" /> {L.legendStay}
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
            </div>
          ) : (
            <div className="bk-dlg-body bk-guests">
              <div className="booking-guests">
                <span id="guests-label">{L.guestsLabel}</span>
                <div className="stepper" role="group" aria-labelledby="guests-label">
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
              <div className="quote" aria-live="polite" aria-busy={quote.state === "loading"}>
                {quote.state === "loading" ? <p className="muted">{L.quoteLoading}</p> : null}
                {quoteError}
                {notBookable}
                {q?.bookable ? <QuoteDetails quote={q} locale={locale} /> : null}
              </div>
            </div>
          )}

          <div className="bk-dlg-foot">
            {footerPrice}
            <div className="bk-dlg-actions">
              {step === 1 ? (
                <>
                  <button
                    type="button"
                    className="link-btn"
                    disabled={!selection.checkIn}
                    onClick={() => (setSelection({ checkIn: null, checkOut: null }), setHint(null))}
                  >
                    {L.clear}
                  </button>
                  <button
                    type="button"
                    className="bk-next"
                    disabled={!datesChosen}
                    onClick={() => setStep(2)}
                  >
                    {L.nextStep} <Icon name="arrow-right" size={15} />
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="link-btn" onClick={() => setStep(1)}>
                    {L.backStep}
                  </button>
                  {ctaHref ? (
                    <a className="bk-next" href={ctaHref}>
                      {L.sendPreRequest} <Icon name="arrow-right" size={15} />
                    </a>
                  ) : (
                    <button type="button" className="bk-next" disabled>
                      {L.sendPreRequest}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </dialog>
    </>
  );
}
