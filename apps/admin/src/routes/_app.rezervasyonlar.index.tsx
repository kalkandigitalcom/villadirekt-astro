import { Icon } from "../components/icon.tsx";
import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { z } from "zod";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { DateRangeField } from "../components/date-picker.tsx";
import { SearchBox, StatusTabs, StayDates } from "../components/filters.tsx";
import { Button, Pagination, SelectField } from "../components/ui.tsx";
import { useVillaOptions, villaLabel } from "../features/reservations/hooks.ts";
import { ReservationList } from "../features/reservations/reservation-list.tsx";
import { VillaSearch } from "../features/reservations/villa-search.tsx";
import type { Reservation } from "../features/reservations/types.ts";
import "../reservations.css";
import { get, qs } from "../lib/api.ts";
import { PRESETS } from "../lib/dates.ts";
import { useCan } from "../lib/auth.ts";
import { formatMoney, RESERVATION_STATUS } from "../lib/format.ts";

const Search = z.object({
  status: z.enum(["pending", "confirmed", "rejected", "cancelled"]).optional(),
  villaId: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  search: z.string().optional(),
  source: z.enum(["public", "admin"]).optional(),
  size: z.union([z.literal(25), z.literal(50), z.literal(100)]).optional(),
  offset: z.number().int().min(0).optional(),
});
type SearchParams = z.infer<typeof Search>;

export const Route = createFileRoute("/_app/rezervasyonlar/")({
  validateSearch: Search,
  component: guarded(["reservations.view"], ReservationsPage),
});

const SIZES = [25, 50, 100] as const;
const DEFAULT_SIZE = 50;
const STATUSES = ["pending", "confirmed", "cancelled", "rejected"] as const;
const TAB_TONE = { pending: "warn", confirmed: "ok", cancelled: "danger", rejected: "neutral" };

