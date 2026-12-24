import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type SelectHTMLAttributes,
} from "react";
import { searchKey } from "../lib/search.ts";
import { Icon } from "./icon.tsx";

/** Bu sayıdan çok seçeneği olan seçim kutuları yazarak aranabilir açılır; kısa listeler olduğu gibi kalır. */
export const SEARCH_FROM = 8;

export interface SelectOption {
  value: string;
  label: string;
}
interface Entry {
  value: string;
  name: string;
  /** Üst kayıtlar ("Antalya › Kaş"); yalnız "— " ile girintilenmiş listelerde (bölgeler). */
  path: string;
  depth: number;
  key: string;
  pathKey: string;
}

/** Girintili etiketlerden ("— — İslamlar") ad, seviye ve üst kayıt yolunu çıkarır. */
export function toEntries(options: readonly SelectOption[]): Entry[] {
  const parents: string[] = [];
  return options.map((o) => {
    let indent = /^(?:— )*/.exec(o.label)?.[0] ?? "";
    if (indent.length / 2 > parents.length) indent = ""; // üstü yok: çizgi, girinti değil adın parçası
    const depth = indent.length / 2;
    const name = o.label.slice(indent.length);
    const path = parents.slice(0, depth).join(" › ");
    parents.length = depth;
    parents[depth] = name;
    return { value: o.value, name, path, depth, key: searchKey(name), pathKey: searchKey(path) };
  });
}

/** Önce adı yazılanla başlayanlar, sonra adında geçenler, en sonda üst kaydında geçenler. */
export function searchEntries(entries: Entry[], query: string): Entry[] {
  const words = searchKey(query).split(/\s+/).filter(Boolean);
  const first = words[0];
  if (first === undefined) return entries;
  const starts: Entry[] = [];
  const named: Entry[] = [];
  const inPath: Entry[] = [];
  for (const e of entries) {
    if (words.every((w) => e.key.includes(w))) (e.key.startsWith(first) ? starts : named).push(e);
    else if (words.every((w) => e.key.includes(w) || e.pathKey.includes(w))) inPath.push(e);
  }
  return [...starts, ...named, ...inPath];
}

const POPOVER =
  typeof HTMLElement !== "undefined" && typeof HTMLElement.prototype.showPopover === "function";

/**
 * Yazarak aranabilen seçim kutusu. Alanın kendisi gerçek `<select>` olarak kalır (etiket, form değeri, hata,
 * `onChange` aynen); yalnız açılan liste arama kutulu panelle değişir. Panel üst katmanda açılır: modal ve
 * çekmece içinde kırpılmaz. Klavye: ↓/Enter veya harf yazınca açılır, ↑/↓ gezinir, Enter seçer, Esc kapatır.
 */
