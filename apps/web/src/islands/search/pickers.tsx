import {
  addMonths,
  calendarDate,
  compareDates,
  DEFAULT_MAX_STAY_NIGHTS,
  nightCount,
  dateRange,
  startOfMonth,
  type CalendarDate,
} from "@villa/domain";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { fill, formatShortDate, t } from "../../lib/i18n.ts";
import { Calendar } from "../booking/Calendar.tsx";
import { initialSelection, selectDay, type Selection, type WebCalendar } from "../booking/model.ts";
import {
  buildRegionTree,
  isCovered,
  isPartial,
  matchRegions,
  normalizeSelection,
  orderedSelection,
  toggleRegion,
  type FlatRegion,
  type RegionNode,
} from "../../lib/region-tree.ts";
import { moveRow, RegionPanel } from "./RegionPanel.tsx";

/**
 * Arama çubuğu seçicileri: alana basınca açılan küçük pencere (tarayıcının tarih/seçim kutusu yerine).
 * Değerler gizli alanlarla GET formuna gider; boşken alan gönderilmez (adres temiz kalır).
 * Pencere dışına tıklama veya Esc kapatır; odak alana döner.
 */

/** Açık pencere: dışarı tıklama ve Esc ile kapanır. */
function usePopover() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  // Açılan pencere ekranın altında kalıyorsa görünür alana kaydır (mobilde takvim).
  useEffect(() => {
    const el = open ? root.current?.querySelector(".pk-pop") : null;
    if (el && typeof el.scrollIntoView === "function")
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [open]);
  const close = (focus = true) => {
    setOpen(false);
    if (focus) button.current?.focus();
  };
  return { open, setOpen, root, button, close };
}

interface FieldProps {
  className: string;
  icon: ReactNode;
  label: string;
  value: string | null;
  placeholder: string;
  popId: string;
  open: boolean;
  onToggle: () => void;
  buttonRef: React.RefObject<HTMLButtonElement | null>;
  variant: "bar" | "form";
}

/**
 * Alan düğmesi: etiket + seçili değer (yoksa yer tutucu). Çubukta bütün alan tıklanabilir; formda etiket kutunun
 * üstünde (diğer form alanları gibi) ve düğmenin adına bağlı.
 */
function FieldButton(p: FieldProps) {
  if (p.variant === "form")
    return (
      <>
        <span className="pk-flabel" id={`${p.popId}-l`}>
          {p.label}
        </span>
        <button
          ref={p.buttonRef}
          type="button"
          className="pk-input"
          aria-haspopup="dialog"
          aria-expanded={p.open}
          aria-controls={p.open ? p.popId : undefined}
          aria-labelledby={`${p.popId}-l ${p.popId}-v`}
          onClick={p.onToggle}
        >
          <span id={`${p.popId}-v`} className={p.value ? "sb-val" : "sb-val is-empty"}>
            {p.value ?? p.placeholder}
          </span>
        </button>
      </>
    );
  return (
    <button
      ref={p.buttonRef}
      type="button"
      className={p.className}
      aria-haspopup="dialog"
      aria-expanded={p.open}
      aria-controls={p.open ? p.popId : undefined}
      onClick={p.onToggle}
    >
      {p.icon}
      <span className="sb-text">
        <span className="sb-label">{p.label}</span>
        <span className={p.value ? "sb-val" : "sb-val is-empty"}>{p.value ?? p.placeholder}</span>
      </span>
    </button>
  );
}

export interface PickOption {
  slug: string;
  name: string;
  /** Ağaç girintisi (bölgeler); düz listelerde 0. */
  depth?: number;
}
/** Geriye dönük ad. */
export type RegionOption = PickOption;

