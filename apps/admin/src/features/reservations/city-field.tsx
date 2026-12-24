import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { loadCities } from "./places.ts";
import { searchKey } from "../../lib/search.ts";

const MAX_SHOWN = 60;

/**
 * Türkiye dışı ülkelerde şehir: ülkenin şehir listesinden aranarak seçilir; listede yoksa yazılan değer
 * olduğu gibi kaydedilir (serbest metin). Erişilebilir combobox; klavye: ↓/↑, Enter, Esc.
 */
export function CityField({
  code,
  value,
  error,
  onChange,
}: {
  code: string | null;
  value: string;
  error?: string | undefined;
  onChange: (v: string) => void;
}) {
  const cities = useQuery({
    queryKey: ["cities", code],
    queryFn: () => loadCities(code ?? ""),
    enabled: !!code,
    staleTime: Infinity,
  });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listRef = useRef<HTMLUListElement>(null);
  const id = useId();
  const listId = `${id}-list`;
  const term = searchKey(value);
  const results = useMemo(() => {
    const all = cities.data ?? [];
    if (!term) return all.slice(0, MAX_SHOWN);
    const starts: string[] = [];
    const contains: string[] = [];
    for (const c of all) {
      const k = searchKey(c);
      if (k.startsWith(term)) starts.push(c);
      else if (k.includes(term)) contains.push(c);
      if (starts.length >= MAX_SHOWN) break;
    }
    return [...starts, ...contains].slice(0, MAX_SHOWN);
  }, [cities.data, term]);
  const exact = results.length === 1 && searchKey(results[0] ?? "") === term;
  const show = open && results.length > 0 && !exact;
  const optionId = (i: number) => `${id}-o${i}`;
  useEffect(() => {
    if (!show || active < 0) return;
    listRef.current?.querySelector(`#${CSS.escape(optionId(active))}`)?.scrollIntoView?.({
      block: "nearest",
    });
  }, [active, show]);
  const choose = (c: string) => {
    onChange(c);
    setOpen(false);
    setActive(-1);
  };
  const hint = cities.data?.length
    ? "Listeden seçin; listede yoksa yazabilirsiniz."
    : "Şehri yazın.";
  return (
    <div className={`field city-field ${error ? "field-error" : ""}`}>
      <label htmlFor={id}>Şehir</label>
      <div className="city-field-box">
        <input
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          maxLength={80}
          aria-autocomplete="list"
          aria-expanded={show}
          aria-controls={listId}
          aria-activedescendant={show && active >= 0 ? optionId(active) : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-${error ? "err" : "hint"}`}
          placeholder={cities.isPending && code ? "Yükleniyor…" : "Şehir arayın…"}
          value={value}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onBlur={(e) => {
            if (e.relatedTarget && listRef.current?.contains(e.relatedTarget as Node)) return;
            setOpen(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setActive((a) => (results.length ? (a + 1) % results.length : -1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => (results.length ? (a - 1 + results.length) % results.length : -1));
            } else if (e.key === "Enter" && show && active >= 0) {
              e.preventDefault();
              const c = results[active];
              if (c) choose(c);
            } else if (e.key === "Escape" && show) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            }
          }}
        />
        {show ? (
          <ul ref={listRef} id={listId} role="listbox" aria-label="Şehirler" className="city-list">
            {results.map((c, i) => (
              <li
                key={c}
                id={optionId(i)}
                role="option"
                aria-selected={c === value}
                className={i === active ? "is-active" : undefined}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(c)}
              >
                {c}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {error ? (
        <p className="field-msg" id={`${id}-err`} role="alert">
          {error}
        </p>
      ) : (
        <p className="field-hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
    </div>
  );
}
