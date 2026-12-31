import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useRef, useState, type CSSProperties } from "react";
import { z } from "zod";
import { DateRangeField, MonthPicker } from "../components/date-picker.tsx";
import { Drawer } from "../components/drawer.tsx";
import { useOccupancyOverlay } from "../features/reservations/occupancy-calendar.tsx";
import { StayDates } from "../components/filters.tsx";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  KeyValue,
  Modal,
  TextAreaField,
  TextField,
} from "../components/ui.tsx";
import {
  daySplit,
  blockKind,
  blocksOn,
  icalHost,
  monthGrid,
  monthStats,
  nightKind,
  shiftMonth,
  type CalBlock,
  type NightKind,
} from "../features/calendar.ts";
import { useVillaOptions, villaLabel } from "../features/reservations/hooks.ts";
import { VillaSearch } from "../features/reservations/villa-search.tsx";
import { IcalExportCard } from "../features/ical-export-card.tsx";
import type { VillaDetail } from "../features/villas/types.ts";
import { ApiError, del, errorMessage, get, post, put } from "../lib/api.ts";
import { useToast } from "../components/toast.tsx";
import { useCan } from "../lib/auth.ts";
import {
  addDaysIso,
  formatDate,
  formatDateTime,
  RESERVATION_STATUS,
  todayIso,
} from "../lib/format.ts";
import { icalProblem } from "../features/closures.tsx";
import { useAction } from "../lib/mutation.ts";
import { Icon } from "../components/icon.tsx";

