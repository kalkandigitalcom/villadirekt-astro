import { useId, useState, type ReactNode } from "react";
import { Icon } from "./icon.tsx";

/* T5 — Liste ekranlarının ortak filtre parçaları: arama kutusu, durum sekmeleri, etkin filtre çipleri. */

/** Arama: Enter veya alan dışına çıkınca uygulanır (her tuşta istek atılmaz). */
export function SearchBox({
  label,
  placeholder,
  value,
  onCommit,
  live = false,
}: {
  label: string;
  placeholder?: string;
  value: string;
  onCommit: (v: string | undefined) => void;
  /** Yazdıkça süzer (liste zaten tarayıcıdaysa); yoksa Enter ya da alandan çıkınca aranır. */
  live?: boolean;
}) {
  const id = useId();
  return (
    <div className="searchbox">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <svg
        width="17"
        height="17"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        id={id}
        type="search"
        {...(live
          ? { value, onChange: (e) => onCommit(e.target.value || undefined) }
          : { key: value, defaultValue: value })}
        placeholder={placeholder}
        onKeyDown={(e) => {
          if (!live && e.key === "Enter")
            onCommit((e.target as HTMLInputElement).value.trim() || undefined);
        }}
        onBlur={(e) =>
          !live && e.target.value.trim() !== value && onCommit(e.target.value.trim() || undefined)
        }
      />
    </div>
  );
}

export function StatusTabs<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | undefined;
  options: { value: T | undefined; label: string; count?: number | undefined; tone?: string }[];
  onChange: (v: T | undefined) => void;
}) {
  return (
    <div className="status-tabs" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value ?? "all"}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          className={o.tone ? `tone-${o.tone}` : undefined}
          onClick={() => onChange(o.value)}
        >
          {o.tone ? <i aria-hidden /> : null}
          {o.label}
          {o.count !== undefined ? (
            <span className="status-tab-count">{o.count.toLocaleString("tr-TR")}</span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

export function FilterChips({
  chips,
  onClearAll,
}: {
  chips: { key: string; label: ReactNode; onRemove: () => void }[];
  onClearAll: () => void;
}) {
  if (!chips.length) return null;
  return (
    <div className="filter-chips" aria-label="Etkin filtreler">
      {chips.map((c) => (
        <span key={c.key} className="filter-chip">
          {c.label}
          <button type="button" aria-label="Filtreyi kaldır" onClick={c.onRemove}>
            <Icon name="x" />
          </button>
        </span>
      ))}
      <button type="button" className="btn btn-ghost btn-sm" onClick={onClearAll}>
        Filtreleri temizle
      </button>
    </div>
  );
}

/** Konaklama tarihi: "21 Kas → 26 Kas · 5 gece" (takvim günü, saat dilimi kayması yok). */
const MONTHS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
export function dayMonth(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return { day: String(Number(d)), month: MONTHS[Number(m) - 1] ?? "", year: y ?? "" };
}
export function StayDates({
  checkIn,
  checkOut,
  nights,
}: {
  checkIn: string;
  checkOut: string;
  nights?: number;
}) {
  const a = dayMonth(checkIn);
  const b = dayMonth(checkOut);
  return (
    <span className="stay-dates">
      <span>
        {a.day} {a.month}
        {a.year !== b.year ? ` ${a.year}` : ""}
      </span>
      <Icon name="arrow-right" size={13} />
      <span className="sr-only">ile</span>
      <span>
        {b.day} {b.month} {b.year}
      </span>
      {nights !== undefined ? <span className="stay-nights">{nights} gece</span> : null}
    </span>
  );
}

/**
 * Ek filtreler: masaüstünde her zaman açık; dar ekranda "Filtreler" düğmesiyle açılır (liste ekranı kısa
 * kalsın). Etkin filtre sayısı düğmede görünür.
 */
export function MoreFilters({ active, children }: { active: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button
        type="button"
        className="btn btn-sm more-filters-toggle"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden
        >
          <path d="M4 6h16M7 12h10M10 18h4" />
        </svg>
        Filtreler{active ? <span className="status-tab-count">{active}</span> : null}
      </button>
      <div id={id} className={`more-filters ${open ? "is-open" : ""}`}>
        {children}
      </div>
    </>
  );
}
