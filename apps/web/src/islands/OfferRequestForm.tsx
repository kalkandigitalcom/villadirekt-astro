import { useEffect, useRef, useState, type FormEvent, type InputHTMLAttributes } from "react";
import { fill, formatShortDate, localeTag, t } from "../lib/i18n.ts";
import { EMAIL_RE, consent, newKey, phoneLooksValid, postForm } from "./forms/common.tsx";
import { track } from "../lib/track.ts";
import { DateRangePicker } from "./search/pickers.tsx";
import { Icon } from "./Icon.tsx";

/**
 * TEKLİF AL FORMU (Faz 8.5): villa seçmeden "bana uygun villa bulun". Üç adım; yandaki sarı kart seçimlerle dolar.
 * Tarihler isteğe bağlı (ikisi birlikte, arama çubuğundaki takvim), yetişkin/çocuk, gecelik bütçe aralığı, bölge/tip/özellik tercihleri (sitedeki arama süzgeçlerinden), not.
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
  /** Sitenin ana para birimi (bütçe bununla açılır). */
  currency: (typeof CURRENCIES)[number];
  regions: Option[];
  types: Option[];
  features: Option[];
}

type Field = "fullName" | "phone" | "email" | "dates" | "budgetMin" | "budgetMax" | "privacy";
const FIELD_OF_API: Record<string, Field> = {
  fullName: "fullName",
  phone: "phone",
  email: "email",
  startDate: "dates",
  endDate: "dates",
  budgetMin: "budgetMin",
  budgetMax: "budgetMax",
  privacyAcknowledged: "privacy",
};
const ORDER: Field[] = ["dates", "budgetMin", "budgetMax", "fullName", "phone", "email", "privacy"];
const CURRENCIES = ["TRY", "EUR", "USD", "GBP"] as const;
const MAX_TOKENS = 30;
const MAX_GUESTS = 50;
/** Uzun listelerde ilk görünen seçenek sayısı; kalanı "Tümünü göster" ile açılır. */
const FIRST = 12;