export const Route = createFileRoute("/_app/takvim")({
  validateSearch: z.object({
    villaId: z.string().optional(),
    month: z
      .string()
      .regex(/^\d{4}-\d{2}$/)
      .optional(),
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
  pending: "Onay bekleyen rezervasyon / talep",
  owner: "Elle kapatma",
  external: "iCal (Airbnb / Booking)",
  free: "Müsait",
};

function chipText(b: Block) {
  if (b.kind === "reservation") return b.code ?? "Rezervasyon";
  if (b.kind === "owner") return b.note ?? "Kapalı";
  return b.sourceName ?? "Harici";
}
function chipLabel(b: Block) {
  const dates = `${formatDate(b.checkIn)} – ${formatDate(b.checkOut)}`;
  if (b.kind === "reservation")
    return `${KIND_LABEL[blockKind(b)]} ${b.code ?? ""}, ${b.guestName ?? ""}, ${dates}`;
  // Görünen metinle başlar (erişilebilir ad görünen metni içermeli — WCAG 2.5.3).
  if (b.kind === "owner") return `${b.note ?? "Kapalı"} — yönetici blokajı, ${dates}`;
  return `iCal ${b.sourceName ?? "Harici"} — harici rezervasyon, ${dates}`;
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
  const sources = useQuery({
    queryKey: ["calendar", "sources", villaId],
    queryFn: async () =>
      (await get<{ items: Source[] }>(`/villas/${villaId}/calendar-sources`)).items,
    enabled: Boolean(villaId),
  });
  const [blockDialog, setBlockDialog] = useState<Block | null>(null);
  const [selected, setSelected] = useState<Block | null>(null);
  const [events, setEvents] = useState<Source | null>(null);
  const set = (p: { villaId?: string | undefined; month?: string | undefined }) =>
    void navigate({ search: (prev) => ({ ...prev, ...p }) });
  const monthName = new Date(`${month}-01T00:00:00Z`).toLocaleDateString("tr-TR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const villaName = villas.data?.find((v) => v.id === villaId);

  return (
    <RequirePermission perms={["availability.view"]}>
      <PageHeader
        title="Uygunluk Takvimi"
        subtitle={villaName ? villaLabel(villaName) : "Villa seçerek ayın doluluğunu görün"}
        actions={
          villaId && can("availability.create") ? (
            <Button variant="primary" onClick={() => focusBlockCard()}>
              Tarih kapat
            </Button>
          ) : null
        }
      />
      {villaId && can("villas.view") ? <CalendarVilla villaId={villaId} /> : null}
      <div className="cal-layout has-form">
        {!villaId ? (
          <div className="cal-main">
            <EmptyState title="Villa seçin">
              Sağdaki aramadan bir villa seçin; takvimi ve tarih kapatma burada açılır.
            </EmptyState>
          </div>
        ) : (
          <div className="cal-main">
            <section className="card cal-card">
              {/* Takvim başlığı: ay solda, ay değiştirme kontrolleri sağ üstte (mobilde alt satıra iner). */}
              <header className="cal-card-head">
                <h2 className="cal-card-title">{monthName}</h2>
                <div className="cal-nav" role="group" aria-label="Ay seçimi">
                  <Button
                    onClick={() => set({ month: shiftMonth(month, -1) })}
                    aria-label="Önceki ay"
                  >
                    <Icon name="chevron-left" />
                  </Button>
                  <MonthPicker
                    className="cal-month"
                    month={month}
                    label="Ay seç"
                    onChange={(m) => set({ month: m === today.slice(0, 7) ? undefined : m })}
                  />
                  <span className="sr-only" aria-live="polite">
                    {monthName}
                  </span>
                  <Button
                    onClick={() => set({ month: shiftMonth(month, 1) })}
                    aria-label="Sonraki ay"
                  >
                    <Icon name="chevron-right" />
                  </Button>
                  {month !== today.slice(0, 7) ? (
                    <Button variant="ghost" size="sm" onClick={() => set({ month: undefined })}>
                      Bugün
                    </Button>
                  ) : null}
                </div>
              </header>
              <QueryView query={cal}>
                {(c) => {
                  const conflictIds = new Set(
                    c.conflicts.flatMap((x) => [x.blockId, x.externalBlockId]),
                  );
                  return (
                    <>
                      {c.conflicts.length ? (
                        <div className="alert alert-warning" role="status">
                          {c.conflicts.length} harici takvim çakışması var (kesik çerçeveli). Kanal
                          kaydını kontrol edin.
                        </div>
                      ) : null}
                      <ul className="cal-legend" aria-label="Gösterim">
                        {(["free", "confirmed", "pending", "owner", "external"] as NightKind[]).map(
                          (k) => (
                            <li key={k}>
                              <i className={`sw sw-${k}`} aria-hidden />
                              {KIND_LABEL[k]}
                            </li>
                          ),
                        )}
                        {c.conflicts.length ? (
                          <li>
                            <i className="sw sw-conflict" aria-hidden />
                            Çakışma
                          </li>
                        ) : null}
                      </ul>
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
                            {week.map((day) => {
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
                              const target = items[0] ?? split?.out ?? null;
                              const conflict = items.some((b) => conflictIds.has(b.id));
                              return (
                                <div
                                  key={day}
                                  className={`cal-day night-${kind} ${split ? "split" : ""} ${conflict ? "has-conflict" : ""} ${day.slice(0, 7) !== month ? "out" : ""} ${day === today ? "is-today" : ""}`}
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
                                  {/* Kayıt şeridi yok: tür, hücrenin zemini ve çapraz yarılarıyla okunur. Hücrenin tamamı
                                    tıklanır; o gecenin kaydını (gece boşsa o sabah çıkan kaydı) panelde açar. */}
                                  {target ? (
                                    <button
                                      type="button"
                                      className="cal-hit"
                                      aria-label={`${chipLabel(target)}${conflict ? " — çakışma" : ""}`}
                                      title={chipLabel(target)}
                                      onClick={() => setSelected(target)}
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
                }}
              </QueryView>
            </section>
          </div>
        )}
        {/* Sağ sütun: "Tarih kapat" başlığı, aramalı villa seçimi ve kapatma formu tek kartta.
              Masaüstü: takvimin yanında; tablet: takvimin altında özetle yan yana; mobil: takvimin altında. */}
        <div className="cal-form">
          <section
            className="card block-card"
            id="tarih-kapat"
            aria-labelledby="tarih-kapat-baslik"
          >
            <header className="block-card-head">
              <h2 id="tarih-kapat-baslik">
                {can("availability.create") ? "Tarih kapat" : "Villa seçimi"}
              </h2>
              <p>
                {can("availability.create")
                  ? "Seçtiğiniz geceler rezervasyona kapanır."
                  : "Takvimini görmek istediğiniz villayı seçin."}
              </p>
            </header>
            <div className="block-card-villa">
              <VillaSearch
                villas={(villas.data ?? []).filter((v) => !v.deletedAt)}
                loading={villas.isPending}
                value={villaId}
                withCovers={can("villas.view")}
                onSelect={(id) => set({ villaId: id || undefined })}
              />
            </div>
            {villaId && can("availability.create") ? (
              <BlockCreateForm villaId={villaId} key={villaId} />
            ) : null}
          </section>
        </div>
        {villaId ? (
          <aside className="cal-extras">
            {cal.data ? <MonthSummary blocks={cal.data.blocks} month={month} /> : null}
            <SourcesCard villaId={villaId} sources={sources} onEvents={setEvents} />
            <IcalExportCard villaId={villaId} key={villaId} />
          </aside>
        ) : null}
      </div>
      <BlockDrawer
        block={selected}
        sources={sources.data ?? []}
        onClose={() => setSelected(null)}
        onEdit={(b) => {
          setSelected(null);
          setBlockDialog(b);
        }}
        onEvents={(src) => {
          setSelected(null);
          setEvents(src);
        }}
      />
      {blockDialog ? (
        <BlockDialog villaId={villaId} block={blockDialog} onClose={() => setBlockDialog(null)} />
      ) : null}
      {events ? <EventsDialog source={events} onClose={() => setEvents(null)} /> : null}
    </RequirePermission>
  );
}

function MonthSummary({ blocks, month }: { blocks: Block[]; month: string }) {
  const st = monthStats(blocks, month);
  const rows: NightKind[] = ["confirmed", "pending", "owner", "external", "free"];
  return (
    <section className="card cal-summary">
      <div className="card-body">
        <p className="pv-title">Bu ay</p>
        <p className="cal-rate">
          <strong>%{Math.round(st.rate * 100)}</strong>
          <span>
            dolu · {st.busy}/{st.days} gece
          </span>
        </p>
        <div className="cal-rate-bar" aria-hidden>
          {rows
            .filter((k) => k !== "free")
            .map((k) =>
              st.count[k] ? (
                <span key={k} className={`sw-${k}`} style={{ flexGrow: st.count[k] }} />
              ) : null,
            )}
          {st.count.free ? <span className="sw-free" style={{ flexGrow: st.count.free }} /> : null}
        </div>
        <dl className="cal-counts">
          {rows.map((k) => (
            <div key={k}>
              <dt>
                <i className={`sw sw-${k}`} aria-hidden />
                {KIND_LABEL[k]}
              </dt>
              <dd>{st.count[k]} gece</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

function BlockDrawer({
  block,
  sources,
  onClose,
  onEdit,
  onEvents,
}: {
  block: Block | null;
  sources: Source[];
  onClose: () => void;
  onEdit: (b: Block) => void;
  onEvents: (s: Source) => void;
}) {
  const can = useCan();
  const src =
    block?.kind === "external" ? sources.find((x) => x.name === block.sourceName) : undefined;
  const kind = block ? blockKind(block) : "free";
  return (
    <Drawer
      open={!!block}
      onClose={onClose}
      title={
        block
          ? block.kind === "reservation"
            ? (block.code ?? "Rezervasyon")
            : KIND_LABEL[kind]
          : ""
      }
      subtitle={
        block ? (
          <span className="row">
            <span className={`kind-pill sw-${kind}`}>{KIND_LABEL[kind]}</span>
            {block.kind === "external" ? <span className="src-chip src-public">iCal</span> : null}
          </span>
        ) : null
      }
      footer={
        block ? (
          <>
            <Button variant="ghost" onClick={onClose}>
              Kapat
            </Button>
            {block.kind === "reservation" && block.reservationId ? (
              <Link
                to="/rezervasyonlar/$id"
                params={{ id: block.reservationId }}
                className="btn btn-primary btn-md"
              >
                Rezervasyonu aç
              </Link>
            ) : null}
            {block.kind === "owner" ? (
              <Button variant="primary" onClick={() => onEdit(block)}>
                {can("availability.update") ? "Düzenle" : "Ayrıntı"}
              </Button>
            ) : null}
            {block.kind === "external" && src ? (
              <Button variant="primary" onClick={() => onEvents(src)}>
                Kaynağın olayları
              </Button>
            ) : null}
          </>
        ) : null
      }
    >
      {block ? (
        <div className="stack">
          <section className="pv-hero">
            <StayDates checkIn={block.checkIn} checkOut={block.checkOut} nights={block.nights} />
            <p className="muted pv-meta" style={{ marginTop: 8 }}>
              İlk gece {formatDate(block.firstNight)} · son gece {formatDate(block.lastNight)}
            </p>
          </section>
          {block.kind === "reservation" ? (
            <KeyValue
              items={[
                ["Kod", block.code ?? "—"],
                ["Durum", RESERVATION_STATUS[block.status ?? ""]?.label ?? block.status ?? "—"],
                ["Misafir", block.guestName ?? "—"],
              ]}
            />
          ) : block.kind === "owner" ? (
            <KeyValue items={[["Not", block.note ?? "—"]]} />
          ) : (
            <>
              <KeyValue
                items={[
                  ["Kaynak (iCal)", block.sourceName ?? "—"],
                  ["Kanal türü", src ? "iCal takvimi" : "—"],
                  ["Adres", icalHost(src?.icalUrl ?? null) ?? "—"],
                  ["Olay açıklaması", block.summary ?? "—"],
                  ["Son başarılı eşitleme", src ? formatDateTime(src.lastSuccessAt) : "—"],
                ]}
              />
              {src?.lastError ? (
                <div className="alert alert-error">{icalProblem(src.lastError, src.name)}</div>
              ) : null}
              <p className="field-hint">
                Harici kanaldan (iCal) gelen dolu dönemdir; panelden düzenlenmez. Olayı devre dışı
                bırakmak için kaynağın olay listesini kullanın.
              </p>
            </>
          )}
        </div>
      ) : null}
    </Drawer>
  );
}

/** Seçili villanın kapak görseli ve özet bilgileri (takvimin üstünde; villa değişince güncellenir). */
function CalendarVilla({ villaId }: { villaId: string }) {
  const q = useQuery({
    queryKey: ["villa", villaId],
    queryFn: () => get<VillaDetail>(`/villas/${villaId}`),
    staleTime: 60_000,
  });
  const v = q.data;
  if (q.isError) return null; // görsel isteğe bağlı bilgi; takvim yine çalışır
  if (!v) return <section className="card cal-villa is-loading" aria-hidden />;
  const cover =
    v.images.find((i) => i.isCover && i.status === "ready") ??
    v.images.find((i) => i.status === "ready");
  const src =
    cover?.variants.filter((x) => x.width <= 1200).sort((a, b) => b.width - a.width)[0]?.url ??
    cover?.variants[0]?.url;
  const publicTitle = v.translations.find((t) => t.locale === "tr")?.title ?? null;
  const facts = [
    v.maxGuests ? `${v.maxGuests} kişi` : null,
    v.bedrooms ? `${v.bedrooms} yatak odası` : null,
    v.bathrooms ? `${v.bathrooms} banyo` : null,
    v.minimumStayNights ? `En az ${v.minimumStayNights} gece` : null,
  ].filter(Boolean);
  return (
    <section className="card cal-villa" aria-label="Seçili villa">
      <div className="cal-villa-media">
        {src ? (
          <img src={src} alt={v.realTitle ?? publicTitle ?? "Villa"} />
        ) : (
          <span className="cal-villa-noimg">Görsel yok</span>
        )}
      </div>
      <div className="cal-villa-body">
        <h2>{v.realTitle ?? publicTitle ?? "Villa"}</h2>
        {v.realTitle && publicTitle && publicTitle !== v.realTitle ? (
          <p className="cal-villa-sub">{publicTitle}</p>
        ) : null}
        {facts.length ? (
          <ul className="cal-villa-facts">
            {facts.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        ) : null}
        <p className="cal-villa-meta">
          {v.tourismDocumentNumber ? (
            <span>
              Belge no: <strong>{v.tourismDocumentNumber}</strong>
            </span>
          ) : null}
          {v.deletedAt ? (
            <Badge tone="danger">Silinmiş</Badge>
          ) : v.isActive ? (
            <Badge tone="success">Yayında</Badge>
          ) : (
            <Badge>Taslak</Badge>
          )}
        </p>
        <Link to="/villalar/$id" params={{ id: v.id }} className="cal-villa-link">
          Villayı düzenle
        </Link>
      </div>
    </section>
  );
}

/* ── Tarih kapatma (yönetici blokajı) ──
   Kural (diğer takvimlerle aynı): başlangıç ilk gece, bitiş ilk boş gün (çıkış günü gibi; kendi gecesi kapanmaz).
   Sunucuya giden değerler değişmez: firstNight = başlangıç, lastNight = bitiş − 1. "Not" `note` alanıdır;
   eski kayıtlardaki `source` değeri düzenlemede olduğu gibi korunur. */

/** Sayfa başlığındaki "Tarih kapat" düğmesi: karta kaydırır ve ilk tarih alanına odaklanır (mobilde kart altta). */
function focusBlockCard() {
  const card = document.getElementById("tarih-kapat");
  if (!card) return;
  card.scrollIntoView({ behavior: "smooth", block: "start" });
  // Villa seçiliyse ilk tarih alanına, değilse villa aramasına odaklan.
  (
    card.querySelector<HTMLInputElement>(".block-range input") ??
    card.querySelector<HTMLInputElement>("input")
  )?.focus({ preventScroll: true });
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
function BlockCreateForm({ villaId }: { villaId: string }) {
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
          + Başka tarih aralığı ekle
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

/** Kapatılmış dönemi düzenleme / kaldırma (takvimdeki kayıt panelinden "Düzenle"). */
function BlockDialog({
  villaId,
  block,
  onClose,
}: {
  villaId: string;
  block: Block;
  onClose: () => void;
}) {
  const can = useCan();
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
  const remove = useAction(() => del(`/calendar/blocks/${block.id}`), {
    success: "Blok kaldırıldı.",
    ...opts,
  });
  const editable = can("availability.update");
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
          {can("availability.delete") ? (
            <Button
              variant="danger"
              busy={remove.isPending}
              onClick={() => remove.mutate(undefined)}
            >
              Kaldır
            </Button>
          ) : null}
          <Button onClick={onClose}>Vazgeç</Button>
          {editable ? (
            <Button variant="primary" busy={save.isPending} onClick={() => save.mutate(undefined)}>
              Kaydet
            </Button>
          ) : null}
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

function SourcesCard({
  villaId,
  sources: q,
  onEvents,
}: {
  villaId: string;
  sources: UseQueryResult<Source[]>;
  onEvents: (s: Source) => void;
}) {
  const can = useCan();
  const [adding, setAdding] = useState(false);
  const inv = [["calendar"]];
  const toggle = useAction(
    (s: Source) => put(`/calendar/sources/${s.id}`, { isActive: !s.isActive }),
    { success: "Kaynak güncellendi.", invalidate: inv },
  );
  const remove = useAction((s: Source) => del(`/calendar/sources/${s.id}`), {
    success: "Kaynak silindi.",
    invalidate: inv,
  });
  const sync = useAction(
    (s: Source) => post<{ upserted: number }>(`/calendar/sources/${s.id}/sync`),
    { success: (r) => `Senkronize edildi (${r.upserted} olay).`, invalidate: inv },
  );
  return (
    <Card
      title="Harici takvimler (iCal)"
      className="cal-sources"
      actions={
        can("availability.create") ? (
          <Button size="sm" onClick={() => setAdding(true)}>
            Takvim ekle
          </Button>
        ) : null
      }
    >
      <QueryView
        query={q}
        isEmpty={(d) => d.length === 0}
        empty={
          <EmptyState title="Harici takvim yok">
            Airbnb, Booking gibi kanalların iCal adresini ekleyerek dolu günleri buraya aktarın.
          </EmptyState>
        }
      >
        {(rows) => (
          <ul className="src-list">
            {rows.map((s) => (
              <li key={s.id} className={`src-item ${s.isActive ? "" : "is-off"}`}>
                <div className="src-head">
                  <span
                    className={`src-dot ${s.lastError ? "is-err" : s.isActive ? "is-on" : ""}`}
                    aria-hidden
                  />
                  <strong>{s.name}</strong>
                  <span className="src-chip src-public">iCal</span>
                  {s.isActive ? <Badge tone="success">Açık</Badge> : <Badge>Kapalı</Badge>}
                </div>
                <dl className="src-meta">
                  {icalHost(s.icalUrl) ? (
                    <div>
                      <dt>Adres</dt>
                      <dd>{icalHost(s.icalUrl)}</dd>
                    </div>
                  ) : null}
                  <div>
                    <dt>Son senkron</dt>
                    <dd>{formatDateTime(s.lastSuccessAt)}</dd>
                  </div>
                  <div>
                    <dt>Olay</dt>
                    <dd>{s.lastEventCount ?? "—"}</dd>
                  </div>
                </dl>
                {s.lastError ? <p className="src-err">{icalProblem(s.lastError, s.name)}</p> : null}
                <div className="src-actions">
                  <Button size="sm" variant="ghost" onClick={() => onEvents(s)}>
                    Olaylar
                  </Button>
                  {s.kind === "ical" && can("availability.update") ? (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        busy={sync.isPending}
                        disabled={!s.isActive}
                        onClick={() => sync.mutate(s)}
                      >
                        Şimdi senkronize et
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => toggle.mutate(s)}>
                        {s.isActive ? "Kapat" : "Aç"}
                      </Button>
                    </>
                  ) : null}
                  {s.kind === "ical" && can("availability.delete") ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        confirm(`"${s.name}" silinsin mi? Olayları takvimden kalkar.`) &&
                        remove.mutate(s)
                      }
                    >
                      Sil
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </QueryView>
      {adding ? <AddSourceDialog villaId={villaId} onClose={() => setAdding(false)} /> : null}
    </Card>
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
      title="Harici takvim ekle"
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
          label="Ad"
          placeholder="Airbnb, Booking…"
          value={name}
          error={m.fieldErrors["name"]}
          onChange={(e) => setName(e.target.value)}
        />
        <TextField
          label="iCal adresi (https)"
          type="url"
          value={url}
          error={m.fieldErrors["icalUrl"]}
          onChange={(e) => setUrl(e.target.value)}
        />
        <p className="muted">
          Takvim 2 saatte bir otomatik alınır. Kanal hata verirse mevcut kayıtlar değişmez.
        </p>
      </div>
    </Modal>
  );
}

function EventsDialog({ source, onClose }: { source: Source; onClose: () => void }) {
  const can = useCan();
  const q = useQuery({
    queryKey: ["calendar", "events", source.id],
    queryFn: async () =>
      (
        await get<{
          items: {
            id: string;
            externalUid: string;
            checkIn: string;
            checkOut: string;
            summary: string | null;
            isActive: boolean;
            manuallyDeactivated: boolean;
          }[];
        }>(`/calendar/sources/${source.id}/events`)
      ).items,
  });
  const act = useAction(
    ({ id, action }: { id: string; action: "activate" | "deactivate" }) =>
      post(`/calendar/events/${id}/${action}`),
    { success: "Olay güncellendi.", invalidate: [["calendar"]] },
  );
  return (
    <Modal
      open
      wide
      title={`${source.name} — olaylar`}
      onClose={onClose}
      footer={<Button onClick={onClose}>Kapat</Button>}
    >
      <QueryView query={q} isEmpty={(d) => d.length === 0} empty={<EmptyState title="Olay yok" />}>
        {(rows) => (
          <DataTable
            rows={rows}
            rowKey={(e) => e.id}
            columns={[
              {
                key: "dates",
                header: "Tarih",
                render: (e) => `${formatDate(e.checkIn)} – ${formatDate(e.checkOut)}`,
              },
              { key: "summary", header: "Açıklama", render: (e) => e.summary ?? "—" },
              {
                key: "state",
                header: "Durum",
                render: (e) =>
                  e.isActive ? (
                    <Badge tone="success">Takvimi kapatıyor</Badge>
                  ) : (
                    <Badge>{e.manuallyDeactivated ? "Elle kapatıldı" : "Pasif"}</Badge>
                  ),
              },
              {
                key: "act",
                header: "İşlem",
                render: (e) =>
                  source.kind === "ical" && can("availability.update") ? (
                    <Checkbox
                      label="Aktif"
                      checked={e.isActive}
                      onChange={(v) =>
                        act.mutate({ id: e.id, action: v ? "activate" : "deactivate" })
                      }
                    />
                  ) : null,
              },
            ]}
          />
        )}
      </QueryView>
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
