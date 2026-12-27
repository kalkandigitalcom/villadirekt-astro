import {
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import type { Tone } from "../lib/format.ts";
import { Icon, type IconName } from "./icon.tsx";
import { SEARCH_FROM, SearchSelect } from "./search-select.tsx";

/* Ortak arayüz bileşenleri: erişilebilir (etiket–alan bağlı, hata `aria-invalid` + `aria-describedby`). */

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  size?: "sm" | "md";
  busy?: boolean;
};

/** Düz metinli düğmeye işine uygun simge: aynı iş her ekranda aynı simgeyle görünür. */
function iconFor(label: ReactNode): IconName | null {
  if (typeof label !== "string") return null;
  const text = label.trim();
  if (/^Yeni |(^| )ekle$|^Ekle$/i.test(text)) return "plus";
  if (/^Kaydet/.test(text)) return "check";
  if (/^Düzenle$/.test(text)) return "edit";
  if (/^Sil$| sil$/.test(text)) return "trash";
  if (/ yükle$/.test(text)) return "upload";
  return null;
}

export function Button({
  variant = "secondary",
  size = "md",
  busy,
  disabled,
  children,
  className,
  type,
  ...rest
}: ButtonProps) {
  const icon = iconFor(children);
  return (
    <button
      type={type ?? "button"}
      className={`btn btn-${variant} btn-${size} ${className ?? ""}`}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {busy ? (
        <span className="spinner spinner-sm" aria-hidden />
      ) : icon ? (
        <Icon name={icon} size={size === "sm" ? 14 : 15} />
      ) : null}
      {children}
    </button>
  );
}

export function Field({
  label,
  error,
  hint,
  children,
  required,
}: {
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
  required?: boolean | undefined;
  children: (props: {
    id: string;
    "aria-invalid"?: boolean;
    "aria-describedby"?: string;
  }) => ReactNode;
}) {
  const id = useId();
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  return (
    <div className={`field ${error ? "field-error" : ""}`}>
      <label htmlFor={id}>
        {label}
        {required ? <span aria-hidden> *</span> : null}
      </label>
      {children({
        id,
        ...(error ? { "aria-invalid": true } : {}),
        ...(describedBy ? { "aria-describedby": describedBy } : {}),
      })}
      {error ? (
        <p className="field-msg" id={`${id}-err`} role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="field-hint" id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function TextField({
  label,
  error,
  hint,
  required,
  ...input
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
}) {
  return (
    <Field label={label} error={error} hint={hint} required={required ?? false}>
      {(p) => <input {...p} required={required} {...input} />}
    </Field>
  );
}

/** Uzun listeler (bölge, ülke, mülk sahibi…) kendiliğinden yazarak aranabilir açılır. */
export function SelectField({
  label,
  error,
  hint,
  options,
  ...select
}: SelectHTMLAttributes<HTMLSelectElement> & {
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
  options: { value: string; label: string }[];
}) {
  return (
    <Field label={label} error={error} hint={hint}>
      {(p) =>
        options.length > SEARCH_FROM ? (
          <SearchSelect {...p} {...select} label={label} options={options} />
        ) : (
          <select {...p} {...select}>
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        )
      }
    </Field>
  );
}

export function TextAreaField({
  label,
  error,
  hint,
  ...ta
}: TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
}) {
  return (
    <Field label={label} error={error} hint={hint}>
      {(p) => <textarea rows={4} {...p} {...ta} />}
    </Field>
  );
}

export function Checkbox({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean | undefined;
}) {
  return (
    <label className="checkbox">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: Tone | undefined;
  children: ReactNode;
}) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function Card({
  title,
  actions,
  children,
  className,
  id,
}: {
  title?: ReactNode | undefined;
  actions?: ReactNode | undefined;
  children: ReactNode;
  className?: string | undefined;
  id?: string | undefined;
}) {
  return (
    <section className={`card ${className ?? ""}`} id={id}>
      {title || actions ? (
        <header className="card-header">
          {title ? <h2>{title}</h2> : <span />}
          {actions ? <div className="card-actions">{actions}</div> : null}
        </header>
      ) : null}
      <div className="card-body">{children}</div>
    </section>
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  tabs,
}: {
  value: T;
  onChange: (v: T) => void;
  tabs: { value: T; label: ReactNode; hidden?: boolean }[];
}) {
  return (
    <div className="tabs" role="tablist">
      {tabs
        .filter((t) => !t.hidden)
        .map((t) => (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={value === t.value}
            className={value === t.value ? "active" : ""}
            onClick={() => onChange(t.value)}
          >
            {t.label}
          </button>
        ))}
    </div>
  );
}

/** Modal: native <dialog>; Esc ile kapanır, odak içeride kalır. */
export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode | undefined;
  wide?: boolean | undefined;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!open || !d) return;
    const opener = document.activeElement as HTMLElement | null;
    if (!d.open) {
      // React `autoFocus`u pencere açılmadan uygular; showModal ise odağı ilk düğmeye (kapat) verir.
      const wanted = d.querySelector<HTMLElement>("[data-autofocus]");
      if (typeof d.showModal === "function") d.showModal();
      else d.setAttribute("open", "");
      wanted?.focus();
    }
    // Kapanış/kaldırılışta odak açan öğeye döner (koşullu render'da da çalışır).
    return () => {
      if (d.open && typeof d.close === "function") d.close();
      if (opener?.isConnected) opener.focus();
    };
  }, [open]);
  if (!open) return null;
  return (
    <dialog
      ref={ref}
      className={`modal ${wide ? "modal-wide" : ""}`}
      aria-label={title}
      onCancel={(e) => (e.preventDefault(), onClose())}
    >
      <header className="modal-header">
        <h2>{title}</h2>
        <button type="button" className="icon-btn" aria-label="Kapat" onClick={onClose}>
          <Icon name="x" />
        </button>
      </header>
      <div className="modal-body">{children}</div>
      {footer ? <footer className="modal-footer">{footer}</footer> : null}
    </dialog>
  );
}

export function Pagination({
  offset,
  limit,
  total,
  onChange,
}: {
  offset: number;
  limit: number;
  total: number;
  onChange: (offset: number) => void;
}) {
  if (total <= limit) return null;
  const page = Math.floor(offset / limit) + 1;
  const pages = Math.ceil(total / limit);
  return (
    <nav className="pagination" aria-label="Sayfalar">
      <Button size="sm" disabled={page <= 1} onClick={() => onChange(offset - limit)}>
        <Icon name="chevron-left" size={15} /> Önceki
      </Button>
      <span>
        {page} / {pages} · {total} kayıt
      </span>
      <Button size="sm" disabled={page >= pages} onClick={() => onChange(offset + limit)}>
        Sonraki <Icon name="chevron-right" size={15} />
      </Button>
    </nav>
  );
}

export function Spinner({ label = "Yükleniyor" }: { label?: string }) {
  return <span className="spinner" role="status" aria-label={label} />;
}

export function KeyValue({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="kv">
      {items.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
