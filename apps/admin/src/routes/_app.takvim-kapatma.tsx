import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo } from "react";
import { z } from "zod";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { StayDates } from "../components/filters.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Button, Pagination, SelectField } from "../components/ui.tsx";
import { useVillaOptions, villaLabel } from "../features/reservations/hooks.ts";
import { VillaSearch } from "../features/reservations/villa-search.tsx";
import { del, get, post, qs } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDate } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";

/**
 * TAKVİM KAPATMA LİSTESİ — tüm villalarda kapalı dönemler: Uygunluk Takviminde elle kapatılanlar (sahip
 * kullanımı, bakım vb.) ve iCal ile gelen kanal kayıtları; her satırda renkli kaynak etiketi. Rezervasyonlar
 * burada yok; düzenleme takvimden yapılır.
 */
const Search = z.object({
  when: z.enum(["upcoming", "past", "all"]).optional(),
  kind: z.enum(["owner", "external"]).optional(),
  sort: z.enum(["created", "date"]).optional(),
  size: z.union([z.literal(25), z.literal(50), z.literal(100)]).optional(),
  villaId: z.string().optional(),
  offset: z.number().int().min(0).optional(),
});
type SearchParams = z.infer<typeof Search>;

export const Route = createFileRoute("/_app/takvim-kapatma")({
  validateSearch: Search,
  component: guarded(["availability.view"], ClosuresPage),
});

interface Closure {
  id: string;
  kind: "owner" | "external";
  villaId: string;
  firstNight: string;
  lastNight: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  note: string | null;
  source: string | null;
  createdAt: string;
  createdByName: string | null;
  villaCoverUrl: string | null;
  /** Yalnız iCal (external): olay kimliği, kanal adı ve olay başlığı. */
  externalEventId: string | null;
  sourceName: string | null;
  summary: string | null;
}

const KIND_LABEL = { owner: "Elle kapatıldı", external: "iCal ile kapatıldı" } as const;
const KIND_OPTIONS = [
  { value: "", label: "Tüm kaynaklar" },
  { value: "owner", label: "Elle kapatma" },
  { value: "external", label: "iCal" },
];
const WHEN = [
  { value: "upcoming", label: "Yaklaşan ve süren" },
  { value: "past", label: "Geçmiş" },
  { value: "all", label: "Tüm tarihler" },
] as const;
const SORT_OPTIONS = [
  { value: "created", label: "En son kapatılan üstte" },
  { value: "date", label: "Tarihe göre" },
];
const SIZES = [25, 50, 100] as const;
const DEFAULT_SIZE = 50;

/** Kaynak etiketi: takvimdeki renklerle aynı (elle = sahip rengi, iCal = harici rengi). */
function KindPill({ kind }: { kind: Closure["kind"] }) {
  return <span className={`kind-pill kind-tag sw-${kind}`}>{KIND_LABEL[kind]}</span>;
}

