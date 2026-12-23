import { useEffect, useId, useRef, useState } from "react";
import { Field } from "./ui.tsx";
import { Icon } from "./icon.tsx";

/**
 * SAAT ALANI (24 saat, "SS:DD") — tarayıcının yerel saat kutusu yerine: bilgisayarın dil ayarından bağımsız
 * olarak her zaman Türkçe biçim (16:00; ÖÖ/ÖS veya AM/PM yok). Kutuya tıklayınca 30 dakikalık liste açılır;
 * elle de yazılabilir ("16" → 16:00, "930" → 09:30, "9.15" → 09:15). Klavye: ↑/↓ gezinir, Enter seçer,
 * Esc kapatır. × ile temizlenir (null).
 */
const OPTIONS = Array.from({ length: 48 }, (_, i) => {
  const h = String(Math.floor(i / 2)).padStart(2, "0");
  return `${h}:${i % 2 ? "30" : "00"}`;
});

/** Elle yazılanı "SS:DD"ye çevirir; geçersizse null. */
export function normalizeTime(raw: string): string | null {
  const s = raw.trim().replace(/[.,\s]/g, ":");
  let h: number;
  let m: number;
  const withColon = /^(\d{1,2}):(\d{1,2})$/.exec(s);
  if (withColon) {
    h = Number(withColon[1]);
    m = Number(withColon[2]);
  } else if (/^\d{1,2}$/.test(s)) {
    h = Number(s);
    m = 0;
  } else if (/^\d{3,4}$/.test(s)) {
    h = Number(s.slice(0, -2));
    m = Number(s.slice(-2));
  } else return null;
  if (h > 23 || m > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function TimeField({
  label,
  value,
  onChange,
  error,
  hint,
  required,
  disabled,
}: {
  label: string;
  value: string | null;
  onChange: (v: string | null) => void;
  error?: string | undefined;
  hint?: string | undefined;
  required?: boolean;
  disabled?: boolean;
}) {
  const listId = useId();
  const [text, setText] = useState(value ?? "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [localError, setLocalError] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => setText(value ?? ""), [value]);

  // Açılınca seçili (yoksa en yakın) saate odaklan ve görünür yap.
  const nearest = (v: string | null) => {
    if (!v) return OPTIONS.indexOf("12:00");
    const exact = OPTIONS.indexOf(v);
    if (exact >= 0) return exact;
    const [h = 0, m = 0] = v.split(":").map(Number);
    return Math.min(47, h * 2 + (m >= 30 ? 1 : 0));
  };
  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`);
    el?.scrollIntoView?.({ block: "nearest" });
  }, [open, active]);

  const openList = () => {
    if (disabled) return;
    setActive(nearest(normalizeTime(text) ?? value));
    setOpen(true);
  };
  const choose = (v: string | null) => {
    setLocalError(null);
    setText(v ?? "");
    setOpen(false);
    onChange(v);
  };
  const commitTyped = () => {
    if (text.trim() === "") return choose(null);
    const n = normalizeTime(text);
    if (n) return choose(n);
    setLocalError("Saat SS:DD biçiminde olmalı (ör. 16:00).");
  };
  const optionId = (i: number) => `${listId}-o${i}`;

  return (
    <Field label={label} error={localError ?? error} hint={hint} required={required ?? false}>
      {(p) => (
        <div className="time-field">
          <input
            {...p}
            type="text"
            role="combobox"
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            placeholder="SS:DD"
            maxLength={5}
            disabled={disabled}
            aria-autocomplete="none"
            aria-expanded={open}
            aria-controls={listId}
            aria-activedescendant={open ? optionId(active) : undefined}
            value={text}
            onClick={openList}
            onChange={(e) => {
              setText(e.target.value);
              setLocalError(null);
              const n = normalizeTime(e.target.value);
              if (n) setActive(nearest(n));
            }}
            onBlur={(e) => {
              if (e.relatedTarget && listRef.current?.contains(e.relatedTarget as Node)) return;
              setOpen(false);
              commitTyped();
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (!open) return openList();
                setActive((a) => Math.max(0, Math.min(47, a + (e.key === "ArrowDown" ? 1 : -1))));
              } else if (e.key === "Enter") {
                e.preventDefault();
                if (open) choose(OPTIONS[active] ?? null);
                else commitTyped();
              } else if (e.key === "Escape" && open) {
                e.preventDefault();
                e.stopPropagation();
                setOpen(false);
              }
            }}
          />
          <svg className="time-field-icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden>
            <circle cx="10" cy="10" r="7.25" fill="none" stroke="currentColor" strokeWidth="1.6" />
            <path d="M10 6v4.2l2.8 1.8" fill="none" stroke="currentColor" strokeWidth="1.6" />
          </svg>
          {text && !disabled ? (
            <button
              type="button"
              className="time-field-clear"
              aria-label={`${label} temizle`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(null)}
            >
              <Icon name="x" />
            </button>
          ) : null}
          {open ? (
            <ul
              ref={listRef}
              id={listId}
              role="listbox"
              aria-label={label}
              className="time-field-list"
            >
              {OPTIONS.map((t, i) => (
                <li
                  key={t}
                  id={optionId(i)}
                  data-i={i}
                  role="option"
                  aria-selected={t === value}
                  className={`time-field-opt ${i === active ? "is-active" : ""}`}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(t)}
                >
                  {t}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
    </Field>
  );
}
