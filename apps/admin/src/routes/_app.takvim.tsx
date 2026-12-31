import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { z } from "zod";
import { DateRangeField } from "../components/date-picker.tsx";
import { Drawer } from "../components/drawer.tsx";
import { useOccupancyOverlay } from "../features/reservations/occupancy-calendar.tsx";
import { StayDates } from "../components/filters.tsx";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { QueryView } from "../components/states.tsx";
import { ConfirmDialog } from "../components/confirm.tsx";
import { Button, KeyValue, Modal, TextAreaField, TextField } from "../components/ui.tsx";
import {
  daySplit,
  blockKind,
  blocksOn,
  monthGrid,
  monthStats,
  nightKind,
  shiftMonth,
  type CalBlock,
  type NightKind,
} from "../features/calendar.ts";
import { useVillaOptions, villaLabel } from "../features/reservations/hooks.ts";
import { useVillaCovers, VillaSearch } from "../features/reservations/villa-search.tsx";
import type { VillaOption } from "../features/reservations/types.ts";
import { IcalExportCard } from "../features/ical-export-card.tsx";
import type { VillaDetail } from "../features/villas/types.ts";
import { ApiError, del, errorMessage, get, post, put } from "../lib/api.ts";
import { useToast } from "../components/toast.tsx";
import { useCan } from "../lib/auth.ts";
import { addDaysIso, formatDate, RESERVATION_STATUS, todayIso, waited } from "../lib/format.ts";
import { channelNote, icalProblem, ReopenDialog } from "../features/closures.tsx";
import { rangeTr } from "../lib/dates.ts";
import { useAction } from "../lib/mutation.ts";
import { Icon } from "../components/icon.tsx";
import "../content.css";
import "../closures.css";
import "../calendar.css";

export const Route = createFileRoute("/_app/takvim")({
  validateSearch: z.object({
    villaId: z.string().optional(),
    month: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .optional()
      .catch(undefined), // bozuk adres sayfayı düşürmez: bu ay açılır
  }),
  component: guarded(["availability.view"], CalendarPage),
});

type Block = CalBlock;
interface CalendarView {
  blocks: Block[];
  conflicts: { externalBlockId: string; blockId: string }[];
}
interface Source {
  id: string;
  name: string;
  kind: "ical";
  icalUrl: string | null;
  isActive: boolean;
  lastSyncedAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  lastEventCount: number | null;
}

const WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
const KIND_LABEL: Record<NightKind, string> = {
  confirmed: "Onaylı rezervasyon",
  pending: "Onay bekleyen",
  owner: "Elle kapatma",
  external: "Airbnb, Booking gibi",
  free: "Boş",
};

const cap = (t: string) => t.charAt(0).toLocaleUpperCase("tr") + t.slice(1);
const monthTr = (month: string, style: "long" | "short") =>
  cap(
    new Date(`${month}-01T00:00:00Z`).toLocaleDateString("tr-TR", {
      month: style,
      ...(style === "long" ? { year: "numeric" } : {}),
      timeZone: "UTC",
    }),
  );

function chipText(b: Block) {
  if (b.kind === "reservation") return b.code ?? "Rezervasyon";
  if (b.kind === "owner") return b.note ?? "Kapalı";
  return b.sourceName ?? "Harici";
}
/** Takvimin üstünde okunan kısa ad: misafir, not ya da kanal. */
const barText = (b: Block) => (b.kind === "reservation" && b.guestName) || chipText(b);
function chipLabel(b: Block) {
  const dates = `${formatDate(b.checkIn)} – ${formatDate(b.checkOut)}`;
  if (b.kind === "reservation")
    return `${KIND_LABEL[blockKind(b)]} ${b.code ?? ""}, ${b.guestName ?? ""}, ${dates}`;
  // Görünen metinle başlar (erişilebilir ad görünen metni içermeli — WCAG 2.5.3).
  if (b.kind === "owner") return `${b.note ?? "Kapalı"} — yönetici blokajı, ${dates}`;
  return `iCal ${b.sourceName ?? "Harici"} — harici rezervasyon, ${dates}`;
}

interface Pick {
  from: string;
  to: string;
}