function ReservationsPage() {
  const s = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const can = useCan();
  const villas = useVillaOptions();
  const [view, setView] = useState<"card" | "table">("card");
  const set = (patch: Partial<SearchParams>) =>
    void navigate({ search: (prev) => ({ ...prev, ...patch, offset: patch.offset ?? 0 }) });
  const { size: sizeParam, ...filters } = s;
  const size = sizeParam ?? DEFAULT_SIZE;
  const q = useQuery({
    queryKey: ["reservations", s],
    queryFn: () =>
      get<{ items: Reservation[]; total: number }>(
        `/reservations${qs({ ...filters, limit: size })}`,
      ),
    placeholderData: keepPreviousData,
  });
  // Durum seçeneklerindeki sayılar: diğer filtreler aynen uygulanır, yalnız durum değişir (mevcut liste uç noktası).
  const { status: _status, offset: _offset, ...base } = filters;
  const counts = useQueries({
    queries: [undefined, ...STATUSES].map((status) => ({
      queryKey: ["reservations", "count", base, status ?? "all"],
      queryFn: () => get<{ total: number }>(`/reservations${qs({ ...base, status, limit: 1 })}`),
      staleTime: 30_000,
    })),
  });
  const count = (i: number) => counts[i]?.data?.total;
  const villaName = useMemo(() => {
    const m = new Map((villas.data ?? []).map((v) => [v.id, villaLabel(v)]));
    return (id: string) => m.get(id) ?? "—";
  }, [villas.data]);
  const filtered = Boolean(
    s.villaId || s.search || s.status || s.from || s.to || s.source || s.size,
  );

  return (
    <RequirePermission perms={["reservations.view"]}>
      <PageHeader
        title="Rezervasyonlar"
        subtitle={
          q.data
            ? `${q.data.total.toLocaleString("tr-TR")} kayıt listeleniyor`
            : "Rezervasyon kayıtları"
        }
        actions={
          can("reservations.create") ? (
            <Link to="/rezervasyonlar/yeni" className="btn btn-primary btn-md">
              <Icon name="plus" size={15} /> Yeni rezervasyon
            </Link>
          ) : null
        }
      />

      <div className="list-toolbar" role="search">
        <div className="rl-toolbar-top">
          <StatusTabs<NonNullable<SearchParams["status"]>>
            label="Durum"
            value={s.status}
            onChange={(status) => set({ status })}
            options={[undefined, ...STATUSES].map((st, i) => ({
              value: st,
              label: st ? (RESERVATION_STATUS[st]?.label ?? st) : "Tümü",
              count: count(i),
              ...(st ? { tone: TAB_TONE[st] } : {}),
            }))}
          />
          <div className="view-toggle" role="group" aria-label="Görünüm">
            <button type="button" aria-pressed={view === "card"} onClick={() => setView("card")}>
              Kart
            </button>
            <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")}>
              Tablo
            </button>
          </div>
        </div>
        <div className="list-filter-row res-filters">
          <VillaSearch
            villas={villas.data ?? []}
            loading={villas.isPending}
            value={s.villaId ?? ""}
            withCovers={can("villas.view")}
            onSelect={(id) => set({ villaId: id || undefined })}
            emptyLabel="Tüm villalar"
            compact
          />
          <SearchBox
            label="Ara"
            value={s.search ?? ""}
            placeholder={can("guests.view_pii") ? "Kod, ad, telefon, e-posta" : "Rezervasyon kodu"}
            onCommit={(search) => set({ search })}
          />
          <DateRangeField
            className="filter-range"
            fromLabel="Başlangıç"
            toLabel="Bitiş"
            from={s.from ?? ""}
            to={s.to ?? ""}
            onChange={(r) => set({ from: r.from || undefined, to: r.to || undefined })}
            presets={[
              PRESETS.today,
              PRESETS.thisWeek,
              PRESETS.thisMonth,
              PRESETS.next30,
              PRESETS.nextMonth,
              PRESETS.last7,
              PRESETS.last30,
            ]}
          />
          <SelectField
            label="Kaynak"
            value={s.source ?? ""}
            onChange={(e) =>
              set({ source: (e.target.value || undefined) as SearchParams["source"] })
            }
            options={[
              { value: "", label: "Tüm kaynaklar" },
              { value: "public", label: "Site" },
              { value: "admin", label: "Panel" },
            ]}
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
            className="filter-reset"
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
          <EmptyState title="Rezervasyon bulunamadı">
            {filtered
              ? "Seçili filtrelere uyan kayıt yok. Filtreleri değiştirmeyi deneyin."
              : "Henüz kayıt yok. Web sitesinden gelen talepler ve panelden oluşturulanlar burada listelenir."}
          </EmptyState>
        }
      >
        {(d) => (
          <div className={q.isPlaceholderData ? "is-refreshing" : undefined}>
            {view === "card" ? (
              <ReservationList rows={d.items} villaName={villaName} />
            ) : (
              <DataTable
                rows={d.items}
                rowKey={(r) => r.id}
                caption="Rezervasyon listesi. Satıra tıklayınca rezervasyon detayı açılır."
                onRowClick={(r) =>
                  void navigate({ to: "/rezervasyonlar/$id", params: { id: r.id } })
                }
                // Durum sütunu yerine satır rengi (onaylı yeşil, bekleyen sarı, iptal kırmızı, red gri). Renk tek
                // başına bilgi taşımasın diye durum, kod hücresinde ekran okuyucuya ayrıca okunur.
                rowClassName={(r) => `row-st row-st-${r.status}`}
                columns={[
                  {
                    key: "code",
                    header: "Kod",
                    render: (r) => (
                      <span className="cell-code">
                        <Link
                          to="/rezervasyonlar/$id"
                          params={{ id: r.id }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {r.code}
                        </Link>
                        <span className={`src-chip src-${r.source}`}>
                          {r.source === "public" ? "Site" : "Panel"}
                        </span>
                        <span className="sr-only">
                          , durum: {RESERVATION_STATUS[r.status]?.label}
                        </span>
                      </span>
                    ),
                  },
                  {
                    key: "photo",
                    header: "Görsel",
                    render: (r) => (
                      <span className="cell-thumb" aria-hidden>
                        {r.villaCoverUrl ? (
                          <img src={r.villaCoverUrl} alt="" loading="lazy" />
                        ) : (
                          (villaName(r.villaId).trim()[0] ?? "?").toLocaleUpperCase("tr")
                        )}
                      </span>
                    ),
                    hideOnMobile: true,
                  },
                  {
                    key: "villa",
                    header: "Villa",
                    render: (r) => <span className="cell-villa">{villaName(r.villaId)}</span>,
                    hideOnMobile: true,
                  },
                  { key: "guest", header: "Misafir", render: (r) => r.guestName },
                  {
                    key: "dates",
                    header: "Tarih",
                    render: (r) => (
                      <StayDates checkIn={r.checkIn} checkOut={r.checkOut} nights={r.nights} />
                    ),
                  },
                  {
                    key: "paid",
                    header: "Ödenen",
                    align: "right",
                    render: (r) => (
                      <span className={`cell-money ${r.paidTryMinor > 0 ? "" : "is-zero"}`}>
                        {formatMoney(r.paidTryMinor)}
                      </span>
                    ),
                  },
                  {
                    key: "total",
                    header: "Toplam",
                    align: "right",
                    render: (r) => (
                      <span className="cell-money">{formatMoney(r.totalTryMinor)}</span>
                    ),
                  },
                ]}
              />
            )}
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
