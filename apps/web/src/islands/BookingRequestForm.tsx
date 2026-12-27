import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
} from "react";
import { isValidIdentityOrPassport } from "@villa/domain";
import type { PaymentMethod, Quote } from "../lib/api.ts";
import type { PlaceOptions } from "../lib/countries.ts";
import { fill, t } from "../lib/i18n.ts";
import { composePhone } from "../lib/phone.ts";
import { track } from "../lib/track.ts";
import { Icon } from "./Icon.tsx";
import { useCurrency } from "./useCurrency.ts";
import { QuoteDetails } from "./booking/QuoteDetails.tsx";
import { EMAIL_RE, newKey } from "./forms/common.tsx";

/**
 * PUBLIC REZERVASYON TALEP FORMU (Faz 8.4, ADR 0016 §10)
 *
 * - Tutar YALNIZ sunucudan: form toplam hesaplamaz; misafirin gördüğü toplam `expectedTotalMinor` olarak yalnız
 *   karşılaştırma için gider. Sunucu fiyatı değişmişse talep oluşmaz; form yeni teklifi alıp yeniden onay ister.
 * - Kurallar, müsaitlik ve fiyat talep anında sunucuda kilit altında yeniden uygulanır (Faz 5).
 * - Mükerrer koruma: form başına bir `requestKey`; gönderim sürerken düğme kapalı; ağ hatasında aynı anahtarla
 *   tekrar denenir (sunucu ikinci talep oluşturmaz).
 * - Bot tuzağı (`website`) görünmez alan; hız sınırları sunucuda.
 * - Ödeme alınmaz: talep "bekliyor" durumunda oluşur; sonuç rezervasyon kontrol (voucher) sayfasında gösterilir.
 */
interface Props {
  locale: string;
  villa: { id: string; title: string; maxGuests: number | null };
  stay: { checkIn: string; checkOut: string; guests: number | null; poolHeating: boolean };
  quote: Quote;
  legal: { privacy: { title: string; path: string }; terms: { title: string; path: string } };
  places: PlaceOptions;
  methods: PaymentMethod[];
  /** Biletteki giriş/çıkış günü (sunucuda biçimlenir). */
  days: { in: TicketDay; out: TicketDay };
  villaHref: string;
  /** Villa küçük resmi (Astro slot). */
  photo?: ReactNode;
}
export interface TicketDay {
  day: string;
  month: string;
  weekday: string;
}

type Field =
  "fullName" | "email" | "identity" | "phone" | "guests" | "method" | "privacy" | "terms";
const API = "/api/public/v1";
const FIELD_OF_API: Record<string, Field> = {
  guestName: "fullName",
  identityNumber: "identity",
  paymentMethodId: "method",
  phone: "phone",
  email: "email",
  guests: "guests",
  privacyAcknowledged: "privacy",
  termsAccepted: "terms",
};

