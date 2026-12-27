import { useEffect, useRef, useState, type FormEvent } from "react";
import { fill, t } from "../lib/i18n.ts";
import { EMAIL_RE, consent, newKey, phoneLooksValid, postForm } from "./forms/common.tsx";
import { track } from "../lib/track.ts";

/**
 * İLETİŞİM FORMU (Faz 8.5). Kurallar sunucuda yeniden uygulanır; burada yalnız erken ve anlaşılır uyarı:
 * ad, mesaj (≥ 10 karakter), e-posta veya telefondan en az biri, KVKK aydınlatma onayı. Bot tuzağı görünmez alan;
 * mükerrer gönderim anahtarı; gönderim sürerken düğme kapalı; başarıdan sonra form kapanır (yeniden gönderilmez).
 */
interface Props {
  locale: string;
  privacy: { title: string; path: string };
  sourcePage: string;
}

type Field = "fullName" | "email" | "phone" | "message" | "privacy";
const FIELD_OF_API: Record<string, Field> = {
  fullName: "fullName",
  email: "email",
  phone: "phone",
  message: "message",
  privacyAcknowledged: "privacy",
};

export default function ContactForm({ locale, privacy, sourcePage }: Props) {
  const L = t(locale);
  const [v, setV] = useState({
    fullName: "",
    email: "",
    phone: "",
    message: "",
    privacy: false,
    website: "",
  });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [alert, setAlert] = useState<{ text: string; focus: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ email: string | null } | null>(null);
  const requestKey = useRef(newKey());
  const formRef = useRef<HTMLFormElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);

  const set = <K extends keyof typeof v>(k: K, value: (typeof v)[K]) => {
    setV((x) => ({ ...x, [k]: value }));
    setErrors((e) => {
      if (!(k in e) && !(k === "email" || k === "phone")) return e;
      const next: Partial<Record<Field, string | undefined>> = { ...e, [k]: undefined };
      // e-posta/telefondan biri doldurulunca "en az biri" uyarısı ikisinden de kalkar
      if (k === "email" || k === "phone") {
        if (next.email === L.contactNeedOne) next.email = undefined;
        if (next.phone === L.contactNeedOne) next.phone = undefined;
      }
      return next as Partial<Record<Field, string>>;
    });
  };

  function validate(): Partial<Record<Field, string>> {
    const e: Partial<Record<Field, string>> = {};
    if (v.fullName.trim().length < 2) e.fullName = L.required;
    const email = v.email.trim();
    const phone = v.phone.trim();
    if (email && !EMAIL_RE.test(email)) e.email = L.invalidEmail;
    if (phone && !phoneLooksValid(phone)) e.phone = L.invalidPhone;
    if (!email && !phone) e.email = L.contactNeedOne;
    if (!v.message.trim()) e.message = L.required;
    else if (v.message.trim().length < 10) e.message = L.messageTooShort;
    if (!v.privacy) e.privacy = L.mustAccept;
    return e;
  }

  function focusFirst(e: Partial<Record<Field, string>>) {
    const order: Field[] = ["fullName", "email", "phone", "message", "privacy"];
    const first = order.find((k) => e[k]);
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
    const email = v.email.trim() || null;
    const r = await postForm("/contact-messages", {
      fullName: v.fullName.trim(),
      email,
      phone: v.phone.trim() || null,
      message: v.message.trim(),
      sourcePage,
      privacyAcknowledged: v.privacy,
      locale,
      website: v.website,
      requestKey: requestKey.current,
    });
    if (r.kind === "ok") {
      void track("contact_message");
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
      <div ref={doneRef} tabIndex={-1} className="ct-done" role="status">
        <svg viewBox="0 0 160 84" aria-hidden="true">
          <circle cx="80" cy="44" r="34" />
          <path className="ct-tick" d="m66 40 10 10 19-20" />
          <path className="ct-sea" d="M10 66q12-9 24 0t24 0 24 0 24 0 24 0 24 0v18H10z" />
        </svg>
        <h2>{L.contactReceivedTitle}</h2>
        <p>{L.contactReceivedText}</p>
        {done.email ? <p>{fill(L.contactReceivedEmail, { email: done.email })}</p> : null}
        <p>
          <a href={`/${locale}/`}>{L.backHome}</a>
        </p>
      </div>
    );

  const errorId = (f: Field) => (errors[f] ? `c-${f}-error` : undefined);
  const fieldError = (f: Field) =>
    errors[f] ? (
      <span className="field-error" id={`c-${f}-error`}>
        {errors[f]}
      </span>
    ) : null;

  return (
    <form
      ref={formRef}
      className="ct-form"
      // Ekran kaydı aracı (Clarity) formdaki yazıları kaydetmesin.
      data-clarity-mask="True"
      noValidate
      // Ada yüklenmeden gönderilirse tarayıcı alanları adrese (GET) yazmasın: kişisel veri URL'ye/loglara düşmez.
      method="post"
      onSubmit={(e) => void onSubmit(e)}
      aria-busy={busy}
    >
      <h2>{L.contactFormTitle}</h2>
      <label className="ct-field">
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
      <p className="ct-hint" id="c-either-hint">
        {L.contactEitherHint}
      </p>
      <div className="ct-pair">
        <label className="ct-field">
          <span>{L.email}</span>
          <input
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            value={v.email}
            onChange={(e) => set("email", e.target.value)}
            aria-invalid={!!errors.email}
            aria-describedby={`c-either-hint c-email-hint${errors.email ? " c-email-error" : ""}`}
          />
          <span className="ct-small" id="c-email-hint">
            {L.contactEmailHint}
          </span>
          {fieldError("email")}
        </label>
        <label className="ct-field">
          <span>{L.phone}</span>
          <input
            name="phone"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            maxLength={30}
            value={v.phone}
            onChange={(e) => set("phone", e.target.value)}
            aria-invalid={!!errors.phone}
            aria-describedby={`c-either-hint c-phone-hint${errors.phone ? " c-phone-error" : ""}`}
          />
          <span className="ct-small" id="c-phone-hint">
            {L.phoneHint}
          </span>
          {fieldError("phone")}
        </label>
      </div>
      <label className="ct-field">
        <span>{L.message} *</span>
        <textarea
          name="message"
          rows={6}
          maxLength={5000}
          value={v.message}
          onChange={(e) => set("message", e.target.value)}
          aria-invalid={!!errors.message}
          aria-describedby={errorId("message")}
          required
        />
        {fieldError("message")}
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
        {busy ? L.submitting : L.sendMessage}
      </button>
    </form>
  );
}