function ClosuresPage() {
  const s = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const can = useCan();
  const villas = useVillaOptions();
  const when = s.when ?? "upcoming";
  const sort = s.sort ?? "created";
  const size = s.size ?? DEFAULT_SIZE;
  const set = (patch: Partial<SearchParams>) =>
    void navigate({ search: (prev) => ({ ...prev, ...patch, offset: patch.offset ?? 0 }) });
  const q = useQuery({
    queryKey: ["calendar", "closures", s],
    queryFn: () =>
      get<{ items: Closure[]; total: number }>(
        `/calendar/blocks${qs({ when, kind: s.kind, sort, villaId: s.villaId, offset: s.offset, limit: size })}`,
      ),
    placeholderData: keepPreviousData,
  });
  // Dönem seçeneklerindeki sayılar (seçili villa ve kaynağa göre).
  const counts = useQueries({
    queries: WHEN.map((w) => ({
      queryKey: ["calendar", "closures", "count", s.villaId ?? "", s.kind ?? "", w.value],
      queryFn: () =>
        get<{ total: number }>(
          `/calendar/blocks${qs({ when: w.value, kind: s.kind, villaId: s.villaId, limit: 1 })}`,
        ),
      staleTime: 30_000,
    })),
  });
  const villaName = useMemo(() => {
    const m = new Map((villas.data ?? []).map((v) => [v.id, villaLabel(v)]));
    return (id: string) => m.get(id) ?? "—";
  }, [villas.data]);
  const openCalendar = (b: Closure) =>
    void navigate({
      to: "/takvim",
      search: { villaId: b.villaId, month: b.firstNight.slice(0, 7) },
    });

  const filtered = Boolean(s.villaId || s.when || s.kind || s.sort || s.size);
  return (
    <RequirePermission perms={["availability.view"]}>
      <PageHeader
        title="Takvim Kapatma Listesi"
        subtitle={
          q.data
            ? `${q.data.total.toLocaleString("tr-TR")} kapatılmış dönem`
            : "Uygunluk takviminden kapatılan tarihler"
        }
        actions={
          <Link to="/takvim" search={{}} className="btn btn-secondary btn-md">
            Uygunluk Takvimi
          </Link>
        }
      />

      <div className="list-toolbar" role="search">
        <div className="closure-filters">
          <VillaSearch
            villas={villas.data ?? []}
            loading={villas.isPending}
            value={s.villaId ?? ""}
            withCovers={can("villas.view")}
            onSelect={(id) => set({ villaId: id || undefined })}
            emptyLabel="Tüm villalar"
            compact
          />
          <SelectField
            label="Dönem"
            value={when}
            onChange={(e) =>
              set({
                when:
                  e.target.value === "upcoming"
                    ? undefined
                    : (e.target.value as SearchParams["when"]),
              })
            }
            options={WHEN.map((w, i) => {
              const n = counts[i]?.data?.total;
              return { value: w.value, label: n === undefined ? w.label : `${w.label} (${n})` };
            })}
          />
          <SelectField
            label="Kaynak"
            value={s.kind ?? ""}
            onChange={(e) => set({ kind: (e.target.value || undefined) as SearchParams["kind"] })}
            options={KIND_OPTIONS}
          />
          <SelectField
            label="Sıralama"
            value={sort}
            onChange={(e) => set({ sort: e.target.value === "created" ? undefined : "date" })}
            options={SORT_OPTIONS}
          />
          <SelectField
            label="Sayfa başına"
            value={String(size)}
            onChange={(e) => {
              const n = Number(e.target.value) as (typeof SIZES)[number];
              set({ size: n === DEFAULT_SIZE ? undefined : n });
            }}
            options={SIZES.map((n) => ({ value: String(n), label: `${n} / sayfa` }))}
          />
        </div>
        {filtered ? (
          <Button
            size="sm"
            variant="ghost"
            className="closure-reset"
            onClick={() => void navigate({ search: {} })}
          >
            Filtreleri temizle
          </Button>
        ) : null}
      </div>

      <QueryView
        query={q}
        isEmpty={(d) => d.items.length === 0}
        empty={
          <EmptyState title="Kapatılmış tarih yok">
            {when === "past"
              ? "Bu filtrede geçmiş kapatma bulunmuyor."
              : "Uygunluk Takvimi'nden tarih kapattığınızda veya iCal ile kapalı gün geldiğinde burada listelenir."}
          </EmptyState>
        }
      >
        {(d) => (
          <div className={q.isPlaceholderData ? "is-refreshing" : undefined}>
            <DataTable
              rows={d.items}
              rowKey={(b) => b.id}
              caption="Takvim kapatma listesi. Satıra tıklayınca villanın takvimi o ayda açılır."
              onRowClick={openCalendar}
              columns={[
                {
                  key: "photo",
                  header: "Görsel",
                  hideOnMobile: true,
                  render: (b) => (
                    <span className="cell-thumb" aria-hidden>
                      {b.villaCoverUrl ? (
                        <img src={b.villaCoverUrl} alt="" loading="lazy" />
                      ) : (
                        (villaName(b.villaId).trim()[0] ?? "?").toLocaleUpperCase("tr")
                      )}
                    </span>
                  ),
                },
                {
                  key: "villa",
                  header: "Villa",
                  render: (b) => <span className="cell-villa">{villaName(b.villaId)}</span>,
                },
                {
                  key: "dates",
                  header: "Kapalı tarihler",
                  render: (b) => (
                    <StayDates checkIn={b.firstNight} checkOut={b.checkOut} nights={b.nights} />
                  ),
                },
                {
                  key: "kind",
                  header: "Kaynak",
                  render: (b) => <KindPill kind={b.kind} />,
                },
                {
                  key: "note",
                  header: "Not",
                  render: (b) => {
                    const text = b.kind === "external" ? b.summary : b.note;
                    return text ? (
                      <span className="cell-note">{text}</span>
                    ) : (
                      <span aria-hidden>—</span>
                    );
                  },
                },
                {
                  key: "by",
                  header: "Kapatan",
                  hideOnMobile: true,
                  render: (b) =>
                    b.kind === "external" ? (
                      <span className="cell-sub">
                        {b.sourceName ?? "iCal"}
                        <small>iCal takvimi</small>
                      </span>
                    ) : (
                      <span className="cell-sub">
                        {b.createdByName ?? "—"}
                        <small>{formatDate(b.createdAt.slice(0, 10))}</small>
                      </span>
                    ),
                },
                {
                  key: "actions",
                  header: "İşlem",
                  align: "right",
                  render: (b) => (
                    <span className="cell-actions">
                      {can(
                        b.kind === "external" ? "availability.update" : "availability.delete",
                      ) ? (
                        <ReopenButton block={b} villa={villaName(b.villaId)} />
                      ) : null}
                      <Link
                        to="/takvim"
                        search={{ villaId: b.villaId, month: b.firstNight.slice(0, 7) }}
                        className="btn btn-ghost btn-sm"
                        onClick={(e) => e.stopPropagation()}
                      >
                        Takvimde gör
                        <span className="sr-only">
                          : {villaName(b.villaId)}, {formatDate(b.firstNight)}
                        </span>
                      </Link>
                    </span>
                  ),
                },
              ]}
            />
            <Pagination
              offset={s.offset ?? 0}
              limit={size}
              total={d.total}
              onChange={(offset) => set({ offset })}
            />
          </div>
        )}
      </QueryView>
    </RequirePermission>
  );
}

/**
 * Kapatmayı doğrudan kaldırır; tarihler hemen rezervasyona açılır (takvime gitmeden).
 * Elle kapatma silinir; iCal kaydı ise elle pasifleştirilir (sonraki senkron bu kararı ezmez).
 */
function ReopenButton({ block, villa }: { block: Closure; villa: string }) {
  const m = useAction(
    () =>
      block.kind === "external" && block.externalEventId
        ? post(`/calendar/events/${block.externalEventId}/deactivate`)
        : del(`/calendar/blocks/${block.id}`),
    {
      success: `${villa}: ${formatDate(block.firstNight)} – ${formatDate(block.checkOut)} yeniden açıldı.`,
      invalidate: [["calendar"], ["dashboard"]],
    },
  );
  return (
    <Button
      size="sm"
      variant="secondary"
      busy={m.isPending}
      onClick={(e) => {
        e.stopPropagation();
        m.mutate(undefined);
      }}
    >
      Yeniden aç
      <span className="sr-only">
        : {villa}, {formatDate(block.firstNight)}
      </span>
    </Button>
  );
}