export default function BookingRequestForm({
  locale,
  villa,
  stay,
  quote: initialQuote,
  legal,
  places,
  methods,
  days,
  villaHref,
  photo,
}: Props) {
  const L = t(locale);
  const { money } = useCurrency(locale);
  const guestLimit = villa.maxGuests ?? 50;
  const [quote, setQuote] = useState(initialQuote);
  const [v, setV] = useState({
    fullName: "",
    email: "",
    identity: "",
    dial: places.homeDial,
    phone: "",
    country: places.homeCountry,
    city: "",
    address: "",
    guests: Math.min(Math.max(stay.guests ?? 2, 1), guestLimit),
    others: [] as string[],
    method: methods.length === 1 ? (methods[0]?.id ?? "") : "",
    note: "",
    payment: "prepayment" as "prepayment" | "full_payment",
    privacy: false,
    terms: false,
    website: "",
  });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  /** `focus`: alan hatası yoksa odak uyarıya taşınır (alan hatasında odak ilk hatalı alanda kalır). */
  const [alert, setAlert] = useState<{
    tone: "error" | "info";
    text: string;
    focus?: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const requestKey = useRef(newKey());
  const alertRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const pre = quote.prepayment;
  const full = quote.fullPayment;
  const total = full?.totalMinor ?? pre?.totalMinor ?? 0;

  const nameOk = v.fullName.trim().length >= 2;
  const emailOk = EMAIL_RE.test(v.email.trim());
  const identityOk = isValidIdentityOrPassport(v.identity);
  const dial = places.dials.find((d) => d.code === v.dial)?.dial ?? "";
  const phone = composePhone(dial, v.phone);
  const others = Array.from({ length: v.guests - 1 }, (_, i) => v.others[i] ?? "");

  const set = <K extends keyof typeof v>(k: K, value: (typeof v)[K]) => {
    setV((x) => ({ ...x, [k]: value }));
    if (k in errors) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  function validate(): Partial<Record<Field, string>> {
    const e: Partial<Record<Field, string>> = {};
    if (!nameOk) e.fullName = L.required;
    if (!v.email.trim()) e.email = L.required;
    else if (!emailOk) e.email = L.invalidEmail;
    if (!v.identity.trim()) e.identity = L.required;
    else if (!identityOk) e.identity = L.invalidIdentity;
    if (!v.phone.trim()) e.phone = L.required;
    else if (!phone) e.phone = L.invalidPhone;
    if (methods.length > 0 && !v.method) e.method = L.rqMethodRequired;
    if (!v.privacy) e.privacy = L.mustAccept;
    if (!v.terms) e.terms = L.mustAccept;
    return e;
  }

  function focusFirstError(e: Partial<Record<Field, string>>) {
    const first = (Object.keys(e) as Field[]).find((k) => e[k]);
    if (first) formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
  }

  async function refreshQuote() {
    const res = await fetch(`${API}/quote`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        villaId: villa.id,
        checkIn: stay.checkIn,
        checkOut: stay.checkOut,
        poolHeating: stay.poolHeating,
        guests: v.guests,
      }),
    });
    if (!res.ok) throw new Error(String(res.status));
    return (await res.json()) as Quote;
  }

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return; // çift tıklama
    const e = validate();
    setErrors(e);
    if (Object.values(e).some(Boolean)) {
      setAlert({ tone: "error", text: L.fixErrors });
      focusFirstError(e);
      return;
    }
    setBusy(true);
    setAlert(null);
    try {
      const res = await fetch(`${API}/reservations`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          villaId: villa.id,
          checkIn: stay.checkIn,
          checkOut: stay.checkOut,
          poolHeating: stay.poolHeating,
          guestName: v.fullName.trim(),
          phone,
          email: v.email.trim(),
          identityNumber: v.identity.trim(),
          country: v.country || null,
          city: v.city.trim() || null,
          address: v.address.trim() || null,
          guests: v.guests,
          guestNames: others.map((n) => n.trim()).filter(Boolean),
          paymentMethodId: v.method || null,
          note: v.note.trim() || null,
          paymentPreference: v.payment,
          privacyAcknowledged: v.privacy,
          termsAccepted: v.terms,
          locale,
          website: v.website,
          requestKey: requestKey.current,
          expectedTotalMinor: total,
        }),
      });
      if (res.ok) {
        const body = (await res.json()) as { checkPath: string };
        const [path, token] = body.checkPath.split("#");
        await track("reservation_request", total);
        window.location.assign(`${path}?talep=alindi#${token ?? ""}`);
        return; // sayfa değişiyor; düğme kapalı kalır
      }
      const err = (await res.json().catch(() => null)) as {
        error?: { code?: string; message?: string; issues?: { path: string; message: string }[] };
      } | null;
      const issues = err?.error?.issues ?? [];
      if (res.status === 409 && issues.some((i) => i.path === "expectedTotalMinor")) {
        const fresh = await refreshQuote();
        setQuote(fresh);
        setAlert({
          tone: "info",
          focus: true,
          text:
            fresh.bookable && fresh.fullPayment
              ? fill(L.priceChanged, { t: money(fresh.fullPayment.totalMinor) })
              : (fresh.reasons[0]?.message ?? L.requestFailed),
        });
      } else if (res.status === 400 && issues.length) {
        const fieldErrors: Partial<Record<Field, string>> = {};
        const general: string[] = [];
        for (const i of issues) {
          const f = FIELD_OF_API[i.path];
          if (f) fieldErrors[f] = i.message;
          else general.push(i.message);
        }
        setErrors(fieldErrors);
        const hasField = Object.keys(fieldErrors).length > 0;
        setAlert({
          tone: "error",
          text: general[0] ?? err?.error?.message ?? L.fixErrors,
          focus: !hasField,
        });
        if (hasField) focusFirstError(fieldErrors);
      } else if (res.status === 429) {
        setAlert({ tone: "error", text: L.requestRateLimited, focus: true });
      } else {
        setAlert({ tone: "error", text: err?.error?.message ?? L.requestFailed, focus: true });
      }
    } catch {
      setAlert({ tone: "error", text: L.requestFailed, focus: true });
    }
    setBusy(false);
  }

  // Sunucudan gelen uyarı ekran okuyucuya ve klavye odağına taşınır.
  useEffect(() => {
    if (alert?.focus) alertRef.current?.focus();
  }, [alert]);

  const errorId = (f: Field) => (errors[f] ? `${f}-error` : undefined);
  const fieldError = (f: Field) =>
    errors[f] ? (
      <span className="field-error" id={`${f}-error`}>
        {errors[f]}
      </span>
    ) : null;
  const consent = (template: string, link: { title: string; path: string }): ReactNode => {
    const [before, after] = template.split("{link}");
    return (
      <>
        {before}
        <a href={link.path} target="_blank" rel="noopener">
          {link.title}
        </a>
        {after}
      </>
    );
  };

  const label = (text: string, required: boolean) => (
    <span className="rq-label">
      {text} {required ? <b aria-hidden="true">*</b> : <small>{L.rqOptional}</small>}
    </span>
  );
  /** Metin alanı; geçerli olunca sağında onay işareti belirir. */
  const field = (
    f: Field,
    text: string,
    ok: boolean,
    input: Omit<ComponentProps<"input">, "value" | "onChange" | "name"> & { value: string },
    onValue: (value: string) => void,
    hint?: string,
  ) => (
    <label className={`rq-field${ok ? " is-ok" : ""}`}>
      {label(text, true)}
      <span className="rq-control">
        <input
          {...input}
          name={f}
          onChange={(e) => onValue(e.target.value)}
          aria-invalid={!!errors[f]}
          aria-describedby={
            [hint ? `${f}-hint` : "", errors[f] ? `${f}-error` : ""].filter(Boolean).join(" ") ||
            undefined
          }
          required
        />
        <i className="rq-ok" aria-hidden="true">
          <Icon name="check" size={14} />
        </i>
      </span>
      {hint ? (
        <span className="rq-hint" id={`${f}-hint`}>
          {hint}
        </span>
      ) : null}
      {fieldError(f)}
    </label>
  );

  const contactDone = nameOk && emailOk && identityOk && !!phone;
  const paid = v.payment === "full_payment" ? full : pre;
  const nowMinor = v.payment === "full_payment" ? total : (pre?.prepaymentMinor ?? 0);
  const laterMinor = Math.max(total - nowMinor, 0);
  const share = total > 0 ? Math.round((nowMinor / total) * 100) : 0;
  const preShare = total > 0 && pre ? Math.round((pre.prepaymentMinor / total) * 100) : 0;

  const steps: { key: string; title: string; hint: string; done: boolean; body: ReactNode }[] = [
    {
      key: "contact",
      title: L.rqContact,
      hint: L.rqContactHint,
      done: contactDone,
      body: (
        <div className="rq-grid">
          {field(
            "fullName",
            L.fullName,
            nameOk,
            { value: v.fullName, autoComplete: "name", maxLength: 120 },
            (x) => set("fullName", x),
          )}
          {field(
            "email",
            L.email,
            emailOk,
            { value: v.email, type: "email", autoComplete: "email", maxLength: 254 },
            (x) => set("email", x),
            L.emailHint,
          )}
          {field(
            "identity",
            L.rqIdentity,
            identityOk,
            { value: v.identity, autoComplete: "off", maxLength: 20, spellCheck: false },
            (x) => set("identity", x),
            L.rqIdentityHint,
          )}
          <div className={`rq-field${phone ? " is-ok" : ""}`}>
            <label htmlFor="rq-phone">{label(L.phone, true)}</label>
            <span className="rq-control rq-phone">
              <span className="rq-dial">
                <span aria-hidden="true">
                  +{dial}
                  <Icon name="chevron-down" size={14} />
                </span>
                <select
                  aria-label={L.rqDial}
                  value={v.dial}
                  onChange={(e) => set("dial", e.target.value)}
                >
                  {places.dials.map((d) => (
                    <option key={d.code} value={d.code}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </span>
              <input
                id="rq-phone"
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                maxLength={30}
                value={v.phone}
                onChange={(e) => set("phone", e.target.value)}
                aria-invalid={!!errors.phone}
                aria-describedby={errorId("phone")}
                required
              />
              <i className="rq-ok" aria-hidden="true">
                <Icon name="check" size={14} />
              </i>
            </span>
            {fieldError("phone")}
          </div>
        </div>
      ),
    },
    {
      key: "address",
      title: L.rqAddressTitle,
      hint: L.rqAddressHint,
      done: !!v.city.trim() || !!v.address.trim(),
      body: (
        <div className="rq-grid">
          <label className="rq-field">
            {label(L.rqCountry, false)}
            <span className="rq-control rq-select">
              <select
                name="country"
                autoComplete="country-name"
                value={v.country}
                onChange={(e) => set("country", e.target.value)}
              >
                <option value="">{L.rqCountryPick}</option>
                {places.countries.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              <Icon name="chevron-down" size={16} />
            </span>
          </label>
          <label className="rq-field">
            {label(L.rqCity, false)}
            <span className="rq-control">
              <input
                name="city"
                autoComplete="address-level2"
                maxLength={80}
                value={v.city}
                onChange={(e) => set("city", e.target.value)}
              />
            </span>
          </label>
          <label className="rq-field rq-wide">
            {label(L.rqAddress, false)}
            <span className="rq-control">
              <input
                name="address"
                autoComplete="street-address"
                maxLength={300}
                value={v.address}
                onChange={(e) => set("address", e.target.value)}
              />
            </span>
          </label>
          <label className="rq-field rq-wide">
            {label(L.rqNote, false)}
            <span className="rq-control">
              <textarea
                name="note"
                rows={2}
                maxLength={2000}
                placeholder={L.rqNotePh}
                value={v.note}
                onChange={(e) => set("note", e.target.value)}
              />
            </span>
          </label>
        </div>
      ),
    },
    {
      key: "guests",
      title: L.rqGuests,
      hint: L.rqGuestsHint,
      done: contactDone,
      body: (
        <>
          <div className="rq-guests">
            <span>
              <strong id="rq-guests-label">{L.rqGuestsTotal}</strong>
              {villa.maxGuests ? <small>{fill(L.rqGuestMax, { n: villa.maxGuests })}</small> : null}
            </span>
            <span className="rq-stepper" role="group" aria-labelledby="rq-guests-label">
              <button
                type="button"
                aria-label={L.rqFewer}
                disabled={v.guests <= 1}
                onClick={() => set("guests", v.guests - 1)}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                  <path d="M6 12h12" />
                </svg>
              </button>
              <output aria-live="polite" key={v.guests}>
                {fill(L.guestsCount, { n: v.guests })}
              </output>
              <button
                type="button"
                aria-label={L.rqMore}
                disabled={v.guests >= guestLimit}
                onClick={() => set("guests", v.guests + 1)}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                  <path d="M6 12h12M12 6v12" />
                </svg>
              </button>
            </span>
          </div>
          {fieldError("guests")}
          {others.length > 0 ? (
            <fieldset className="rq-others">
              <legend>{label(L.rqOtherGuests, false)}</legend>
              <div className="rq-grid">
                {others.map((name, i) => (
                  <span className="rq-control" key={i}>
                    <input
                      aria-label={fill(L.rqGuestN, { n: i + 2 })}
                      placeholder={fill(L.rqGuestN, { n: i + 2 })}
                      autoComplete="off"
                      maxLength={120}
                      value={name}
                      onChange={(e) => {
                        const next = [...others];
                        next[i] = e.target.value;
                        set("others", next);
                      }}
                    />
                  </span>
                ))}
              </div>
            </fieldset>
          ) : null}
        </>
      ),
    },
    ...(methods.length > 0
      ? [
          {
            key: "method",
            title: L.rqMethod,
            hint: L.rqMethodHint,
            done: !!v.method,
            body: (
              <>
                <div className="rq-options" role="radiogroup" aria-label={L.rqMethod}>
                  {methods.map((m) => (
                    <label className="rq-option" key={m.id}>
                      <input
                        type="radio"
                        name="method"
                        value={m.id}
                        checked={v.method === m.id}
                        onChange={() => set("method", m.id)}
                        aria-invalid={!!errors.method}
                        aria-describedby={errorId("method")}
                      />
                      <MethodIcon type={m.type} />
                      <strong>{m.name ?? L[`pm_${m.type}`]}</strong>
                      <i className="rq-tick" aria-hidden="true">
                        <Icon name="check" size={13} />
                      </i>
                    </label>
                  ))}
                </div>
                {fieldError("method")}
              </>
            ),
          },
        ]
      : []),
    ...(pre && full
      ? [
          {
            key: "preference",
            title: L.rqPref,
            hint: L.rqPrefHint,
            done: contactDone && (methods.length === 0 || !!v.method),
            body: (
              <div className="rq-options" role="radiogroup" aria-label={L.rqPref}>
                <label className="rq-option rq-pref">
                  <input
                    type="radio"
                    name="payment"
                    value="prepayment"
                    checked={v.payment === "prepayment"}
                    onChange={() => set("payment", "prepayment")}
                  />
                  <span>
                    <strong>{fill(L.rqPreTitle, { n: preShare })}</strong>
                    <b>{money(pre.prepaymentMinor)}</b>
                    <small>{fill(L.rqPreNote, { r: money(pre.remainingMinor) })}</small>
                  </span>
                  <i className="rq-tick" aria-hidden="true">
                    <Icon name="check" size={13} />
                  </i>
                </label>
                <label className="rq-option rq-pref">
                  <input
                    type="radio"
                    name="payment"
                    value="full_payment"
                    checked={v.payment === "full_payment"}
                    onChange={() => set("payment", "full_payment")}
                  />
                  <span>
                    <strong>{L.rqFullTitle}</strong>
                    <b>{money(full.totalMinor)}</b>
                    <small>{L.rqFullNote}</small>
                  </span>
                  <i className="rq-tick" aria-hidden="true">
                    <Icon name="check" size={13} />
                  </i>
                </label>
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <form
      ref={formRef}
      className="rq"
      // Ekran kaydı aracı (Clarity) formdaki yazıları kaydetmesin.
      data-clarity-mask="True"
      noValidate
      // Ada yüklenmeden gönderilirse tarayıcı alanları adrese (GET) yazmasın: kişisel veri URL'ye/loglara düşmez.
      method="post"
      onSubmit={(e) => void onSubmit(e)}
      aria-busy={busy}
    >
      <aside className="rq-ticket" aria-label={L.rqStaySummary}>
        <div className="rq-villa">
          {photo}
          <div>
            <h2>{villa.title}</h2>
            <a href={villaHref}>{L.changeDates}</a>
          </div>
        </div>
        <div className="rq-stay">
          <p>
            <small>{L.checkIn}</small>
            <strong>{days.in.day}</strong>
            <span>{days.in.month}</span>
            <small>{days.in.weekday}</small>
          </p>
          <span className="rq-nights">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z" />
            </svg>
            {quote.nights} {L.nights}
          </span>
          <p>
            <small>{L.checkOut}</small>
            <strong>{days.out.day}</strong>
            <span>{days.out.month}</span>
            <small>{days.out.weekday}</small>
          </p>
        </div>
        <div className="rq-tear" aria-hidden="true" />
        <div className="rq-price" aria-live="polite">
          {quote.bookable ? (
            <>
              <QuoteDetails quote={quote} locale={locale} payment={false} />
              <p className="rq-total">
                <span>{L.total}</span>
                <strong>{money(total)}</strong>
              </p>
              {paid ? (
                <div className="rq-split">
                  <svg viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
                    <rect className="rq-later" width="100" height="6" />
                    <rect className="rq-now" width={share} height="6" />
                  </svg>
                  <dl>
                    <div>
                      <dt>{L.rqAfterConfirm}</dt>
                      <dd>{money(nowMinor)}</dd>
                    </div>
                    <div>
                      <dt>{L.rqOnArrival}</dt>
                      <dd>{money(laterMinor)}</dd>
                    </div>
                  </dl>
                </div>
              ) : null}
            </>
          ) : (
            <div className="alert" role="alert">
              <p>{L.notBookable}</p>
              <ul>
                {quote.reasons.map((r) => (
                  <li key={r.code}>{r.message}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </aside>

      <div className="rq-main">
        <ol className="rq-steps">
          {steps.map((s, i) => (
            <li key={s.key} className={s.done ? "is-done" : undefined}>
              <span className="rq-no" aria-hidden="true">
                <span>{i + 1}</span>
                <Icon name="check" size={18} />
              </span>
              <section aria-labelledby={`rq-${s.key}`}>
                <h2 id={`rq-${s.key}`}>{s.title}</h2>
                <p>{s.hint}</p>
                {s.body}
              </section>
            </li>
          ))}
        </ol>

        {/* Bot tuzağı: ekran okuyucudan ve klavyeden gizli; insan doldurmaz. */}
        <div className="hp" aria-hidden="true">
          <label>
            Web sitesi
            <input
              name="website"
              tabIndex={-1}
              autoComplete="off"
              value={v.website}
              onChange={(e) => set("website", e.target.value)}
            />
          </label>
        </div>

        <div className="rq-finish">
          <label className="rq-check">
            <input
              type="checkbox"
              name="privacy"
              checked={v.privacy}
              onChange={(e) => set("privacy", e.target.checked)}
              aria-invalid={!!errors.privacy}
              aria-describedby={errorId("privacy")}
            />
            <span>{consent(L.privacyConsent, legal.privacy)}</span>
          </label>
          {fieldError("privacy")}
          <label className="rq-check">
            <input
              type="checkbox"
              name="terms"
              checked={v.terms}
              onChange={(e) => set("terms", e.target.checked)}
              aria-invalid={!!errors.terms}
              aria-describedby={errorId("terms")}
            />
            <span>{consent(L.termsConsent, legal.terms)}</span>
          </label>
          {fieldError("terms")}

          <div ref={alertRef} tabIndex={-1} aria-live="assertive">
            {alert ? (
              <p
                className={alert.tone === "error" ? "alert" : "notice"}
                role={alert.tone === "error" ? "alert" : "status"}
              >
                {alert.text}
              </p>
            ) : null}
          </div>

          <button type="submit" className="rq-send" disabled={busy || !quote.bookable}>
            {busy ? <i className="rq-spin" aria-hidden="true" /> : null}
            {busy ? L.submitting : L.submitRequest}
          </button>
          <p className="rq-hint">{L.noPaymentNow}</p>
        </div>
      </div>
    </form>
  );
}

const METHOD_PATHS: Record<PaymentMethod["type"], string> = {
  credit_card: "M3 6h18v12H3zM3 10h18M7 15h3",
  bank_transfer: "M3 10l9-6 9 6zM5 10v8M10 10v8M14 10v8M19 10v8M3 20h18",
  paypal: "M4 7h15v12H4zM4 7l11-3v3M19 11h-4.5a2 2 0 0 0 0 4H19",
  cash: "M3 6h18v12H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M6 9v0M18 15v0",
  western_union: "M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4",
};
function MethodIcon({ type }: { type: PaymentMethod["type"] }) {
  return (
    <svg className="rq-method" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path d={METHOD_PATHS[type]} />
    </svg>
  );
}
