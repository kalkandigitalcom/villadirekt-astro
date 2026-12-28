import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { FilterChips, MoreFilters, SearchBox, StatusTabs } from "../components/filters.tsx";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Badge, Button, Modal, Pagination, SelectField, TextField } from "../components/ui.tsx";
import { useEnabledLocales } from "../features/content/locale-editor.tsx";
import { flattenRegions, useRegions } from "../features/villas/hooks.ts";
import { VillaList, type VillaRow } from "../features/villas/villa-list.tsx";
import { get, post, qs } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDateTime } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";
import { Icon } from "../components/icon.tsx";

const Search = z.object({
  search: z.string().optional(),
  regionId: z.string().optional(),
  status: z.enum(["all", "active", "draft", "deleted"]).optional(),
  sort: z.enum(["manual", "updated_desc", "title_asc"]).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
export const Route = createFileRoute("/_app/villalar/")({
  validateSearch: Search,
  component: guarded(["villas.view"], VillasPage),
});

const LIMIT = 50;

const STATUS_TABS = [
  { value: "all", label: "Tümü" },
  { value: "active", label: "Yayında", tone: "ok" },
  { value: "draft", label: "Taslak", tone: "neutral" },
  { value: "deleted", label: "Silinmiş", tone: "danger" },
] as const;
type Status = (typeof STATUS_TABS)[number]["value"];

function VillaStatus({ v }: { v: VillaRow }) {
  return v.deletedAt ? (
    <Badge tone="danger">Silinmiş</Badge>
  ) : v.isActive ? (
    <Badge tone="success">Yayında</Badge>
  ) : (
    <Badge>Taslak</Badge>
  );
}

function VillasPage() {
  const s = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const can = useCan();
  const regions = useRegions(can("regions.view"));
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState<"grid" | "table">("grid");
  const set = (p: Partial<z.infer<typeof Search>>) =>
    void navigate({ search: (prev) => ({ ...prev, ...p, offset: p.offset ?? 0 }) });
  const q = useQuery({
    queryKey: ["villas", "list", s],
    queryFn: () =>
      get<{ items: VillaRow[]; total: number; from?: string; positions?: number }>(
        `/villas${qs({ ...s, limit: LIMIT })}`,
      ),
    placeholderData: keepPreviousData,
  });
  // Sekme sayıları (mevcut liste uç noktası, yalnız toplam); arama ve bölge filtresi korunur.
  const counts = useQueries({
    queries: STATUS_TABS.map((t) => ({
      queryKey: ["villas", "count", s.search, s.regionId, t.value],
      queryFn: () =>
        get<{ total: number }>(
          `/villas${qs({ search: s.search, regionId: s.regionId, status: t.value, limit: 1 })}`,
        ),
      staleTime: 30_000,
    })),
  });
  const regionLabel = (id: string) =>
    flattenRegions(regions.data ?? [])
      .find((r) => r.id === id)
      ?.label.replace(/^(— )+/, "") ?? "Bölge";
  const chips = [
    s.search
      ? { key: "q", label: `Arama: “${s.search}”`, onRemove: () => set({ search: undefined }) }
      : null,
    s.regionId
      ? {
          key: "r",
          label: `Bölge: ${regionLabel(s.regionId)}`,
          onRemove: () => set({ regionId: undefined }),
        }
      : null,
  ].filter((c) => c !== null);
  return (
    <RequirePermission perms={["villas.view"]}>
      <PageHeader
        title="Villalar"
        subtitle="Portföydeki villalar, yayın durumu ve içerik hazırlığı."
        actions={
          <>
            <Link to="/villalar/cop-kutusu" className="btn btn-secondary btn-md">
              <Icon name="trash" size={15} /> Çöp kutusu
            </Link>
            {can("villas.create") ? (
              <Button variant="primary" onClick={() => setCreating(true)}>
                <Icon name="plus" size={15} /> Yeni villa
              </Button>
            ) : null}
          </>
        }
      />
      <div className="list-toolbar" role="search">
        <StatusTabs<Status>
          label="Durum"
          value={(s.status ?? "all") as Status}
          onChange={(v) => set({ status: (v ?? "all") as never })}
          options={STATUS_TABS.map((t, i) => ({
            value: t.value,
            label: t.label,
            count: counts[i]?.data?.total,
            ...("tone" in t ? { tone: t.tone } : {}),
          }))}
        />
        <div className="filters list-filters">
          <SearchBox
            label="Ara"
            placeholder="Villa adı ara"
            value={s.search ?? ""}
            onCommit={(search) => set({ search })}
          />
          <MoreFilters
            active={
              [s.regionId, s.sort && s.sort !== "manual" ? s.sort : undefined].filter(Boolean)
                .length
            }
          >
            <SelectField
              label="Sıralama"
              value={s.sort ?? "manual"}
              onChange={(e) => set({ sort: e.target.value as never })}
              options={[
                { value: "manual", label: "Site sırası" },
                { value: "updated_desc", label: "Son değişen" },
                { value: "title_asc", label: "Ada göre (A–Z)" },
              ]}
            />
            {regions.data ? (
              <SelectField
                label="Bölge (alt bölgeler dahil)"
                value={s.regionId ?? ""}
                onChange={(e) => set({ regionId: e.target.value || undefined })}
                options={[
                  { value: "", label: "Tümü" },
                  ...flattenRegions(regions.data).map((r) => ({ value: r.id, label: r.label })),
                ]}
              />
            ) : null}
          </MoreFilters>
          <div className="view-toggle" role="group" aria-label="Görünüm">
            <button type="button" aria-pressed={view === "grid"} onClick={() => setView("grid")}>
              Kart
            </button>
            <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")}>
              Tablo
            </button>
          </div>
        </div>
        <FilterChips
          chips={chips}
          onClearAll={() => set({ search: undefined, regionId: undefined })}
        />
      </div>
      <QueryView
        query={q}
        isEmpty={(d) => d.items.length === 0}
        empty={
          <EmptyState title="Villa bulunamadı">
            {chips.length
              ? "Arama veya filtreleri değiştirmeyi deneyin."
              : "Henüz bu durumda villa yok."}
          </EmptyState>
        }
      >
        {({ items: rows, total, from, positions }) => (
          <div className={q.isPlaceholderData ? "is-refreshing" : undefined}>
            <p className="muted list-count">{total} villa</p>
            {view === "grid" ? (
              <VillaList rows={rows} from={from} positions={positions} />
            ) : (
              <DataTable
                rows={rows}
                rowKey={(v) => v.id}
                caption="Villa listesi"
                onRowClick={(v) => void navigate({ to: "/villalar/$id", params: { id: v.id } })}
                columns={[
                  {
                    key: "pos",
                    header: "Sıra",
                    align: "right",
                    render: (v) => v.position ?? "—",
                  },
                  {
                    key: "img",
                    header: "",
                    render: (v) =>
                      v.coverUrl ? (
                        <img src={v.coverUrl} alt="" width={64} height={48} className="thumb-sm" />
                      ) : (
                        <span className="muted">—</span>
                      ),
                    hideOnMobile: true,
                  },
                  {
                    key: "name",
                    header: "Villa",
                    render: (v) => (
                      <span>
                        <strong>{v.realTitle ?? v.title}</strong>
                        {v.realTitle && v.title && v.title !== v.realTitle ? (
                          <span className="muted"> · {v.title}</span>
                        ) : null}
                      </span>
                    ),
                  },
                  { key: "region", header: "Bölge", render: (v) => v.regionName ?? "—" },
                  { key: "state", header: "Durum", render: (v) => <VillaStatus v={v} /> },
                  {
                    key: "cap",
                    header: "Kapasite",
                    align: "right",
                    render: (v) => v.maxGuests ?? "—",
                    hideOnMobile: true,
                  },
                  {
                    key: "img2",
                    header: "Görsel",
                    align: "right",
                    render: (v) => v.imageCount,
                    hideOnMobile: true,
                  },
                  {
                    key: "upd",
                    header: "Güncelleme",
                    render: (v) => formatDateTime(v.updatedAt),
                    hideOnMobile: true,
                  },
                ]}
              />
            )}
            <Pagination
              offset={s.offset ?? 0}
              limit={LIMIT}
              total={total}
              onChange={(offset) => set({ offset })}
            />
          </div>
        )}
      </QueryView>
      {creating ? <CreateVillaDialog onClose={() => setCreating(false)} /> : null}
    </RequirePermission>
  );
}

function CreateVillaDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const can = useCan();
  const regions = useRegions(can("regions.view"));
  const { defaultLocale, ready } = useEnabledLocales();
  const language = new Intl.DisplayNames(["tr"], { type: "language" }).of(defaultLocale);
  const [realTitle, setRealTitle] = useState("");
  const [title, setTitle] = useState("");
  const [regionId, setRegionId] = useState("");
  const [titleError, setTitleError] = useState<string | null>(null);
  const m = useAction(
    () =>
      post<{ id: string }>("/villas", {
        realTitle: realTitle.trim() || null,
        regionId: regionId || null,
        translations: [{ locale: defaultLocale, title }],
      }),
    {
      success: "Villa taslağı oluşturuldu.",
      invalidate: [["villas"]],
      onSuccess: (v) => void navigate({ to: "/villalar/$id", params: { id: v.id } }),
    },
  );
  return (
    <Modal
      open
      title="Yeni villa"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button
            variant="primary"
            busy={m.isPending}
            disabled={!ready}
            onClick={() => {
              if (!title.trim()) return setTitleError("Başlık zorunlu.");
              setTitleError(null);
              m.mutate(undefined);
            }}
          >
            Oluştur
          </Button>
        </>
      }
    >
      <div className="stack">
        <TextField
          label="Villanın gerçek ismi"
          hint="İsteğe bağlı; müşteriye gösterilmez."
          value={realTitle}
          error={m.fieldErrors["realTitle"]}
          onChange={(e) => setRealTitle(e.target.value)}
        />
        <TextField
          label="Başlık"
          hint={`Sitede görünen ad (${language}). Diğer dilleri villa sayfasında ekleyebilirsiniz.`}
          value={title}
          error={
            titleError ?? m.fieldErrors["translations.0.title"] ?? m.fieldErrors["translations"]
          }
          onChange={(e) => setTitle(e.target.value)}
          required
        />
        <SelectField
          label="Bölge"
          value={regionId}
          onChange={(e) => setRegionId(e.target.value)}
          options={[
            { value: "", label: "Seçilmedi" },
            ...flattenRegions(regions.data ?? []).map((r) => ({ value: r.id, label: r.label })),
          ]}
        />
      </div>
    </Modal>
  );
}