export function SearchSelect({
  label,
  options,
  ...select
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string; options: SelectOption[] }) {
  const ref = useRef<HTMLSelectElement>(null);
  const entries = useMemo(() => toEntries(options), [options]);
  const [seed, setSeed] = useState<string | null>(null); // null = kapalı
  const close = useCallback((refocus: boolean) => {
    setSeed(null);
    if (refocus) ref.current?.focus();
  }, []);
  const choose = (value: string) => {
    const el = ref.current;
    close(true);
    if (!el || el.value === value) return;
    el.value = value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  return (
    <div className="ss">
      <select
        ref={ref}
        {...select}
        onKeyDown={(e) => {
          select.onKeyDown?.(e);
          if (e.ctrlKey || e.metaKey) return;
          const typed = e.key.length === 1 && e.key !== " ";
          if (!typed && ![" ", "Enter", "ArrowDown", "ArrowUp"].includes(e.key)) return;
          e.preventDefault();
          setSeed(typed ? e.key : "");
        }}
      >
        {entries.map((e) => (
          <option key={e.value} value={e.value}>
            {e.path ? `${e.name} (${e.path})` : e.name}
          </option>
        ))}
      </select>
      {select.disabled ? null : (
        // Fare/dokunma: tarayıcının kendi listesi yerine arama paneli. Klavye ve ekran okuyucu <select>'i kullanır.
        <button
          type="button"
          className="ss-hit"
          tabIndex={-1}
          aria-hidden
          onClick={() => (seed === null ? setSeed("") : close(true))}
        />
      )}
      {seed !== null && !select.disabled ? (
        <Panel
          label={label}
          options={options}
          value={String(select.value ?? "")}
          seed={seed}
          anchor={ref}
          onChoose={choose}
          onClose={close}
        />
      ) : null}
    </div>
  );
}

function Panel({
  label,
  options,
  value,
  seed,
  anchor,
  onChoose,
  onClose,
}: {
  label: string;
  options: SelectOption[];
  value: string;
  seed: string;
  anchor: React.RefObject<HTMLSelectElement | null>;
  onChoose: (value: string) => void;
  onClose: (refocus: boolean) => void;
}) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState(seed);
  const entries = useMemo(() => toEntries(options), [options]);
  const results = useMemo(() => searchEntries(entries, query), [entries, query]);
  const searching = query.trim() !== "";
  const [active, setActive] = useState(() =>
    seed
      ? 0
      : Math.max(
          0,
          options.findIndex((o) => o.value === value),
        ),
  );
  const current = Math.min(active, results.length - 1);

  const place = useCallback(() => {
    const el = ref.current;
    const a = anchor.current;
    if (!el || !a) return;
    const vv = window.visualViewport;
    const top0 = vv?.offsetTop ?? 0;
    const vh = vv?.height ?? window.innerHeight;
    if (window.innerWidth <= 640) {
      // Telefonda klavye yer kaplar: panel görünen alanın üstüne oturur.
      Object.assign(el.style, {
        left: "8px",
        width: `${window.innerWidth - 16}px`,
        top: `${top0 + 8}px`,
        maxHeight: `${Math.min(vh - 16, 520)}px`,
      });
      return;
    }
    const r = a.getBoundingClientRect();
    const width = Math.min(Math.max(r.width, 300), window.innerWidth - 16);
    const below = top0 + vh - r.bottom - 14;
    const above = r.top - top0 - 14;
    const up = below < 280 && above > below;
    const max = Math.min(400, Math.max(160, up ? above : below));
    el.style.width = `${width}px`;
    el.style.maxHeight = `${max}px`;
    el.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - width - 8))}px`;
    // Yukarı açılırken ilk boyunu korur: sonuç azaldıkça arama kutusu yazarken yer değiştirmesin.
    if (up) {
      el.style.height ||= `${el.offsetHeight}px`;
      el.style.top = `${r.top - 6 - el.offsetHeight}px`;
    } else {
      el.style.height = "";
      el.style.top = `${r.bottom + 6}px`;
    }
  }, [anchor]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (POPOVER && el && !el.matches(":popover-open")) el.showPopover();
    place();
    input.current?.focus({ preventScroll: true });
  }, [place]);
  useLayoutEffect(place, [place, results.length]);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor.current?.parentElement?.contains(t)) return;
      onClose(false);
    };
    const vv = window.visualViewport;
    document.addEventListener("pointerdown", down, true);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    vv?.addEventListener("resize", place);
    vv?.addEventListener("scroll", place);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      vv?.removeEventListener("resize", place);
      vv?.removeEventListener("scroll", place);
    };
  }, [anchor, onClose, place]);

  // Seçili / klavyeyle gezilen satır görünür kalsın (yalnız liste kayar, sayfa değil).
  useEffect(() => {
    const ul = list.current;
    const li = ul?.children[current] as HTMLElement | undefined;
    if (!ul || !li) return;
    if (li.offsetTop < ul.scrollTop) ul.scrollTop = li.offsetTop - 6;
    else if (li.offsetTop + li.offsetHeight > ul.scrollTop + ul.clientHeight)
      ul.scrollTop = li.offsetTop + li.offsetHeight - ul.clientHeight + 6;
  }, [current, results]);

  const move = (d: number) => {
    const n = results.length;
    if (n) setActive((current + d + n) % n);
  };
  return (
    <div
      ref={ref}
      className="ss-pop"
      {...(POPOVER ? { popover: "manual" as const } : {})}
      role="dialog"
      aria-label={`${label} seçimi`}
      // Arama metni formun değişikliği sayılmasın.
      onChange={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "ArrowDown") move(1);
        else if (e.key === "ArrowUp") move(-1);
        else if (e.key === "Enter") {
          const hit = results[current];
          if (hit) onChoose(hit.value);
        } else if (e.key === "Escape") onClose(true);
        else if (e.key === "Tab") {
          onClose(true); // odak alana döner, Tab oradan sonraki alana geçer
          return;
        } else return;
        e.preventDefault();
      }}
    >
      <div className="ss-search">
        <svg viewBox="0 0 20 20" aria-hidden width="16" height="16">
          <circle cx="9" cy="9" r="6" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path d="m13.5 13.5 4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
        <input
          ref={input}
          type="text"
          role="combobox"
          aria-label={`${label}: yazarak arayın`}
          aria-autocomplete="list"
          aria-expanded
          aria-controls={`${id}-list`}
          aria-activedescendant={results.length ? `${id}-${current}` : undefined}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          placeholder="Yazarak arayın"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
        />
      </div>
      {results.length === 0 ? (
        <p className="ss-empty" role="status">
          “{query.trim()}” bulunamadı.
        </p>
      ) : (
        <ul
          ref={list}
          id={`${id}-list`}
          role="listbox"
          aria-label={`${label} seçenekleri`}
          className="ss-list"
        >
          {results.map((e, i) => (
            <li
              key={e.value}
              id={`${id}-${i}`}
              role="option"
              aria-selected={e.value === value}
              className={`ss-opt ${i === current ? "is-active" : ""}`}
              style={searching ? undefined : { paddingInlineStart: 12 + e.depth * 18 }}
              onPointerMove={() => i !== current && setActive(i)}
              onMouseDown={(ev) => ev.preventDefault()}
              onClick={() => onChoose(e.value)}
            >
              <span className="ss-name">
                {e.name}
                {searching && e.path ? <small>{e.path}</small> : null}
              </span>
              {e.value === value ? <Icon name="check" size={15} /> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
