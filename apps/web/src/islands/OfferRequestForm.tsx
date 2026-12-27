import { useEffect, useRef, useState, type FormEvent } from "react";
import { fill, t } from "../lib/i18n.ts";
import { EMAIL_RE, consent, newKey, phoneLooksValid, postForm } from "./forms/common.tsx";
import { track } from "../lib/track.ts";

/**
 * TEKLİF AL FORMU (Faz 8.5): villa seçmeden "bana uygun villa bulun". Tarihler isteğe bağlı (ikisi birlikte),
 * yetişkin/çocuk, gecelik bütçe aralığı, bölge/tip/özellik tercihleri (sitedeki arama süzgeçlerinden), not.
 * Ad, telefon, e-posta ve KVKK onayı zorunlu. Kurallar sunucuda yeniden uygulanır; ödeme veya rezervasyon yok.
 */
interface Option {
  value: string;
  label: string;
}
interface Props {
  locale: string;
  today: string;
  privacy: { title: string; path: string };
  regions: Option[];
  types: Option[];
  features: Option[];
}

type Field =
  | "fullName"
  | "phone"
  | "email"
  | "startDate"
  | "endDate"
  | "adults"
  | "children"
  | "budgetMin"
  | "budgetMax"
  | "privacy";
const FIELD_OF_API: Record<string, Field> = {
  fullName: "fullName",
  phone: "phone",
  email: "email",
  startDate: "startDate",
  endDate: "endDate",
  adults: "adults",
  children: "children",
  budgetMin: "budgetMin",
  budgetMax: "budgetMax",
  privacyAcknowledged: "privacy",
};
const ORDER: Field[] = [
  "startDate",
  "endDate",
  "adults",
  "children",
  "budgetMin",
  "budgetMax",
  "fullName",
  "phone",
  "email",
  "privacy",
];
const CURRENCIES = ["TRY", "EUR", "USD", "GBP"] as const;
const MAX_TOKENS = 30;