function CalendarPage() {
  const s = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const can = useCan();
  const villas = useVillaOptions(can("villas.view"));
  const villaId = s.villaId ?? "";
  const month = s.month ?? todayIso().slice(0, 7);
  const today = todayIso();
  const days = useMemo(() => monthGrid(month), [month]);
  const from = days[0] as string;
  const to = addDaysIso(days[41] as string, 1);
  const cal = useQuery({
    queryKey: ["calendar", villaId, from, to],
    queryFn: () => get<CalendarView>(`/villas/${villaId}/calendar?from=${from}&to=${to}`),
    enabled: Boolean(villaId),
  });
  const [blockDialog, setBlockDialog] = useState<Block | null>(null);
  const [selected, setSelected] = useState<Block | null>(null);
  const [opening, setOpening] = useState<Block | null>(null);
  /** Takvimden forma giden seçim; formdaki aralıklar da takvimde işaretlenir. */
  const [pick, setPick] = useState<Pick | null>(null);
  const [marked, setMarked] = useState<Pick[]>([]);
  const set = (p: { villaId?: string | undefined; month?: string | undefined }) =>
    void navigate({ search: (prev) => ({ ...prev, ...p }) });
  const chooseVilla = (id: string) => {
    setPick(null);
    setMarked([]);
    set({ villaId: id || undefined });
  };
  const monthName = monthTr(month, "long");
  const options = (villas.data ?? []).filter((v) => !v.deletedAt);
  const villaName = villas.data?.find((v) => v.id === villaId);
  const canClose = can("availability.create");
  const goMonth = (m: string) => set({ month: m === today.slice(0, 7) ? undefined : m });

  /** Boş güne basınca o gece seçilir; ikinci güne basınca aradaki geceler de katılır, dolu gece varsa baştan başlar. */
  const pickDay = (day: string, blocks: Block[]) => {
    const cur = marked.at(-1);
    const single = cur?.from && cur.to === addDaysIso(cur.from, 1) ? cur.from : null;
    if (single === day) return setPick({ from: "", to: "" });
    if (single) {
      const a = single < day ? single : day;
      const b = single < day ? day : single;
      let free = true;
      for (let n = a; n <= b; n = addDaysIso(n, 1))
        if (!["free", "pending"].includes(nightKind(blocks, n))) free = false;
      if (free) return setPick({ from: a, to: addDaysIso(b, 1) });
    }
    setPick({ from: day, to: addDaysIso(day, 1) });
  };
  const last = marked.filter((r) => r.from && r.to > r.from).at(-1);

  return (
    <RequirePermission perms={["availability.view"]}>
      <PageHeader
        title="Uygunluk Takvimi"
        subtitle="Villanın dolu ve boş gecelerini görün, tarihleri kapatın."
      />
      <div className="tv">
        <VillaBar
          villaId={villaId}
          search={
            <VillaSearch
              villas={options}
              loading={villas.isPending}
              value={villaId}
              withCovers={can("villas.view")}
              onSelect={chooseVilla}
            />
          }
        />
        {!villaId ? (
          <VillaTiles villas={options} withCovers={can("villas.view")} onSelect={chooseVilla} />
        ) : (
          <>
            <div className={`tv-grid ${canClose ? "has-form" : ""}`}>
              <section className="tv-cal" aria-label="Takvim">
                <header className="tv-head">
                  <h2>{monthName}</h2>
                  <div className="tv-nav" role="group" aria-label="Ay seçimi">
                    {month !== today.slice(0, 7) ? (
                      <button
                        type="button"
                        className="is-text"
                        onClick={() => goMonth(today.slice(0, 7))}
                      >
                        Bugün
                      </button>
                    ) : null}
                    <button
                      type="button"
                      aria-label="Önceki ay"
                      onClick={() => goMonth(shiftMonth(month, -1))}
                    >
                      <Icon name="chevron-left" />
                    </button>
                    <button
                      type="button"
                      aria-label="Sonraki ay"
                      onClick={() => goMonth(shiftMonth(month, 1))}
                    >
                      <Icon name="chevron-right" />
                    </button>
                    <span className="sr-only" aria-live="polite">
                      {monthName}
                    </span>
                  </div>
                </header>
                <YearStrip villaId={villaId} month={month} onMonth={goMonth} />
                <QueryView query={cal}>
                  {(c) => (
                    <MonthGrid
                      view={c}
                      days={days}
                      month={month}
                      monthName={monthName}
                      today={today}
                      marked={marked}
                      onOpen={setSelected}
                      onPick={canClose ? (d) => pickDay(d, c.blocks) : null}
                    />
                  )}
                </QueryView>
                {canClose ? (
                  <div className="tv-foot">
                    {last ? (
                      <>
                        <p role="status">
                          <strong>{rangeTr(last.from, last.to)}</strong>
                          {nightsBetween(last.from, last.to)} gece kapatılacak
                        </p>
                        <button type="button" onClick={focusBlockCard}>
                          Devam et
                        </button>
                      </>
                    ) : (
                      <p>Kapatmak için ilk ve son geceye basın.</p>
                    )}
                  </div>
                ) : null}
              </section>
              {canClose ? (
                <section className="tv-form" id="tarih-kapat" aria-labelledby="tarih-kapat-baslik">
                  <header>
                    <h2 id="tarih-kapat-baslik">Tarih kapat</h2>
                    <p>Takvimden boş günlere basın ya da tarihleri buraya yazın.</p>
                  </header>
                  <BlockCreateForm villaId={villaId} key={villaId} pick={pick} onRows={setMarked} />
                </section>
              ) : null}
            </div>
            <Channels villaId={villaId} key={`ch-${villaId}`} />
          </>
        )}
      </div>
      <BlockDrawer
        block={selected}
        onClose={() => setSelected(null)}
        onEdit={(b) => {
          setSelected(null);
          setBlockDialog(b);
        }}
        onReopen={(b) => {
          setSelected(null);
          setOpening(b);
        }}
      />
      {blockDialog ? (
        <BlockDialog villaId={villaId} block={blockDialog} onClose={() => setBlockDialog(null)} />
      ) : null}
      {opening ? (
        <ReopenDialog
          villa={villaName ? villaLabel(villaName) : "Villa"}
          range={rangeTr(opening.checkIn, opening.checkOut)}
          channel={opening.kind === "external" ? (opening.sourceName ?? "diğer site") : null}
          run={() =>
            opening.kind === "external"
              ? post(`/calendar/events/${opening.externalEventId}/deactivate`)
              : del(`/calendar/blocks/${opening.id}`)
          }
          onClose={() => setOpening(null)}
        />
      ) : null}
    </RequirePermission>
  );
}

const nightsBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Yılın 12 ayı: her ayın doluluğu ve tek basışla o aya geçiş. */
function YearStrip({
  villaId,
  month,
  onMonth,
}: {
  villaId: string;
  month: string;
  onMonth: (m: string) => void;
}) {
  const year = month.slice(0, 4);
  const q = useQuery({
    queryKey: ["calendar", villaId, "year", year],
    queryFn: () =>
      get<CalendarView>(
        `/villas/${villaId}/calendar?from=${year}-01-01&to=${Number(year) + 1}-01-01`,
      ),
  });
  // Dar ekranda aylar yana kayar: seçili ay görünür başlar.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = box.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (box.current && on)
      box.current.scrollLeft = on.offsetLeft - box.current.clientWidth / 2 + 29;
  }, [month]);
  return (
    <div ref={box} className="tv-year" role="group" aria-label={`${year} ayları`}>
      {Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`).map(
        (m) => {
          const st = q.data ? monthStats(q.data.blocks, m) : null;
          const rate = st ? Math.round(st.rate * 100) : 0;
          return (
            <button
              key={m}
              type="button"
              aria-pressed={m === month}
              aria-label={`${monthTr(m, "long")}${st ? `, ${st.busy} gece dolu` : ""}`}
              title={st ? `${st.busy} gece dolu` : undefined}
              onClick={() => onMonth(m)}
            >
              {monthTr(m, "short")}
              <i aria-hidden>
                <b style={{ width: `${rate}%` }} />
              </i>
            </button>
          );
        },
      )}
    </div>
  );
}

const LEGEND: NightKind[] = ["confirmed", "pending", "owner", "external", "free"];

function MonthGrid({
  view: c,
  days,
  month,
  monthName,
  today,
  marked,
  onOpen,
  onPick,
}: {
  view: CalendarView;
  days: string[];
  month: string;
  monthName: string;
  today: string;
  marked: Pick[];
  onOpen: (b: Block) => void;
  /** Boş geceye basılınca (yetki yoksa null). */
  onPick: ((day: string) => void) | null;
}) {
  const conflictIds = new Set(c.conflicts.flatMap((x) => [x.blockId, x.externalBlockId]));
  const st = monthStats(c.blocks, month);
  // O gecenin görünen kaydı: zeminin rengiyle aynı tür (üst üste binmede öncelikli olan).
  const shown = (day: string) => {
    const k = nightKind(c.blocks, day);
    return blocksOn(c.blocks, day).find((b) => blockKind(b) === k) ?? null;
  };
  /** Önceki hücre bu kaydın çapraz başlayan ilk günüyse ad buradan başlar. */
  const startsSplit = (week: string[], col: number) =>
    col > 0 && Boolean(daySplit(c.blocks, week[col - 1] as string)?.in);
  return (
    <>
      {c.conflicts.length ? (
        <div className="alert alert-warning" role="status">
          {c.conflicts.length} tarihte hem sizde hem diğer sitede kayıt var (kesik çerçeveli
          günler). İki rezervasyonu da kontrol edin.
        </div>
      ) : null}
      <div className="tv-key">
        <p>
          <strong>%{Math.round(st.rate * 100)}</strong> dolu
        </p>
        <ul aria-label="Gösterim">
          {LEGEND.map((k) => (
            <li key={k} className={st.count[k] ? "" : "is-zero"}>
              <i className={`sw sw-${k}`} aria-hidden />
              <span>{KIND_LABEL[k]}</span>
              <b>{st.count[k]} gece</b>
            </li>
          ))}
        </ul>
      </div>
      <div className="cal" role="grid" aria-label={`${monthName} takvimi`}>
        <div className="cal-row" role="row">
          {WEEKDAYS.map((w) => (
            <div key={w} className="cal-head" role="columnheader">
              {w}
            </div>
          ))}
        </div>
        {weeks(days).map((week, wi) => (
          <div key={wi} className="cal-row" role="row">
            {week.map((day, col) => {
              const items = blocksOn(c.blocks, day);
              const kind = nightKind(c.blocks, day);
              // Sınır günü çapraz bölünür: sol üst sabah (çıkış), sağ alt öğleden sonra (giriş).
              const split = daySplit(c.blocks, day);
              const splitText = !split
                ? ""
                : split.out && split.in
                  ? `, devir günü: ${chipText(split.out)} çıkış, ${chipText(split.in)} giriş`
                  : split.out
                    ? `, çıkış günü: ${chipText(split.out)} — aynı gün giriş yapılabilir`
                    : `, giriş günü: ${chipText(split.in as Block)} — bu güne kadar kalınıp çıkış yapılabilir`;
              const pickable = onPick && kind === "free" && day >= today;
              const block = shown(day);
              const target = block ?? split?.out ?? null;
              const conflict = items.some((b) => conflictIds.has(b.id));
              const picked = marked.some((r) => r.from && r.to && r.from <= day && day < r.to);
              // Aynı kaydın geceleri hafta içinde tek şerit gibi birleşir.
              const same = (c2: number) => block !== null && shown(week[c2] ?? "")?.id === block.id;
              const joinL = col > 0 && same(col - 1);
              const joinR = col < 6 && same(col + 1);
              // Ad, şeridin ilk tam gecesine yazılır (çapraz bölünmüş ilk günün üstüne binmez).
              const startsHere = split?.in ? !joinR : !joinL || startsSplit(week, col);
              let span = 0;
              if (block && startsHere) while (col + span < 7 && same(col + span)) span++;
              return (
                <div
                  key={day}
                  className={`cal-day night-${kind} ${split ? "split" : ""} ${conflict ? "has-conflict" : ""} ${day.slice(0, 7) !== month ? "out" : ""} ${day === today ? "is-today" : ""} ${day < today ? "is-past" : ""} ${picked ? "is-picked" : ""} ${joinL ? "join-l" : ""} ${joinR ? "join-r" : ""}`}
                  style={
                    split
                      ? ({
                          "--tl": `var(--night-${split.tl})`,
                          "--br": `var(--night-${split.br})`,
                        } as CSSProperties)
                      : undefined
                  }
                  role="gridcell"
                >
                  {/* Erişilebilir ad içerikten: görünen gün numarası + gizli ay/yıl ve durum. */}
                  <span className="d">{Number(day.slice(8))}</span>
                  <span className="sr-only">
                    {`${dayLong(day).replace(/^\d+/, "")}: ${KIND_LABEL[kind]}${splitText}`}
                  </span>
                  {span && block ? (
                    <span className="tv-name" aria-hidden style={{ "--n": span } as CSSProperties}>
                      {barText(block)}
                    </span>
                  ) : null}
                  {/* Hücrenin tamamı tıklanır: boş gece kapatmak için seçilir, dolu gece kaydını açar. */}
                  {pickable ? (
                    <button
                      type="button"
                      className="cal-hit"
                      aria-pressed={picked}
                      aria-label={`${dayLong(day)} gecesini seç`}
                      onClick={() => onPick(day)}
                    />
                  ) : target ? (
                    <button
                      type="button"
                      className="cal-hit"
                      aria-label={`${chipLabel(target)}${conflict ? " — çakışma" : ""}`}
                      title={chipLabel(target)}
                      onClick={() => onOpen(target)}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </>
  );
}

function BlockDrawer({
  block,
  onClose,
  onEdit,
  onReopen,
}: {
  block: Block | null;
  onClose: () => void;
  onEdit: (b: Block) => void;
  onReopen: (b: Block) => void;
}) {
  const can = useCan();
  const kind = block ? blockKind(block) : "free";
  const reopen =
    block?.kind === "owner"
      ? can("availability.delete")
      : block?.kind === "external" && Boolean(block.externalEventId) && can("availability.update");
  return (
    <Drawer
      open={!!block}
      onClose={onClose}
      title={
        !block
          ? ""
          : block.kind === "reservation"
            ? (block.code ?? "Rezervasyon")
            : block.kind === "external"
              ? (block.sourceName ?? "Diğer site")
              : KIND_LABEL[kind]
      }
      subtitle={
        block ? (
          <span className={`kind-pill sw-${kind}`}>
            {kind === "external" ? "Diğer siteden geldi" : KIND_LABEL[kind]}
          </span>
        ) : null
      }
      footer={
        block ? (
          <div className="fq-actions tv-acts">
            {block.kind === "reservation" && block.reservationId ? (
              <Link
                to="/rezervasyonlar/$id"
                params={{ id: block.reservationId }}
                className="is-draft"
              >
                <Icon name="external" size={17} /> Rezervasyonu aç
              </Link>
            ) : null}
            {block.kind === "owner" && can("availability.update") ? (
              <button type="button" className="is-edit" onClick={() => onEdit(block)}>
                <Icon name="edit" size={17} /> Düzenle
              </button>
            ) : null}
            {reopen ? (
              <button type="button" className="is-live" onClick={() => onReopen(block)}>
                <Icon name="check" size={17} /> Yeniden aç
              </button>
            ) : null}
          </div>
        ) : null
      }
    >
      {block ? (
        <div className="stack">
          <section className="pv-hero">
            <StayDates checkIn={block.checkIn} checkOut={block.checkOut} nights={block.nights} />
          </section>
          {block.kind === "reservation" ? (
            <KeyValue
              items={[
                ["Misafir", block.guestName ?? "Yazılmamış"],
                ["Durum", RESERVATION_STATUS[block.status ?? ""]?.label ?? block.status ?? ""],
              ]}
            />
          ) : block.kind === "owner" ? (
            <KeyValue items={[["Not", block.note ?? "Not yazılmamış"]]} />
          ) : (
            <p>
              {channelNote(block.summary ?? null) ?? "Bu tarihler dolu"}. Kayıt {block.sourceName}{" "}
              takviminden kendiliğinden geldi, tarihleri orada değişirse burada da değişir.
            </p>
          )}
        </div>
      ) : null}
    </Drawer>
  );
}

/** Üst şerit: seçili villanın görseli ve kısa bilgileri, yanında villa değiştirme. */
function VillaBar({ villaId, search }: { villaId: string; search: ReactNode }) {
  const can = useCan();
  const q = useQuery({
    queryKey: ["villa", villaId],
    queryFn: () => get<VillaDetail>(`/villas/${villaId}`),
    staleTime: 60_000,
    enabled: Boolean(villaId) && can("villas.view"),
  });
  const v = villaId ? q.data : undefined;
  const cover =
    v?.images.find((i) => i.isCover && i.status === "ready") ??
    v?.images.find((i) => i.status === "ready");
  const src =
    cover?.variants.filter((x) => x.width <= 1200).sort((a, b) => b.width - a.width)[0]?.url ??
    cover?.variants[0]?.url;
  const publicTitle = v?.translations.find((t) => t.locale === "tr")?.title ?? null;
  const name = v?.realTitle ?? publicTitle ?? "Villa";
  const facts = v
    ? [
        v.maxGuests ? `${v.maxGuests} kişi` : null,
        v.bedrooms ? `${v.bedrooms} yatak odası` : null,
        v.minimumStayNights ? `En az ${v.minimumStayNights} gece` : null,
        v.deletedAt ? "Çöp kutusunda" : v.isActive ? null : "Yayında değil",
      ].filter(Boolean)
    : [];
  return (
    <div className="tv-bar">
      {v ? (
        <section className="tv-villa" aria-label="Seçili villa">
          {src ? (
            <img src={src} alt={name} />
          ) : (
            <span className="tv-noimg" aria-hidden>
              <Icon name="home" size={26} />
            </span>
          )}
          <div>
            <h2>{name}</h2>
            <ul>
              {facts.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
            <Link to="/villalar/$id" params={{ id: v.id }}>
              Villayı düzenle
            </Link>
          </div>
        </section>
      ) : null}
      <div className="tv-search">{search}</div>
    </div>
  );
}

/** Villa seçilmeden önce: görselli villa kartları. */
function VillaTiles({
  villas,
  withCovers,
  onSelect,
}: {
  villas: VillaOption[];
  withCovers: boolean;
  onSelect: (id: string) => void;
}) {
  const covers = useVillaCovers(withCovers);
  return (
    <section className="tv-pick" aria-labelledby="tv-pick-h">
      <h2 id="tv-pick-h">Hangi villanın takvimi?</h2>
      <ul>
        {villas.slice(0, TILES).map((v) => {
          const url = covers.get(v.id);
          return (
            <li key={v.id}>
              <button type="button" onClick={() => onSelect(v.id)}>
                {url ? (
                  <img src={url} alt="" loading="lazy" />
                ) : (
                  <span className="tv-noimg" aria-hidden>
                    <Icon name="home" size={26} />
                  </span>
                )}
                <strong>{villaLabel(v)}</strong>
              </button>
            </li>
          );
        })}
      </ul>
      {villas.length > TILES ? (
        <p>Diğer {villas.length - TILES} villayı yukarıdan adıyla arayın.</p>
      ) : null}
    </section>
  );
}
const TILES = 12;

/* ── Tarih kapatma (yönetici blokajı) ──
   Kural (diğer takvimlerle aynı): başlangıç ilk gece, bitiş ilk boş gün (çıkış günü gibi; kendi gecesi kapanmaz).
   Sunucuya giden değerler değişmez: firstNight = başlangıç, lastNight = bitiş − 1. "Not" `note` alanıdır;
   eski kayıtlardaki `source` değeri düzenlemede olduğu gibi korunur. */

/** Dar ekranda takvimde seçim yapınca altta kalan forma götürür. */
function focusBlockCard() {
  const card = document.getElementById("tarih-kapat");
  if (!card) return;
  card.scrollIntoView({ behavior: "smooth", block: "start" });
  card.querySelector<HTMLTextAreaElement>("textarea")?.focus({ preventScroll: true });
}

interface RangeRow {
  key: number;
  /** İlk gece */
  from: string;
  /** Bitiş = ilk boş gün (çıkış) */
  to: string;
  error?: string | undefined;
}

/**
 * "Tarih kapat" kartındaki form (villa seçiminin altında). Birden fazla aralık: her aralık mevcut uç noktaya ayrı kayıt
 * olarak sırayla gönderilir (API değişmez). Kaydedilen aralıklar formdan düşer; kaydedilemeyen aralık hatasıyla
 * yerinde kalır, böylece hangisinin kapandığı açıkça görülür.
 */
function BlockCreateForm({
  villaId,
  pick,
  onRows,
}: {
  villaId: string;
  /** Takvimden seçilen geceler: son aralığa yazılır. */
  pick: Pick | null;
  /** Aralıklar değiştikçe takvimde işaretlenir. */
  onRows: (rows: Pick[]) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const nextKey = useRef(1);
  const empty = (): RangeRow => ({ key: nextKey.current++, from: "", to: "" });
  const [rows, setRows] = useState<RangeRow[]>(() => [empty()]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const occupancy = useOccupancyOverlay({ villaId });
  useEffect(() => {
    if (!pick) return;
    setRows((rs) =>
      rs.map((r, i) => (i === rs.length - 1 ? { ...r, ...pick, error: undefined } : r)),
    );
  }, [pick]);
  useEffect(() => onRows(rows), [rows, onRows]);
  const patch = (key: number, p: Partial<RangeRow>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));

  /** İstemci denetimi: boş/eksik tarih ve formdaki aralıkların birbiriyle çakışması (sunucu yine denetler). */
  const validate = (rs: RangeRow[]) =>
    rs.map((r, i) => {
      if (!r.from || !r.to) return { ...r, error: "İlk geceyi ve bitiş gününü seçin." };
      if (r.to <= r.from) return { ...r, error: "Bitiş, ilk geceden sonra olmalı (en az 1 gece)." };
      const clash = rs.findIndex(
        (o, j) => j !== i && o.from && o.to && o.from < r.to && r.from < o.to,
      );
      if (clash >= 0) return { ...r, error: `${clash + 1}. aralıkla çakışıyor.` };
      return { ...r, error: undefined };
    });

  const submit = async () => {
    setFormError(null);
    setFieldErrors({});
    const checked = validate(rows);
    if (checked.some((r) => r.error)) {
      setRows(checked);
      return;
    }
    setBusy(true);
    const failed: RangeRow[] = [];
    let saved = 0;
    for (const r of checked) {
      try {
        await post(`/villas/${villaId}/blocks`, {
          firstNight: r.from,
          lastNight: addDaysIso(r.to, -1),
          note: note.trim() || null,
        });
        saved++;
      } catch (err) {
        if (err instanceof ApiError) {
          const fe = err.fieldErrors();
          if (fe["note"]) setFieldErrors(fe);
          failed.push({ ...r, error: fe["firstNight"] ?? fe["lastNight"] ?? err.message });
        } else failed.push({ ...r, error: errorMessage(err) });
      }
    }
    setBusy(false);
    if (saved) {
      await qc.invalidateQueries({ queryKey: ["calendar"] });
      await qc.invalidateQueries({ queryKey: ["dashboard"] });
    }
    if (!failed.length) {
      toast("success", saved > 1 ? `${saved} tarih aralığı kapatıldı.` : "Tarihler kapatıldı.");
      setRows([empty()]);
      setNote("");
      return;
    }
    setRows(failed);
    const msg = saved
      ? `${saved} aralık kapatıldı; ${failed.length} aralık kaydedilemedi.`
      : failed.length > 1
        ? "Aralıklar kaydedilemedi."
        : "Tarihler kapatılamadı.";
    setFormError(msg);
    toast("error", msg);
  };

  return (
    <form
      className="block-card-body"
      aria-label="Tarih kapatma formu"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <fieldset className="block-ranges">
        <legend className="field-label">Kapatılacak tarihler</legend>
        {rows.map((r, i) => (
          <div key={r.key} className="block-range">
            {rows.length > 1 ? (
              <div className="block-range-head">
                <span>{i + 1}. aralık</span>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`${i + 1}. aralığı kaldır`}
                  onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                >
                  Kaldır
                </Button>
              </div>
            ) : null}
            <DateRangeField
              fromLabel="İlk gece"
              toLabel="Bitiş günü"
              from={r.from}
              to={r.to}
              toError={r.error}
              onChange={(x) => patch(r.key, { from: x.from, to: x.to, error: undefined })}
              minSpan={1}
              unit="checkout"
              presets={[]}
              overlay={occupancy}
            />
          </div>
        ))}
        <button
          type="button"
          className="block-add"
          onClick={() => setRows((rs) => [...rs, empty()])}
        >
          <Icon name="plus" size={17} /> Başka tarih aralığı ekle
        </button>
      </fieldset>
      <TextAreaField
        label="Not (ne için kapatıldı?)"
        rows={2}
        maxLength={500}
        placeholder="Ör. Ev sahibinin ailesi kalacak"
        value={note}
        error={fieldErrors["note"]}
        onChange={(e) => setNote(e.target.value)}
      />
      {formError ? (
        <p className="alert alert-error" role="alert">
          {formError}
        </p>
      ) : null}
      <Button type="submit" variant="primary" className="block-submit" busy={busy}>
        {rows.length > 1 ? `${rows.length} aralığı kapat` : "Tarihleri kapat"}
      </Button>
    </form>
  );
}

/** Kapatılmış dönemi düzenleme (takvimdeki kayıt panelinden "Düzenle"). */
function BlockDialog({
  villaId,
  block,
  onClose,
}: {
  villaId: string;
  block: Block;
  onClose: () => void;
}) {
  const [f, setF] = useState({
    firstNight: block.firstNight,
    lastNight: block.lastNight,
    note: block.note ?? "",
  });
  const body = () => ({
    firstNight: f.firstNight,
    lastNight: f.lastNight,
    note: f.note.trim() || null,
    source: block.source ?? null, // arayüzde gösterilmez; mevcut değer korunur
  });
  const opts = { invalidate: [["calendar"], ["dashboard"]], onSuccess: onClose };
  const save = useAction(() => put(`/calendar/blocks/${block.id}`, body()), {
    success: "Takvim güncellendi.",
    ...opts,
  });
  const occupancy = useOccupancyOverlay({
    villaId,
    around: block.firstNight,
    ownBlockId: block.id,
  });
  return (
    <Modal
      open
      title="Kapatılmış dönem"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate(undefined)}>
            Kaydet
          </Button>
        </>
      }
    >
      <div className="stack">
        <DateRangeField
          fromLabel="İlk gece"
          toLabel="Bitiş günü"
          from={f.firstNight}
          to={f.lastNight ? addDaysIso(f.lastNight, 1) : ""}
          fromError={save.fieldErrors["firstNight"]}
          toError={save.fieldErrors["lastNight"]}
          onChange={(r) =>
            setF({ ...f, firstNight: r.from, lastNight: r.to ? addDaysIso(r.to, -1) : "" })
          }
          minSpan={1}
          unit="checkout"
          presets={[]}
          overlay={occupancy}
        />
        <TextAreaField
          label="Not (ne için kapatıldı?)"
          rows={2}
          maxLength={500}
          value={f.note}
          error={save.fieldErrors["note"]}
          onChange={(e) => setF({ ...f, note: e.target.value })}
        />
      </div>
    </Modal>
  );
}

/** Airbnb, Booking gibi sitelerle iki yönlü bağlantı: onlardan gelen takvimler ve onlara verilecek adres. */
function Channels({ villaId }: { villaId: string }) {
  const can = useCan();
  const q = useQuery({
    queryKey: ["calendar", "sources", villaId],
    queryFn: async () =>
      (await get<{ items: Source[] }>(`/villas/${villaId}/calendar-sources`)).items,
  });
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState<{ s: Source; what: "stop" | "remove" } | null>(null);
  const inv = [["calendar"]];
  const done = { invalidate: inv, onSuccess: () => setAsking(null) };
  const toggle = useAction(
    (s: Source) => put(`/calendar/sources/${s.id}`, { isActive: !s.isActive }),
    { success: "Bağlantı güncellendi.", ...done },
  );
  const remove = useAction((s: Source) => del(`/calendar/sources/${s.id}`), {
    success: "Bağlantı silindi.",
    ...done,
  });
  const sync = useAction(
    (s: Source) => post<{ upserted: number }>(`/calendar/sources/${s.id}/sync`),
    { success: (r) => `Takvim alındı, ${r.upserted} kayıt var.`, invalidate: inv },
  );
  return (
    <section className="tv-ch" aria-labelledby="tv-ch-h">
      <header>
        <h2 id="tv-ch-h">Airbnb ve Booking bağlantısı</h2>
        <p>Aynı tarihe iki misafir gelmesin diye takvimler birbirine bağlanır.</p>
      </header>
      <div className="tv-ch-cols">
        <div className="tv-ch-in">
          <h3>Onlarda dolan tarihler size gelsin</h3>
          <QueryView
            query={q}
            isEmpty={(d) => d.length === 0}
            empty={
              <p className="tv-none">
                Henüz bağlı takvim yok. Airbnb veya Booking hesabınızdaki iCal adresini ekleyin.
              </p>
            }
          >
            {(rows) => (
              <ul className="ic-links">
                {rows.map((s) => (
                  <li key={s.id} className={s.lastError ? "is-err" : s.isActive ? "" : "is-off"}>
                    <div className="ic-who">
                      <span aria-hidden>{s.name.trim().slice(0, 1).toLocaleUpperCase("tr")}</span>
                      <div>
                        <strong>{s.name}</strong>
                        <p>
                          {!s.isActive
                            ? "Durduruldu, tarih kapatmıyor"
                            : s.lastSuccessAt
                              ? `${waited(s.lastSuccessAt)} önce alındı, ${s.lastEventCount ?? 0} kayıt`
                              : "Henüz alınmadı"}
                        </p>
                      </div>
                    </div>
                    {s.lastError ? (
                      <p className="ic-err" role="note">
                        {icalProblem(s.lastError, s.name)}
                      </p>
                    ) : null}
                    <div className="fq-actions">
                      {can("availability.update") && s.isActive ? (
                        <>
                          <button
                            type="button"
                            className="is-live"
                            disabled={sync.isPending}
                            onClick={() => sync.mutate(s)}
                          >
                            <Icon name="swap" size={17} />
                            {sync.isPending && sync.variables?.id === s.id
                              ? "Alınıyor…"
                              : "Şimdi al"}
                          </button>
                          <button
                            type="button"
                            className="is-edit"
                            onClick={() => setAsking({ s, what: "stop" })}
                          >
                            Durdur
                          </button>
                        </>
                      ) : null}
                      {can("availability.update") && !s.isActive ? (
                        <button
                          type="button"
                          className="is-live"
                          disabled={toggle.isPending}
                          onClick={() => toggle.mutate(s)}
                        >
                          Yeniden başlat
                        </button>
                      ) : null}
                      {can("availability.delete") ? (
                        <button
                          type="button"
                          className="is-del"
                          aria-label={`${s.name} bağlantısını sil`}
                          onClick={() => setAsking({ s, what: "remove" })}
                        >
                          <Icon name="trash" size={17} />
                        </button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </QueryView>
          <div className="fq-actions">
            {can("availability.create") ? (
              <button type="button" className="is-draft" onClick={() => setAdding(true)}>
                <Icon name="plus" size={17} /> Takvim ekle
              </button>
            ) : null}
            {q.data?.length ? (
              <Link to="/ical-kayitlari" search={{ villaId }}>
                <Icon name="page" size={17} /> Gelen kayıtlar
              </Link>
            ) : null}
          </div>
        </div>
        <IcalExportCard villaId={villaId} />
      </div>
      {adding ? <AddSourceDialog villaId={villaId} onClose={() => setAdding(false)} /> : null}
      {asking ? (
        <ConfirmDialog
          title={
            asking.what === "stop"
              ? `${asking.s.name} takvimi durdurulsun mu?`
              : `${asking.s.name} bağlantısı silinsin mi?`
          }
          action={asking.what === "stop" ? "Durdur" : "Bağlantıyı sil"}
          danger={asking.what === "remove"}
          busy={toggle.isPending || remove.isPending}
          onConfirm={() => (asking.what === "stop" ? toggle : remove).mutate(asking.s)}
          onClose={() => setAsking(null)}
        >
          <p>
            {asking.s.name} takviminden gelen kapalı tarihler hemen boşalır ve misafirler bu
            tarihlere rezervasyon yapabilir.
          </p>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}

function AddSourceDialog({ villaId, onClose }: { villaId: string; onClose: () => void }) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const m = useAction(() => post(`/villas/${villaId}/calendar-sources`, { name, icalUrl: url }), {
    success: "Takvim eklendi.",
    invalidate: [["calendar"]],
    onSuccess: onClose,
  });
  return (
    <Modal
      open
      title="Takvim ekle"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" busy={m.isPending} onClick={() => m.mutate(undefined)}>
            Ekle
          </Button>
        </>
      }
    >
      <div className="stack">
        <TextField
          label="Hangi site?"
          placeholder="Airbnb, Booking…"
          value={name}
          error={m.fieldErrors["name"]}
          onChange={(e) => setName(e.target.value)}
        />
        <TextField
          label="iCal adresi"
          type="url"
          placeholder="https://"
          value={url}
          error={m.fieldErrors["icalUrl"]}
          onChange={(e) => setUrl(e.target.value)}
        />
        <p className="muted">
          Adresi o sitedeki ilanınızın takvim ayarlarında “takvimi dışa aktar” bölümünden
          kopyalayın. Panel 2 saatte bir kendiliğinden bakar.
        </p>
      </div>
    </Modal>
  );
}

/** Haftalara böl (ızgara satırları; erişilebilir "row" yapısı için). */
const weeks = (days: string[]) =>
  Array.from({ length: Math.ceil(days.length / 7) }, (_, i) => days.slice(i * 7, i * 7 + 7));
/** "1 Kasım 2026": görünen gün numarasıyla başlar (erişilebilir ad, görünen metni içermeli). */
const dayLong = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