const PIN = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12Z" />
    <circle cx="12" cy="10" r="2.5" />
  </svg>
);
const HOUSE = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M3 10.5 12 3l9 7.5" />
    <path d="M5 9v11h14V9" />
    <path d="M10 20v-6h4v6" />
  </svg>
);
const CAL = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="3" y="4.5" width="18" height="16" rx="2" />
    <path d="M3 9.5h18M8 2.5v4M16 2.5v4" />
  </svg>
);

interface MultiProps {
  locale: string;
  /** Form alanının adı (değerler virgülle tek alanda). */
  name: string;
  options: PickOption[];
  selected?: string[] | undefined;
  label: string;
  placeholder: string;
  icon: ReactNode;
  /** "bar": vitrin çubuğu alanı; "form": arama sayfası formu. */
  variant?: "bar" | "form";
  className?: string;
}

/** Çoklu seçim (onay kutulu liste). Liste API'den gelir: yalnız villası olan seçenekler. */
function MultiPicker(p: MultiProps) {
  const { locale, name, options, selected = [], variant = "bar" } = p;
  const L = t(locale);
  const id = useId();
  const pop = usePopover();
  const known = new Set(options.map((r) => r.slug));
  const [sel, setSel] = useState<string[]>(() => selected.filter((s) => known.has(s)));
  const names = options.filter((r) => sel.includes(r.slug)).map((r) => r.name);
  const summary =
    names.length === 0
      ? null
      : names.length === 1 || (names.length === 2 && names.join(", ").length <= 22)
        ? names.join(", ")
        : fill(L.regionsMore, { name: names[0] ?? "", n: names.length - 1 });
  const toggle = (slug: string, on: boolean) =>
    setSel((cur) => (on ? [...cur, slug] : cur.filter((s) => s !== slug)));
  return (
    <div className={`pk pk-${variant} ${p.className ?? ""}`} ref={pop.root}>
      <input type="hidden" name={name} value={sel.join(",")} disabled={sel.length === 0} />
      <FieldButton
        className="sb-field"
        icon={p.icon}
        label={p.label}
        value={summary}
        placeholder={p.placeholder}
        popId={`${id}-pop`}
        open={pop.open}
        onToggle={() => pop.setOpen(!pop.open)}
        buttonRef={pop.button}
        variant={variant}
      />
      {pop.open ? (
        <div className="pk-pop pk-regions" id={`${id}-pop`} role="dialog" aria-label={p.label}>
          {options.length === 0 ? <p className="pk-empty">{L.pickEmpty}</p> : null}
          <fieldset hidden={options.length === 0}>
            <legend className="sr-only">{p.label}</legend>
            <ul>
              {options.map((r) => (
                <li key={r.slug} style={{ paddingInlineStart: `${(r.depth ?? 0) * 18}px` }}>
                  <label>
                    <input
                      type="checkbox"
                      checked={sel.includes(r.slug)}
                      onChange={(e) => toggle(r.slug, e.target.checked)}
                    />
                    <span>{r.name}</span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          <div className="pk-foot">
            <button
              type="button"
              className="link-btn"
              disabled={sel.length === 0}
              onClick={() => setSel([])}
            >
              {L.clear}
            </button>
            <button type="button" className="pk-done" onClick={() => pop.close()}>
              {L.done}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

interface ListProps {
  locale: string;
  selected?: string[] | undefined;
  variant?: "bar" | "form";
}

/**
 * Çoklu bölge. Çubukta alan açılınca kendisi arama kutusu olur (yazdıkça liste süzülür); formda arama kutusu
 * pencerenin içindedir. Üst bölge altlarını kapsar.
 */
export function RegionPicker({
  locale,
  regions,
  selected = [],
  variant = "bar",
}: ListProps & { regions: FlatRegion[] }) {
  const L = t(locale);
  const id = useId();
  const pop = usePopover();
  const r = useRegionSelection(regions, selected);
  const nodes = useMemo(
    () => regions.flatMap((x) => r.tree.bySlug.get(x.slug) ?? []),
    [regions, r.tree],
  );
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);
  const { open, button } = pop;
  // Açılınca yazmaya hazır (dokunmatikte klavye listeyi örtmesin diye kendiliğinden odaklanmaz); kapanınca
  // odak alana döner ve arama temizlenir.
  useEffect(() => {
    if (open) {
      const touch = window.matchMedia?.("(pointer: coarse)").matches ?? false;
      if (!touch) input.current?.focus({ preventScroll: true });
    } else if (wasOpen.current) {
      setQuery("");
      if (document.activeElement === document.body) button.current?.focus({ preventScroll: true });
    }
    wasOpen.current = open;
  }, [open, button]);
  const names = r.slugs.map((s) => r.tree.bySlug.get(s)?.name ?? s);
  const summary =
    names.length === 0
      ? null
      : names.length === 1 || (names.length === 2 && names.join(", ").length <= 22)
        ? names.join(", ")
        : fill(L.regionsMore, { name: names[0] ?? "", n: names.length - 1 });
  const search = (
    <input
      ref={input}
      type="text"
      className={summary ? "rp-input has-sel" : "rp-input"}
      autoComplete="off"
      spellCheck={false}
      maxLength={60}
      value={query}
      placeholder={summary ?? L.whereTo}
      aria-label={L.rpSearch}
      aria-controls={`${id}-pop`}
      onChange={(e) => setQuery(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          // Enter formu göndermez: yazılan bölgenin ilk eşleşmesini seçer.
          e.preventDefault();
          const first = query.trim() ? matchRegions(nodes, query)[0] : undefined;
          if (first && !isCovered(first, r.sel)) r.toggle(first);
          if (first) pop.setOpen(false);
        } else moveRow(e, panel.current);
      }}
    />
  );
  return (
    <div className={`pk pk-${variant}`} ref={pop.root}>
      <input type="hidden" name="region" value={r.slugs.join(",")} disabled={!r.slugs.length} />
      {open && variant === "bar" ? (
        <div className="sb-field rp-field">
          {PIN}
          <span className="sb-text">
            <span className="sb-label">{L.destination}</span>
            {search}
          </span>
        </div>
      ) : (
        <FieldButton
          className="sb-field"
          icon={PIN}
          label={L.destination}
          value={summary}
          placeholder={variant === "form" ? L.anyRegion : L.whereTo}
          popId={`${id}-pop`}
          open={open}
          onToggle={() => pop.setOpen(!open)}
          buttonRef={button}
          variant={variant}
        />
      )}
      {open ? (
        <div className="pk-pop rp-pop" id={`${id}-pop`} role="dialog" aria-label={L.destination}>
          {variant === "form" ? <div className="rp-formsearch">{search}</div> : null}
          <RegionPanel
            locale={locale}
            nodes={nodes}
            sel={r.sel}
            query={query}
            onToggle={r.toggle}
            panelRef={panel}
          />
          <div className="pk-foot">
            <button type="button" className="link-btn" disabled={!r.slugs.length} onClick={r.clear}>
              {L.clear}
            </button>
            <button type="button" className="pk-done" onClick={() => pop.close()}>
              {L.done}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Bölge ağacı (üst/alt bölge): üst bölge işaretlenince altları da kapsanır (işaretli görünür); altlardan bazıları
 * seçiliyse üst bölge "kısmen" görünür. Alt bölgesi olan satır açılıp kapanır; yanında yayındaki villa sayısı.
 */
function RegionTreeList({
  locale,
  roots,
  sel,
  onToggle,
}: {
  locale: string;
  roots: RegionNode[];
  sel: ReadonlySet<string>;
  onToggle: (n: RegionNode) => void;
}) {
  const L = t(locale);
  const [open, setOpen] = useState<Set<string>>(() => {
    // Seçim içeren dallar (seçili üst bölge dahil) açık başlar.
    const o = new Set<string>();
    const walk = (n: RegionNode) => {
      if (n.children.length && (sel.has(n.slug) || isPartial(n, sel))) o.add(n.slug);
      n.children.forEach(walk);
    };
    roots.forEach(walk);
    return o;
  });
  const row = (n: RegionNode): ReactNode => {
    const covered = isCovered(n, sel);
    const partial = isPartial(n, sel);
    const isOpen = open.has(n.slug);
    const subId = `rt-${n.slug}`;
    return (
      <li key={n.slug} className={n.depth === 0 ? "rt-root" : undefined}>
        <div className={covered ? "rt-row is-on" : partial ? "rt-row is-part" : "rt-row"}>
          <label className="rt-label">
            <input
              type="checkbox"
              checked={covered}
              ref={(el) => {
                if (el) el.indeterminate = partial;
              }}
              onChange={() => onToggle(n)}
            />
            <span className="rt-name">{n.name}</span>
            {n.children.length > 0 && covered && sel.has(n.slug) ? (
              <span className="rt-all">{L.rtAll}</span>
            ) : null}
          </label>
          {n.count !== null ? <span className="rt-count">{n.count}</span> : null}
          {n.children.length > 0 ? (
            <button
              type="button"
              className="rt-tog"
              aria-expanded={isOpen}
              aria-controls={subId}
              aria-label={fill(isOpen ? L.rtCollapse : L.rtExpand, { name: n.name })}
              onClick={() =>
                setOpen((o) => {
                  const x = new Set(o);
                  if (x.has(n.slug)) x.delete(n.slug);
                  else x.add(n.slug);
                  return x;
                })
              }
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="m9 6 6 6-6 6" />
              </svg>
            </button>
          ) : null}
        </div>
        {n.children.length > 0 && isOpen ? (
          <ul className="rt-sub" id={subId}>
            {n.children.map(row)}
          </ul>
        ) : null}
      </li>
    );
  };
  return <ul className="rt">{roots.map(row)}</ul>;
}

function useRegionSelection(regions: FlatRegion[], selected: string[]) {
  const tree = useMemo(() => buildRegionTree(regions), [regions]);
  const [sel, setSel] = useState<Set<string>>(() => normalizeSelection(tree, selected));
  const slugs = orderedSelection(regions, sel);
  return {
    tree,
    sel,
    slugs,
    toggle: (n: RegionNode) => setSel((s) => toggleRegion(n, s)),
    clear: () => setSel(new Set()),
  };
}

/** Arama sayfası filtre panelindeki bölge ağacı (gizli `region` alanıyla GET formuna gider). */
export function RegionFilter({
  locale,
  regions,
  selected = [],
}: {
  locale: string;
  regions: FlatRegion[];
  selected?: string[] | undefined;
}) {
  const L = t(locale);
  const r = useRegionSelection(regions, selected);
  return (
    <fieldset className="sx-group rt-filter">
      <legend>
        {L.destination}{" "}
        <small>{r.slugs.length ? fill(L.sxSelected, { n: r.slugs.length }) : L.sxAll}</small>
      </legend>
      <input type="hidden" name="region" value={r.slugs.join(",")} disabled={!r.slugs.length} />
      <RegionTreeList locale={locale} roots={r.tree.roots} sel={r.sel} onToggle={r.toggle} />
    </fieldset>
  );
}

/** Çoklu villa tipi (seçilen tiplerin hepsine sahip villalar). */
export function TypePicker(props: ListProps & { types: PickOption[] }) {
  const L = t(props.locale);
  return (
    <MultiPicker
      {...props}
      name="type"
      options={props.types}
      label={L.villaType}
      placeholder={L.anyType}
      icon={HOUSE}
      className="pk-types"
    />
  );
}

interface DateProps {
  locale: string;
  /** İş saat diliminde bugün (sunucudan). */
  today: string;
  checkIn?: string | null | undefined;
  checkOut?: string | null | undefined;
  maxNights?: number | undefined;
  variant?: "bar" | "form";
  /** Seçimi izleyen form (teklif al); yalnız giriş seçiliyken çıkış null. */
  onChange?: ((checkIn: string | null, checkOut: string | null) => void) | undefined;
}

/** Giriş–çıkış aralığı: alana basınca takvim açılır; çıkış seçilince kapanır. */
export function DateRangePicker(props: DateProps) {
  const { locale, today, variant = "bar" } = props;
  const L = t(locale);
  const id = useId();
  const pop = usePopover();
  const cal = useMemo<WebCalendar>(
    () => ({
      today: calendarDate(today),
      maxNights: props.maxNights ?? DEFAULT_MAX_STAY_NIGHTS,
      minNights: null,
      orphanRuleEnabled: false,
      blocks: [],
      unpriced: [],
      pending: [],
    }),
    [today, props.maxNights],
  );
  const [sel, setSel] = useState<Selection>(() =>
    initialSelection(props.checkIn ?? null, props.checkOut ?? null),
  );
  const [month, setMonth] = useState<CalendarDate>(() => startOfMonth(sel.checkIn ?? cal.today));
  const [focus, setFocus] = useState<CalendarDate>(() => sel.checkIn ?? cal.today);
  const [months, setMonths] = useState(2);
  const [hint, setHint] = useState<string | null>(null);
  useEffect(() => {
    const update = () => setMonths(window.innerWidth >= 760 ? 2 : 1);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  const lastMonth = addMonths(startOfMonth(cal.today), 18);
  const nights =
    sel.checkIn && sel.checkOut ? nightCount(dateRange(sel.checkIn, sel.checkOut)) : null;
  const value =
    sel.checkIn && sel.checkOut
      ? `${formatShortDate(sel.checkIn, locale)} – ${formatShortDate(sel.checkOut, locale)}`
      : sel.checkIn
        ? `${formatShortDate(sel.checkIn, locale)} – …`
        : null;
  const onSelect = (day: CalendarDate) => {
    const r = selectDay(day, cal, sel);
    setSel(r.selection);
    props.onChange?.(r.selection.checkIn, r.selection.checkOut);
    setHint(r.problem === "TOO_LONG" ? fill(L.tooLongHint, { n: cal.maxNights }) : null);
    if (!r.problem && r.selection.checkIn && r.selection.checkOut) pop.close();
  };
  const toggle = () => {
    if (!pop.open) {
      const start = sel.checkIn ?? cal.today;
      setMonth(startOfMonth(compareDates(start, cal.today) < 0 ? cal.today : start));
      setFocus(start);
    }
    pop.setOpen(!pop.open);
  };
  return (
    <div className={`pk pk-${variant} pk-dates-wrap`} ref={pop.root}>
      <input type="hidden" name="checkIn" value={sel.checkIn ?? ""} disabled={!sel.checkOut} />
      <input type="hidden" name="checkOut" value={sel.checkOut ?? ""} disabled={!sel.checkOut} />
      <FieldButton
        className="sb-field"
        icon={CAL}
        label={L.dates}
        value={value}
        placeholder={L.datesPlaceholder}
        popId={`${id}-pop`}
        open={pop.open}
        onToggle={toggle}
        buttonRef={pop.button}
        variant={variant}
      />
      {pop.open ? (
        <div className="pk-pop pk-dates" id={`${id}-pop`} role="dialog" aria-label={L.dates}>
          <p className="pk-hint" role="status">
            {hint ??
              (sel.checkIn && !sel.checkOut
                ? L.pickCheckOut
                : nights
                  ? `${value} · ${nights} ${L.nights}`
                  : L.pickCheckIn)}
          </p>
          <Calendar
            locale={locale}
            cal={cal}
            selection={sel}
            month={month}
            months={months}
            lastMonth={lastMonth}
            focus={focus}
            onFocus={setFocus}
            onMonth={setMonth}
            onSelect={onSelect}
            hideLegend
            titleTag="h2"
          />
          <div className="pk-foot">
            <button
              type="button"
              className="link-btn"
              disabled={!sel.checkIn}
              onClick={() => {
                setSel({ checkIn: null, checkOut: null });
                setHint(null);
                props.onChange?.(null, null);
              }}
            >
              {L.clear}
            </button>
            <button type="button" className="pk-done" onClick={() => pop.close()}>
              {L.done}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const PEOPLE = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.2a6.5 6.5 0 0 1 3 5.8" />
  </svg>
);

interface GuestsProps {
  locale: string;
  /** Toplam kişi (adresten); yoksa "Farketmez". */
  guests?: number | null | undefined;
  /** Çocuk sayısı (React'in `children` adı ayrılmış olduğundan `kids`). */
  kids?: number | null | undefined;
  max?: number | undefined;
  variant?: "bar" | "form";
}

/**
 * Kişi: yetişkin ve çocuk ayrı seçilir. Arama kapasiteyi toplamla (`guests`) denetler; çocuk sayısı ayrıca gider
 * (`children`) ve detay/talep sayfasında korunur. Hiç seçilmezse kişi ölçütü yok.
 */
export function GuestsPicker(props: GuestsProps) {
  const { locale, variant = "bar" } = props;
  const L = t(locale);
  const id = useId();
  const pop = usePopover();
  const max = props.max ?? 50;
  const total0 = props.guests ?? 0;
  const kids0 = total0 > 0 ? Math.min(props.kids ?? 0, total0 - 1) : 0;
  const [adults, setAdults] = useState(total0 - kids0);
  const [kids, setKids] = useState(kids0);
  const total = adults + kids;
  const value =
    total === 0
      ? null
      : kids > 0
        ? `${fill(L.adultsCount, { n: adults })}, ${fill(L.childrenCount, { n: kids })}`
        : fill(L.guestsCount, { n: adults });
  const row = (
    label: string,
    age: string,
    n: number,
    min: number,
    set: (n: number) => void,
    less: string,
    more: string,
  ) => (
    <div className="pk-row">
      <span className="pk-row-text">
        <strong>{label}</strong>
        <small>{age}</small>
      </span>
      <span className="pk-stepper" role="group" aria-label={label}>
        <button type="button" aria-label={less} disabled={n <= min} onClick={() => set(n - 1)}>
          −
        </button>
        <output aria-live="polite">{n}</output>
        <button type="button" aria-label={more} disabled={total >= max} onClick={() => set(n + 1)}>
          +
        </button>
      </span>
    </div>
  );
  return (
    <div className={`pk pk-${variant} pk-guests`} ref={pop.root}>
      <input type="hidden" name="guests" value={total || ""} disabled={total === 0} />
      <input type="hidden" name="children" value={kids || ""} disabled={kids === 0} />
      <FieldButton
        className="sb-field"
        icon={PEOPLE}
        label={L.guests}
        value={value}
        placeholder={L.any}
        popId={`${id}-pop`}
        open={pop.open}
        onToggle={() => pop.setOpen(!pop.open)}
        buttonRef={pop.button}
        variant={variant}
      />
      {pop.open ? (
        <div className="pk-pop pk-people" id={`${id}-pop`} role="dialog" aria-label={L.guests}>
          {row(
            L.adults,
            L.adultsAge,
            adults,
            kids > 0 ? 1 : 0,
            setAdults,
            L.fewerAdults,
            L.moreAdults,
          )}
          {row(
            L.children,
            L.childrenAge,
            kids,
            0,
            // Çocuk eklenirken en az bir yetişkin olur.
            (n) => {
              setKids(n);
              if (n > 0 && adults === 0) setAdults(1);
            },
            L.fewerChildren,
            L.moreChildren,
          )}
          <div className="pk-foot">
            <button
              type="button"
              className="link-btn"
              disabled={total === 0}
              onClick={() => (setAdults(0), setKids(0))}
            >
              {L.clear}
            </button>
            <button type="button" className="pk-done" onClick={() => pop.close()}>
              {L.done}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export const POOL_FLAGS = ["heatedPool", "shelteredPool", "childPool", "indoorPool"] as const;
export type PoolFlag = (typeof POOL_FLAGS)[number];

interface AdvancedProps {
  locale: string;
  features: { id: string; name: string }[];
  /** Adresteki seçimler (liste ve arama sayfaları). */
  selected?: { flex: boolean; pools: PoolFlag[]; features: string[] } | undefined;
}

/**
 * Vitrin çubuğundaki ayar düğmesi: gelişmiş arama penceresi (esnek tarih ±3 gün, havuz seçenekleri, özellikler).
 * Seçimler pencere kapansa da gizli alanlarla forma gider; düğmede seçili sayı görünür.
 */
export function AdvancedPicker({ locale, features, selected }: AdvancedProps) {
  const L = t(locale);
  const id = useId();
  const pop = usePopover();
  const [flex, setFlex] = useState(selected?.flex ?? false);
  const [pools, setPools] = useState<PoolFlag[]>(selected?.pools ?? []);
  const [feats, setFeats] = useState<string[]>(selected?.features ?? []);
  const count = (flex ? 1 : 0) + pools.length + feats.length;
  const toggle = <T,>(list: T[], v: T, on: boolean) =>
    on ? [...list, v] : list.filter((x) => x !== v);
  const check = (
    label: string,
    checked: boolean,
    onChange: (on: boolean) => void,
    key?: string,
  ) => (
    <label key={key}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
  return (
    <div className="pk pk-adv" ref={pop.root}>
      <input type="hidden" name="flex" value="1" disabled={!flex} />
      {POOL_FLAGS.map((k) => (
        <input key={k} type="hidden" name={k} value="1" disabled={!pools.includes(k)} />
      ))}
      <input type="hidden" name="features" value={feats.join(",")} disabled={feats.length === 0} />
      <button
        ref={pop.button}
        type="button"
        className="sb-filters"
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        aria-controls={pop.open ? `${id}-pop` : undefined}
        title={L.moreFilters}
        onClick={() => pop.setOpen(!pop.open)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
          <circle cx="16" cy="6" r="2" />
          <circle cx="10" cy="12" r="2" />
          <circle cx="18" cy="18" r="2" />
        </svg>
        <span className="sr-only">{L.moreFilters}</span>
        {count ? <span className="pk-count">{count}</span> : null}
      </button>
      {pop.open ? (
        <div className="pk-pop pk-advpop" id={`${id}-pop`} role="dialog" aria-label={L.moreFilters}>
          <fieldset>
            <legend>{L.flexDatesLegend}</legend>
            {check(L.flexDates, flex, setFlex)}
          </fieldset>
          <fieldset>
            <legend>{L.poolOptions}</legend>
            <div className="pk-checks">
              {POOL_FLAGS.map((k) =>
                check(L[k], pools.includes(k), (on) => setPools((c) => toggle(c, k, on)), k),
              )}
            </div>
          </fieldset>
          {features.length > 0 ? (
            <fieldset>
              <legend>{L.features}</legend>
              <div className="pk-checks">
                {features.map((f) =>
                  check(
                    f.name,
                    feats.includes(f.id),
                    (on) => setFeats((c) => toggle(c, f.id, on)),
                    f.id,
                  ),
                )}
              </div>
            </fieldset>
          ) : null}
          <div className="pk-foot">
            <button
              type="button"
              className="link-btn"
              disabled={count === 0}
              onClick={() => (setFlex(false), setPools([]), setFeats([]))}
            >
              {L.clear}
            </button>
            <button type="button" className="pk-done" onClick={() => pop.close()}>
              {L.done}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