export default function OfferRequestForm({
  locale,
  today,
  privacy,
  regions,
  types,
  features,
}: Props) {
  const L = t(locale);
  const [v, setV] = useState({
    startDate: "",
    endDate: "",
    adults: "2",
    children: "0",
    budgetMin: "",
    budgetMax: "",
    budgetCurrency: (locale === "tr" ? "TRY" : "EUR") as (typeof CURRENCIES)[number],
    regions: [] as string[],
    types: [] as string[],
    features: [] as string[],
    note: "",
    fullName: "",
    phone: "",
    email: "",
    privacy: false,
    website: "",
  });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [alert, setAlert] = useState<{ text: string; focus: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ email: string } | null>(null);
  const requestKey = useRef(newKey());
  const formRef = useRef<HTMLFormElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);

  const set = <K extends keyof typeof v>(k: K, value: (typeof v)[K]) => {
    setV((x) => ({ ...x, [k]: value }));
    if (k in errors) setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const toggle = (k: "regions" | "types" | "features", value: string, on: boolean) =>
    setV((x) => ({
      ...x,
      [k]: on ? [...x[k], value].slice(0, MAX_TOKENS) : x[k].filter((y) => y !== value),
    }));

  const intOrNull = (s: string): number | null | "bad" => {
    if (!s.trim()) return null;
    const n = Number(s);
    return Number.isInteger(n) && n >= 0 && n <= 100_000_000 ? n : "bad";
  };

  function validate(): Partial<Record<Field, string>> {
    const e: Partial<Record<Field, string>> = {};
    const { startDate: s, endDate: en } = v;
    if (s && !en) e.endDate = L.bothDates;
    if (!s && en) e.startDate = L.bothDates;
    if (s && s < today) e.startDate = L.pastDate;
    if (s && en && en <= s) e.endDate = L.endBeforeStart;
    const a = Number(v.adults);
    if (!Number.isInteger(a) || a < 1 || a > 100) e.adults = L.invalidNumber;
    const c = Number(v.children);
    if (!Number.isInteger(c) || c < 0 || c > 100) e.children = L.invalidNumber;
    const bMin = intOrNull(v.budgetMin);
    const bMax = intOrNull(v.budgetMax);
    if (bMin === "bad") e.budgetMin = L.invalidNumber;
    if (bMax === "bad") e.budgetMax = L.invalidNumber;
    if (typeof bMin === "number" && typeof bMax === "number" && bMax < bMin)
      e.budgetMax = L.budgetOrder;
    if (v.fullName.trim().length < 2) e.fullName = L.required;
    if (!v.phone.trim()) e.phone = L.required;
    else if (!phoneLooksValid(v.phone)) e.phone = L.invalidPhone;
    if (!v.email.trim()) e.email = L.required;
    else if (!EMAIL_RE.test(v.email.trim())) e.email = L.invalidEmail;
    if (!v.privacy) e.privacy = L.mustAccept;
    return e;
  }

  function focusFirst(e: Partial<Record<Field, string>>) {
    const first = ORDER.find((k) => e[k]);
    if (first) formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
  }

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return; // çift tıklama
    const e = validate();
    setErrors(e);
    if (Object.values(e).some(Boolean)) {
      setAlert({ text: L.fixErrors, focus: false });
      focusFirst(e);
      return;
    }
    setBusy(true);
    setAlert(null);
    const email = v.email.trim();
    const r = await postForm("/offer-requests", {
      fullName: v.fullName.trim(),
      phone: v.phone.trim(),
      email,
      startDate: v.startDate || null,
      endDate: v.endDate || null,
      adults: Number(v.adults),
      children: Number(v.children),
      budgetMin: intOrNull(v.budgetMin),
      budgetMax: intOrNull(v.budgetMax),
      budgetCurrency: v.budgetCurrency,
      regionTokens: v.regions,
      villaTypeTokens: v.types,
      featureTokens: v.features,
      note: v.note.trim() || null,
      privacyAcknowledged: v.privacy,
      locale,
      website: v.website,
      requestKey: requestKey.current,
    });
    if (r.kind === "ok") {
      void track("offer_request");
      setDone({ email });
      return; // form kapanır; düğme kapalı kalır
    }
    if (r.kind === "invalid" && r.issues.length) {
      const fe: Partial<Record<Field, string>> = {};
      const general: string[] = [];
      for (const i of r.issues) {
        const f = FIELD_OF_API[i.path];
        if (f) fe[f] = i.message;
        else general.push(i.message);
      }
      setErrors(fe);
      const hasField = Object.keys(fe).length > 0;
      setAlert({ text: general[0] ?? r.message ?? L.fixErrors, focus: !hasField });
      if (hasField) focusFirst(fe);
    } else if (r.kind === "rate_limited") setAlert({ text: L.requestRateLimited, focus: true });
    else if (r.kind === "conflict" || r.kind === "invalid")
      setAlert({ text: r.message ?? L.sendFailed, focus: true });
    else setAlert({ text: L.sendFailed, focus: true });
    setBusy(false);
  }

  useEffect(() => {
    if (alert?.focus) alertRef.current?.focus();
  }, [alert]);
  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);

  if (done)
    return (
      <div ref={doneRef} tabIndex={-1} className="panel form-done" role="status">
        <h2>{L.offerReceivedTitle}</h2>
        <p>{fill(L.offerReceivedText, { email: done.email })}</p>
        <p>
          <a href={`/${locale}/`}>{L.backHome}</a>
        </p>
      </div>
    );

  const errorId = (f: Field) => (errors[f] ? `o-${f}-error` : undefined);
  const fieldError = (f: Field) =>
    errors[f] ? (
      <span className="field-error" id={`o-${f}-error`}>
        {errors[f]}
      </span>
    ) : null;
  const checks = (k: "regions" | "types" | "features", legend: string, options: Option[]) =>
    options.length ? (
      <fieldset className="check-list">
        <legend>{legend}</legend>
        <div className="check-list-items">
          {options.map((o) => (
            <label className="check" key={o.value}>
              <input
                type="checkbox"
                name={k}
                value={o.value}
                checked={v[k].includes(o.value)}
                onChange={(e) => toggle(k, o.value, e.target.checked)}
              />
              <span>{o.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
    ) : null;

  return (
    <form
      ref={formRef}
      className="request-form panel"
      // Ekran kaydı aracı (Clarity) formdaki yazıları kaydetmesin.
      data-clarity-mask="True"
      noValidate
      // Ada yüklenmeden gönderilirse tarayıcı alanları adrese (GET) yazmasın: kişisel veri URL'ye/loglara düşmez.
      method="post"
      onSubmit={(e) => void onSubmit(e)}
      aria-busy={busy}
    >
      <h2>{L.offerStayTitle}</h2>
      <p className="muted small" id="o-dates-hint">
        {L.datesOptional}
      </p>
      <div className="form-grid">
        <label>
          <span>{L.startDate}</span>
          <input
            name="startDate"
            type="date"
            min={today}
            value={v.startDate}
            onChange={(e) => set("startDate", e.target.value)}
            aria-invalid={!!errors.startDate}
            aria-describedby={`o-dates-hint${errors.startDate ? " o-startDate-error" : ""}`}
          />
          {fieldError("startDate")}
        </label>
        <label>
          <span>{L.endDate}</span>
          <input
            name="endDate"
            type="date"
            min={v.startDate || today}
            value={v.endDate}
            onChange={(e) => set("endDate", e.target.value)}
            aria-invalid={!!errors.endDate}
            aria-describedby={`o-dates-hint${errors.endDate ? " o-endDate-error" : ""}`}
          />
          {fieldError("endDate")}
        </label>
        <label>
          <span>{L.adults} *</span>
          <input
            name="adults"
            type="number"
            inputMode="numeric"
            min={1}
            max={100}
            value={v.adults}
            onChange={(e) => set("adults", e.target.value)}
            aria-invalid={!!errors.adults}
            aria-describedby={errorId("adults")}
            required
          />
          {fieldError("adults")}
        </label>
        <label>
          <span>{L.children}</span>
          <input
            name="children"
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            value={v.children}
            onChange={(e) => set("children", e.target.value)}
            aria-invalid={!!errors.children}
            aria-describedby={errorId("children")}
          />
          {fieldError("children")}
        </label>
      </div>

      <h2>{L.offerWishesTitle}</h2>
      <fieldset className="budget">
        <legend>{L.budget}</legend>
        <div className="form-grid budget-grid">
          <label>
            <span>{L.budgetMin}</span>
            <input
              name="budgetMin"
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              value={v.budgetMin}
              onChange={(e) => set("budgetMin", e.target.value)}
              aria-invalid={!!errors.budgetMin}
              aria-describedby={errorId("budgetMin")}
            />
            {fieldError("budgetMin")}
          </label>
          <label>
            <span>{L.budgetMax}</span>
            <input
              name="budgetMax"
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              value={v.budgetMax}
              onChange={(e) => set("budgetMax", e.target.value)}
              aria-invalid={!!errors.budgetMax}
              aria-describedby={errorId("budgetMax")}
            />
            {fieldError("budgetMax")}
          </label>
          <label>
            <span>{L.currency}</span>
            <select
              name="budgetCurrency"
              value={v.budgetCurrency}
              onChange={(e) => set("budgetCurrency", e.target.value as (typeof CURRENCIES)[number])}
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        </div>
      </fieldset>
      {checks("regions", L.regionsLabel, regions)}
      {checks("types", L.typesLabel, types)}
      {checks("features", L.featuresLabel, features)}
      <label className="full">
        <span>{L.note}</span>
        <textarea
          name="note"
          rows={4}
          maxLength={2000}
          value={v.note}
          onChange={(e) => set("note", e.target.value)}
        />
      </label>

      <h2>{L.formTitle}</h2>
      <label className="full">
        <span>{L.fullName} *</span>
        <input
          name="fullName"
          autoComplete="name"
          maxLength={120}
          value={v.fullName}
          onChange={(e) => set("fullName", e.target.value)}
          aria-invalid={!!errors.fullName}
          aria-describedby={errorId("fullName")}
          required
        />
        {fieldError("fullName")}
      </label>
      <div className="form-grid">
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
            aria-describedby={`o-phone-hint${errors.phone ? " o-phone-error" : ""}`}
            required
          />
          <span className="muted small" id="o-phone-hint">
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
            aria-describedby={`o-email-hint${errors.email ? " o-email-error" : ""}`}
            required
          />
          <span className="muted small" id="o-email-hint">
            {L.offerEmailHint}
          </span>
          {fieldError("email")}
        </label>
      </div>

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

      <p className="notice small">{L.offerNoBooking}</p>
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
          <span>{consent(L.privacyConsent, privacy)}</span>
        </label>
        {fieldError("privacy")}
      </div>

      <div ref={alertRef} tabIndex={-1} aria-live="assertive">
        {alert ? (
          <p className="alert" role="alert">
            {alert.text}
          </p>
        ) : null}
      </div>
      <button type="submit" className="btn btn-block" disabled={busy}>
        {busy ? L.submitting : L.sendOffer}
      </button>
    </form>
  );
}