export default function OfferRequestForm({
  locale,
  today,
  privacy,
  currency,
  regions,
  types,
  features,
}: Props) {
  const L = t(locale);
  const [v, setV] = useState({
    startDate: "",
    endDate: "",
    adults: 2,
    children: 0,
    budgetMin: "",
    budgetMax: "",
    budgetCurrency: currency,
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
  const [open, setOpen] = useState<Partial<Record<"regions" | "types" | "features", boolean>>>({});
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
    if (!!v.startDate !== !!v.endDate) e.dates = L.bothDates;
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
    const target = first === "dates" ? ".pk-input" : `[name="${first}"]`;
    if (first) formRef.current?.querySelector<HTMLElement>(target)?.focus();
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
      adults: v.adults,
      children: v.children,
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
      <div ref={doneRef} tabIndex={-1} className="ct-done of-done" role="status">
        <svg viewBox="0 0 160 84" aria-hidden="true">
          <circle cx="80" cy="44" r="34" />
          <path className="ct-tick" d="m66 40 10 10 19-20" />
          <path className="ct-sea" d="M10 66q12-9 24 0t24 0 24 0 24 0 24 0 24 0v18H10z" />
        </svg>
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
  const chips = (k: "regions" | "types" | "features", legend: string, options: Option[]) => {
    if (!options.length) return null;
    // Kapalıyken de seçilenler görünür kalır.
    const long = options.length > FIRST + 2;
    const shown =
      long && !open[k] ? options.filter((o, i) => i < FIRST || v[k].includes(o.value)) : options;
    return (
      <fieldset className="of-chips">
        <legend>{legend}</legend>
        <div>
          {shown.map((o) => (
            <label key={o.value}>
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
          {long ? (
            <button
              type="button"
              aria-expanded={!!open[k]}
              onClick={() => setOpen((x) => ({ ...x, [k]: !x[k] }))}
            >
              {open[k] ? L.ofLess : fill(L.ofMore, { n: options.length })}
            </button>
          ) : null}
        </div>
      </fieldset>
    );
  };
  const stepper = (
    k: "adults" | "children",
    label: string,
    age: string,
    min: number,
    less: string,
    more: string,
  ) => (
    <div className="rq-guests">
      <span>
        <strong id={`o-${k}`}>{label}</strong>
        <small>{age}</small>
      </span>
      <span className="rq-stepper" role="group" aria-labelledby={`o-${k}`}>
        <button
          type="button"
          aria-label={less}
          disabled={v[k] <= min}
          onClick={() => set(k, v[k] - 1)}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path d="M6 12h12" />
          </svg>
        </button>
        <output aria-live="polite" key={v[k]}>
          {v[k]}
        </output>
        <button
          type="button"
          aria-label={more}
          disabled={v.adults + v.children >= MAX_GUESTS}
          onClick={() => set(k, v[k] + 1)}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path d="M6 12h12M12 6v12" />
          </svg>
        </button>
      </span>
    </div>
  );
  const text = (
    name: "fullName" | "phone" | "email",
    label: string,
    extra: InputHTMLAttributes<HTMLInputElement>,
    hint?: string,
  ) => (
    <label className="ct-field">
      <span>{label} *</span>
      <input
        name={name}
        value={v[name]}
        onChange={(e) => set(name, e.target.value)}
        aria-invalid={!!errors[name]}
        aria-describedby={
          [hint ? `o-${name}-hint` : "", errorId(name) ?? ""].filter(Boolean).join(" ") || undefined
        }
        required
        {...extra}
      />
      {hint ? (
        <span className="ct-small" id={`o-${name}-hint`}>
          {hint}
        </span>
      ) : null}
      {fieldError(name)}
    </label>
  );
  const budget = (name: "budgetMin" | "budgetMax", label: string) => (
    <label className="ct-field">
      <span>{label}</span>
      <input
        name={name}
        inputMode="numeric"
        autoComplete="off"
        maxLength={9}
        value={v[name]}
        onChange={(e) => set(name, e.target.value.replace(/\D/g, ""))}
        aria-invalid={!!errors[name]}
        aria-describedby={errorId(name)}
      />
      {fieldError(name)}
    </label>
  );

  // Karttaki özet: seçilmeyen satır "Farketmez".
  const names = (list: string[]) =>
    list.length > 3 ? `${list.slice(0, 3).join(", ")} +${list.length - 3}` : list.join(", ");
  const price = (n: string) =>
    new Intl.NumberFormat(localeTag(locale), {
      style: "currency",
      currency: v.budgetCurrency,
      maximumFractionDigits: 0,
    }).format(Number(n));
  const range =
    v.budgetMin && v.budgetMax
      ? `${price(v.budgetMin)} – ${price(v.budgetMax)}`
      : v.budgetMax
        ? fill(L.ofUpTo, { x: price(v.budgetMax) })
        : v.budgetMin
          ? fill(L.ofFrom, { x: price(v.budgetMin) })
          : "";
  const rows: [string, string][] = [
    [
      L.dates,
      v.startDate && v.endDate
        ? `${formatShortDate(v.startDate, locale)} – ${formatShortDate(v.endDate, locale)}`
        : "",
    ],
    [
      L.guests,
      [
        fill(L.adultsCount, { n: v.adults }),
        v.children ? fill(L.childrenCount, { n: v.children }) : "",
      ]
        .filter(Boolean)
        .join(", "),
    ],
    [L.regionsLabel, names(v.regions)],
    ...(types.length ? [[L.typesLabel, names(v.types)] as [string, string]] : []),
    ...(features.length ? [[L.featuresLabel, names(v.features)] as [string, string]] : []),
    [L.budget, range],
  ];

  const contactDone =
    v.fullName.trim().length >= 2 && phoneLooksValid(v.phone) && EMAIL_RE.test(v.email.trim());
  const steps = [
    {
      key: "stay",
      title: L.ofStep1,
      hint: L.datesOptional,
      done: !!v.startDate && !!v.endDate,
      body: (
        <div className="of-stay">
          <div className="of-dates">
            <DateRangePicker
              locale={locale}
              today={today}
              variant="form"
              onChange={(a, b) => {
                setV((x) => ({ ...x, startDate: a ?? "", endDate: b ?? "" }));
                setErrors(({ dates: _d, ...rest }) => rest);
              }}
            />
            {fieldError("dates")}
          </div>
          {stepper("adults", L.adults, L.adultsAge, 1, L.fewerAdults, L.moreAdults)}
          {stepper("children", L.children, L.childrenAge, 0, L.fewerChildren, L.moreChildren)}
        </div>
      ),
    },
    {
      key: "wish",
      title: L.ofStep2,
      hint: L.ofStep2Hint,
      done: !!(v.regions.length || v.types.length || v.features.length || range || v.note.trim()),
      body: (
        <div className="of-wish">
          {chips("regions", L.regionsLabel, regions)}
          {chips("types", L.typesLabel, types)}
          {chips("features", L.featuresLabel, features)}
          <fieldset className="of-budget">
            <legend>{L.budget}</legend>
            {budget("budgetMin", L.budgetMin)}
            {budget("budgetMax", L.budgetMax)}
            <label className="ct-field">
              <span>{L.currency}</span>
              <select
                name="budgetCurrency"
                value={v.budgetCurrency}
                onChange={(e) =>
                  set("budgetCurrency", e.target.value as (typeof CURRENCIES)[number])
                }
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          </fieldset>
          <label className="ct-field">
            <span>{L.note}</span>
            <textarea
              name="note"
              rows={4}
              maxLength={2000}
              value={v.note}
              onChange={(e) => set("note", e.target.value)}
            />
          </label>
        </div>
      ),
    },
    {
      key: "who",
      title: L.ofStep3,
      hint: L.ofStep3Hint,
      done: contactDone,
      body: (
        <div className="of-who">
          {text("fullName", L.fullName, { autoComplete: "name", maxLength: 120 })}
          <div className="ct-pair">
            {text(
              "phone",
              L.phone,
              { type: "tel", autoComplete: "tel", inputMode: "tel", maxLength: 30 },
              L.phoneHint,
            )}
            {text(
              "email",
              L.email,
              { type: "email", autoComplete: "email", maxLength: 254 },
              L.offerEmailHint,
            )}
          </div>
        </div>
      ),
    },
  ];

  return (
    <form
      ref={formRef}
      className="of"
      // Ekran kaydı aracı (Clarity) formdaki yazıları kaydetmesin.
      data-clarity-mask="True"
      noValidate
      // Ada yüklenmeden gönderilirse tarayıcı alanları adrese (GET) yazmasın: kişisel veri URL'ye/loglara düşmez.
      method="post"
      onSubmit={(e) => void onSubmit(e)}
      aria-busy={busy}
    >
      <aside className="of-card" aria-labelledby="of-card">
        <h2 id="of-card">{L.ofCard}</h2>
        <dl>
          {rows.map(([label, value]) => (
            <div key={label} className={value ? "is-set" : undefined}>
              <dt>{label}</dt>
              <dd key={value}>{value || L.any}</dd>
            </div>
          ))}
        </dl>
        <p>{L.offerNoBooking}</p>
      </aside>

      <div className="of-main">
        <ol className="rq-steps">
          {steps.map((s, i) => (
            <li key={s.key} className={s.done ? "is-done" : undefined}>
              <span className="rq-no" aria-hidden="true">
                <span>{i + 1}</span>
                <Icon name="check" size={18} />
              </span>
              <section aria-labelledby={`of-${s.key}`}>
                <h2 id={`of-${s.key}`}>{s.title}</h2>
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

        <div className="of-finish">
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
          <button type="submit" className="ct-send" disabled={busy}>
            {busy ? L.submitting : L.sendOffer}
          </button>
        </div>
      </div>
    </form>
  );
}
