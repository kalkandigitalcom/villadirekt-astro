import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { get } from "../../lib/api.ts";
import { villaLabel } from "./hooks.ts";
import type { VillaOption } from "./types.ts";
import { Icon } from "../../components/icon.tsx";

/** Türkçe duyarsız arama anahtarı: küçük harf + aksan/şapka farkı yok (Kamile = kâmile, Şirin = sirin). */
export const searchKey = (t: string) =>
  t
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

interface VillaCover {
  id: string;
  coverUrl: string | null;
}

/**
 * Aramalı villa seçimi (erişilebilir combobox; bağımlılık yok). Liste mevcut villa seçenekleri ucundan gelir
 * (tam liste, istemcide süzülür). Kapak küçük görselleri villa listesinden alınır (yalnız `villas.view` yetkisinde;
 * yoksa baş harf gösterilir). Klavye: ↓/↑ gezinme, Enter seçme, Esc kapatma.
 */
export function VillaSearch({
  villas,
  loading,
  value,
  withCovers,
  onSelect,
  label = "Villa",
  error,
  required,
  compact,
  emptyLabel,
}: {
  villas: VillaOption[];
  loading: boolean;
  value: string;
  withCovers: boolean;
  onSelect: (id: string) => void;
  label?: string;
  error?: string | undefined;
  required?: boolean;
  /** Formlarda diğer alanlarla aynı yükseklik. */
  compact?: boolean;
  /**
   * Filtre kullanımı: seçim boşken gösterilen yazı (ör. "Tüm villalar"). Verilirse temizle düğmesi seçimi de
   * kaldırır (onSelect("")).
   */
  emptyLabel?: string;
}) {
  const selected = villas.find((v) => v.id === value) ?? null;
  const selectedLabel = selected ? villaLabel(selected) : "";
  const [query, setQuery] = useState<string | null>(null); // null = yazılmıyor (seçili ad gösterilir)
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const labelId = useId();
  const covers = useQuery({
    queryKey: ["villas", "covers"],
    queryFn: async () =>
      (await get<{ items: VillaCover[] }>("/villas?status=all&sort=title_asc&limit=100")).items,
    enabled: withCovers && open,
    staleTime: 5 * 60_000,
  });
  const coverOf = useMemo(
    () => new Map((covers.data ?? []).map((c) => [c.id, c.coverUrl])),
    [covers.data],
  );
  const term = searchKey(query ?? "");
  const results = useMemo(
    () =>
      villas.filter(
        (v) =>
          !term ||
          searchKey(v.realTitle ?? "").includes(term) ||
          searchKey(v.title ?? "").includes(term),
      ),
    [villas, term],
  );
  const optionId = (i: number) => `${listId}-o${i}`;
  const close = (restore = true) => {
    setOpen(false);
    if (restore) setQuery(null);
  };
  const choose = (v: VillaOption) => {
    onSelect(v.id);
    setQuery(null);
    setOpen(false);
  };
  const move = (d: number) => {
    if (!open) setOpen(true);
    setActive((a) => {
      const n = results.length;
      return n ? (a + d + n) % n : 0;
    });
  };
  // Klavyeyle gezilen sonuç görünür alanda kalsın.
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector(`#${CSS.escape(optionId(active))}`)?.scrollIntoView?.({
      block: "nearest",
    });
  }, [active, open]);
  const shown = query ?? selectedLabel;
  return (
    <div className={`villa-search ${compact ? "is-compact" : ""} ${error ? "field-error" : ""}`}>
      <label id={labelId} htmlFor={`${listId}-in`} className="field-label">
        {label}
        {required ? <span aria-hidden> *</span> : null}
      </label>
      <div className="villa-search-box">
        <svg className="villa-search-icon" viewBox="0 0 20 20" aria-hidden width="18" height="18">
          <circle cx="9" cy="9" r="6" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path d="m13.5 13.5 4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
        <input
          ref={inputRef}
          id={`${listId}-in`}
          type="text"
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          aria-autocomplete="list"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${listId}-err` : undefined}
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && results.length ? optionId(active) : undefined}
          placeholder={emptyLabel ?? "Villa adı ile arayın..."}
          value={shown}
          onFocus={(e) => e.currentTarget.select()}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onBlur={(e) => {
            // Liste içine tıklama (seçim) blur'dan sonra gelir: listeye geçiliyorsa kapatma.
            if (e.relatedTarget && listRef.current?.contains(e.relatedTarget as Node)) return;
            close();
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              move(open ? 1 : 0);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              move(-1);
            } else if (e.key === "Enter" && open) {
              e.preventDefault();
              const v = results[active];
              if (v) choose(v);
            } else if (e.key === "Escape" && open) {
              e.preventDefault();
              e.stopPropagation();
              close();
            }
          }}
        />
        {shown ? (
          <button
            type="button"
            className="villa-search-clear"
            aria-label={emptyLabel ? "Villa seçimini kaldır" : "Aramayı temizle"}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (emptyLabel) {
                onSelect("");
                setQuery(null);
                setOpen(false);
                return;
              }
              setQuery("");
              setActive(0);
              setOpen(true);
              inputRef.current?.focus();
            }}
          >
            <Icon name="x" />
          </button>
        ) : null}
        {open ? (
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-labelledby={labelId}
            className="villa-search-list"
          >
            {loading ? (
              <li className="villa-search-empty" role="presentation">
                Yükleniyor…
              </li>
            ) : results.length === 0 ? (
              <li className="villa-search-empty" role="presentation">
                Villa bulunamadı
              </li>
            ) : (
              results.map((v, i) => {
                const name = villaLabel(v);
                const cover = coverOf.get(v.id);
                return (
                  <li
                    key={v.id}
                    id={optionId(i)}
                    role="option"
                    aria-selected={v.id === value}
                    className={`villa-search-opt ${i === active ? "is-active" : ""}`}
                    onMouseEnter={() => setActive(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(v)}
                  >
                    <span className="villa-search-thumb" aria-hidden>
                      {cover ? (
                        <img src={cover} alt="" loading="lazy" />
                      ) : (
                        name
                          .replace(/^villa\s+/i, "")
                          .slice(0, 1)
                          .toLocaleUpperCase("tr")
                      )}
                    </span>
                    <span className="villa-search-text">
                      <span className="villa-search-name">{name}</span>
                      {v.title && v.title !== name ? (
                        <span className="villa-search-sub">{v.title}</span>
                      ) : null}
                      {v.isActive === false ? (
                        <span className="villa-search-sub">Taslak</span>
                      ) : null}
                    </span>
                    {v.id === value ? (
                      <span className="villa-search-check" aria-hidden>
                        <Icon name="check" />
                      </span>
                    ) : null}
                  </li>
                );
              })
            )}
          </ul>
        ) : null}
      </div>
      {error ? (
        <p className="field-msg" id={`${listId}-err`} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
