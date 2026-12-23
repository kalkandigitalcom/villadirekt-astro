import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { sitePath } from "@villa/domain";
import { z } from "zod";
import { FilterChips, MoreFilters, SearchBox, StatusTabs } from "../components/filters.tsx";
import { guarded, PageHeader } from "../components/layout.tsx";
import { NavIcon } from "../components/nav-icons.tsx";
import { LocaleChips } from "../features/content/locale-chips.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Badge, Pagination, SelectField } from "../components/ui.tsx";
import { get, qs } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDateTime } from "../lib/format.ts";

const LIMIT = 25;
const Search = z.object({
  search: z.string().optional(),
  status: z.enum(["all", "active", "draft"]).optional(),
  sort: z.enum(["updated_desc", "title_asc"]).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
export const Route = createFileRoute("/_app/icerik/sayfalar/")({
  validateSearch: Search,
  component: guarded(["content.view"], PagesPage),
});

interface Row {
  id: string;
  title: string | null;
  slug: string | null;
  isActive: boolean;
  noindex: boolean;
  updatedAt: string;
  locales: string[];
}

const TABS = [
  { value: "all", label: "Tümü" },
  { value: "active", label: "Yayında", tone: "ok" },
  { value: "draft", label: "Taslak", tone: "neutral" },
] as const;

function PagesPage() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const can = useCan();
  const params = { ...s, limit: LIMIT, offset: s.offset ?? 0 };
  const set = (p: Partial<z.infer<typeof Search>>) =>
    void navigate({ search: { ...s, ...p, offset: 0 } });
  const counts = useQueries({
    queries: TABS.map((t) => ({
      queryKey: ["pages", "count", s.search, t.value],
      queryFn: () =>
        get<{ total: number }>(`/pages${qs({ search: s.search, status: t.value, limit: 1 })}`),
      staleTime: 30_000,
    })),
  });
  const q = useQuery({
    queryKey: ["pages", params],
    queryFn: () => get<{ items: Row[]; total: number }>(`/pages${qs(params)}`),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHeader
        title="Sayfalar"
        subtitle="Hakkımızda, koşullar gibi sabit sayfalar."
        actions={
          can("content.create") ? (
            <Link
              className="btn btn-primary btn-md"
              to="/icerik/sayfalar/$id"
              params={{ id: "yeni" }}
            >
              Yeni sayfa
            </Link>
          ) : null
        }
      />
      <div className="list-toolbar" role="search">
        <StatusTabs<"all" | "active" | "draft">
          label="Durum"
          value={s.status ?? "all"}
          onChange={(v) => set({ status: v ?? "all" })}
          options={TABS.map((t, i) => ({ ...t, count: counts[i]?.data?.total }))}
        />
        <div className="filters list-filters">
          <SearchBox
            label="Ara"
            placeholder="Başlık veya adres"
            value={s.search ?? ""}
            onCommit={(search) => set({ search })}
          />
          <MoreFilters active={s.sort && s.sort !== "updated_desc" ? 1 : 0}>
            <SelectField
              label="Sıralama"
              value={s.sort ?? "updated_desc"}
              onChange={(e) => set({ sort: e.target.value as "title_asc" })}
              options={[
                { value: "updated_desc", label: "Son değişen" },
                { value: "title_asc", label: "Başlık (A–Z)" },
              ]}
            />
          </MoreFilters>
        </div>
        <FilterChips
          chips={
            s.search
              ? [
                  {
                    key: "q",
                    label: `Arama: “${s.search}”`,
                    onRemove: () => set({ search: undefined }),
                  },
                ]
              : []
          }
          onClearAll={() => set({ search: undefined })}
        />
      </div>
      <QueryView
        query={q}
        isEmpty={(d) => d.items.length === 0}
        empty={<EmptyState title="Sayfa bulunamadı" />}
      >
        {(d) => (
          <div className={q.isPlaceholderData ? "is-refreshing" : undefined}>
            <p className="muted list-count">{d.total} sayfa</p>
            <DataTable
              rows={d.items}
              rowKey={(r) => r.id}
              onRowClick={(r) =>
                void navigate({ to: "/icerik/sayfalar/$id", params: { id: r.id } })
              }
              columns={[
                {
                  key: "t",
                  header: "Başlık",
                  render: (r) => (
                    <span className="ct-title">
                      <span className="ct-icon" aria-hidden>
                        <NavIcon name="/icerik/sayfalar" size={16} />
                      </span>
                      <span>
                        <Link to="/icerik/sayfalar/$id" params={{ id: r.id }}>
                          {r.title ?? "(başlıksız)"}
                        </Link>
                        <span className="ct-sub">
                          {r.slug ? sitePath("tr", "page", r.slug) : "Adres yok"}
                        </span>
                      </span>
                    </span>
                  ),
                },
                {
                  key: "l",
                  header: "Diller",
                  render: (r) => <LocaleChips locales={r.locales} />,
                },
                {
                  key: "s",
                  header: "Durum",
                  render: (r) => (
                    <span>
                      {r.isActive ? <Badge tone="success">Yayında</Badge> : <Badge>Taslak</Badge>}{" "}
                      {r.noindex ? <Badge tone="warning">noindex</Badge> : null}
                    </span>
                  ),
                },
                {
                  key: "u",
                  header: "Son değişiklik",
                  render: (r) => formatDateTime(r.updatedAt),
                  hideOnMobile: true,
                },
              ]}
            />
            <Pagination
              offset={params.offset}
              limit={LIMIT}
              total={d.total}
              onChange={(offset) => void navigate({ search: { ...s, offset } })}
            />
          </div>
        )}
      </QueryView>
    </>
  );
}
