import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "../../components/icon.tsx";
import { searchKey } from "../../lib/search.ts";

export interface PickOption {
  id: string;
  label: string;
  /** Ağaçta girinti (bölgeler). */
  depth?: number;
}

/** Çoklu seçim: düğme seçilenleri yazar, basınca aranabilir işaret kutuları açılır. */
export function MultiPick({
  label,
  empty,
  options,
  value,
  onChange,
}: {
  label: string;
  /** Seçim yokken düğmede yazan ("Tüm bölgeler"). */
  empty: string;
  options: PickOption[];
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const f = searchKey(term.trim());
  const shown = options.filter((o) => !f || searchKey(o.label).includes(f));
  const names = options.filter((o) => value.includes(o.id)).map((o) => o.label);
  return (
    <div
      className="field pick"
      ref={box}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <label htmlFor={id}>{label}</label>
      <button
        id={id}
        type="button"
        className={`pick-btn ${names.length ? "is-set" : ""}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>
          {names.length > 2 ? `${names.length} seçili` : names.length ? names.join(", ") : empty}
        </span>
        <Icon name="chevron-down" size={16} />
      </button>
      {open ? (
        <div className="pick-pop" role="group" aria-label={label}>
          {options.length > 8 ? (
            <input
              type="search"
              placeholder="Ara"
              aria-label={`${label} içinde ara`}
              value={term}
              onChange={(e) => setTerm(e.target.value)}
            />
          ) : null}
          <div className="pick-list">
            {shown.map((o) => (
              <label key={o.id} style={{ paddingLeft: 10 + (f ? 0 : (o.depth ?? 0) * 18) }}>
                <input
                  type="checkbox"
                  checked={value.includes(o.id)}
                  onChange={(e) =>
                    onChange(e.target.checked ? [...value, o.id] : value.filter((x) => x !== o.id))
                  }
                />
                {o.label}
              </label>
            ))}
            {shown.length ? null : <p className="muted">Bulunamadı</p>}
          </div>
          {value.length ? (
            <button type="button" className="pick-clear" onClick={() => onChange([])}>
              Seçimi kaldır
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
