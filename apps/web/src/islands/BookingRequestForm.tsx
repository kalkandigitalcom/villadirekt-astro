import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Quote } from "../lib/api.ts";
import { fill, t } from "../lib/i18n.ts";
import { useCurrency } from "./useCurrency.ts";
import { QuoteDetails } from "./booking/QuoteDetails.tsx";
import { newKey } from "./forms/common.tsx";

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
}

type Field = "firstName" | "lastName" | "phone" | "email" | "guests" | "privacy" | "terms";
const API = "/api/public/v1";
const FIELD_OF_API: Record<string, Field> = {
  guestName: "lastName",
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
}: Props) {
  const L = t(locale);
  const { cur, money } = useCurrency(locale);
  const guestLimit = villa.maxGuests ?? 50;
  const [quote, setQuote] = useState(initialQuote);
  const [v, setV] = useState({
    firstName: "",
    lastName: "",
    phone: "",
    email: "",
    guests: String(Math.min(Math.max(stay.guests ?? 2, 1), guestLimit)),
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

  const set = <K extends keyof typeof v>(k: K, value: (typeof v)[K]) => {
    setV((x) => ({ ...x, [k]: value }));
    if (k in errors) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  function validate(): Partial<Record<Field, string>> {
    const e: Partial<Record<Field, string>> = {};
    if (v.firstName.trim().length < 1) e.firstName = L.required;
    if (v.lastName.trim().length < 1) e.lastName = L.required;
    const digits = v.phone.replace(/\D/g, "");
    if (!v.phone.trim()) e.phone = L.required;
    else if (digits.length < 7 || digits.length > 15) e.phone = L.invalidPhone;
    if (!v.email.trim()) e.email = L.required;
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) e.email = L.invalidEmail;
    const g = Number(v.guests);
    if (!Number.isInteger(g) || g < 1 || g > guestLimit) e.guests = L.required;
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
        guests: Number(v.guests),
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
          guestName: `${v.firstName.trim()} ${v.lastName.trim()}`,
          phone: v.phone.trim(),
          email: v.email.trim(),
          guests: Number(v.guests),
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

  return (
    <form
      ref={formRef}
      className="request-form"
      noValidate
      // Ada yüklenmeden gönderilirse tarayıcı alanları adrese (GET) yazmasın: kişisel veri URL'ye/loglara düşmez.
      method="post"
      onSubmit={(e) => void onSubmit(e)}
      aria-busy={busy}
    >
      <section className="panel quote" aria-live="polite">
        <h2>{L.priceSummary}</h2>
        {quote.bookable ? (
          <QuoteDetails quote={quote} locale={locale} />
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
      </section>
      <h2>{L.formTitle}</h2>
      <div className="form-grid">
        <label>
          <span>{L.firstName} *</span>
          <input
            name="firstName"
            autoComplete="given-name"
            maxLength={60}
            value={v.firstName}
            onChange={(e) => set("firstName", e.target.value)}
            aria-invalid={!!errors.firstName}
            aria-describedby={errorId("firstName")}
            required
          />
          {fieldError("firstName")}
        </label>
        <label>
          <span>{L.lastName} *</span>
          <input
            name="lastName"
            autoComplete="family-name"
            maxLength={60}
            value={v.lastName}
            onChange={(e) => set("lastName", e.target.value)}
            aria-invalid={!!errors.lastName}
            aria-describedby={errorId("lastName")}
            required
          />
          {fieldError("lastName")}
        </label>
        <label>
          <span>{L.phone} *</span>
          <input
            name="phone"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            maxLength={30}
            value={v.phone}
            onChange={(e) => set("phone", e.target.value)}
            aria-invalid={!!errors.phone}
            aria-describedby={`phone-hint${errors.phone ? " phone-error" : ""}`}
            required
          />
          <span className="muted small" id="phone-hint">
            {L.phoneHint}
          </span>
          {fieldError("phone")}
        </label>
        <label>
          <span>{L.email} *</span>
          <input
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            value={v.email}
            onChange={(e) => set("email", e.target.value)}
            aria-invalid={!!errors.email}
            aria-describedby={`email-hint${errors.email ? " email-error" : ""}`}
            required
          />
          <span className="muted small" id="email-hint">
            {L.emailHint}
          </span>
          {fieldError("email")}
        </label>
        <label>
          <span>{L.guestsLabel} *</span>
          <select
            name="guests"
            value={v.guests}
            onChange={(e) => set("guests", e.target.value)}
            aria-invalid={!!errors.guests}
            aria-describedby={errorId("guests")}
          >
            {Array.from({ length: guestLimit }, (_, i) => String(i + 1)).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          {fieldError("guests")}
        </label>
      </div>
      <label className="full">
        <span>{L.note}</span>
        <textarea
          name="note"
          rows={3}
          maxLength={2000}
          value={v.note}
          onChange={(e) => set("note", e.target.value)}
        />
      </label>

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

      {pre && full ? (
        <fieldset className="pay-pref">
          <legend>{L.paymentPref}</legend>
          <label className="radio-card">
            <input
              type="radio"
              name="payment"
              value="prepayment"
              checked={v.payment === "prepayment"}
              onChange={() => set("payment", "prepayment")}
            />
            <span>
              <strong>{L.payPrepayment}</strong>
              <span className="muted small">
                {fill(L.payPrepaymentNote, {
                  p: money(pre.prepaymentMinor),
                  r: money(pre.remainingMinor),
                })}
              </span>
            </span>
          </label>
          <label className="radio-card">
            <input
              type="radio"
              name="payment"
              value="full_payment"
              checked={v.payment === "full_payment"}
              onChange={() => set("payment", "full_payment")}
            />
            <span>
              <strong>{L.payFull}</strong>
              <span className="muted small">
                {fill(L.payFullNote, { t: money(full.totalMinor) })}
              </span>
            </span>
          </label>
        </fieldset>
      ) : null}

      <p className="notice small">{L.noPaymentNow}</p>

      <div className="consents">
        <label className="check">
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
        <label className="check">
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
      </div>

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

      <div className="request-total">
        <span>{L.total}</span>
        <strong>{money(total)}</strong>
      </div>
      <button type="submit" className="btn btn-block" disabled={busy || !quote.bookable}>
        {busy ? L.submitting : L.submitRequest}
      </button>
      <p className="muted small">{L.priceIsFinal}</p>
      {cur !== "TRY" ? <p className="muted small">{L.curPayNote}</p> : null}
    </form>
  );
}
