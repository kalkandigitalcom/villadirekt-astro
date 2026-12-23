import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { FilterChips, MoreFilters, SearchBox, StatusTabs } from "../components/filters.tsx";
import { guarded, PageHeader } from "../components/layout.tsx";
import { NavIcon } from "../components/nav-icons.tsx";
import { LocaleChips } from "../features/content/locale-chips.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Badge, Pagination, SelectField } from "../components/ui.tsx";
import { useBlogCategories } from "../features/content/hooks.ts";
import { get, qs } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDateTime } from "../lib/format.ts";

const LIMIT = 25;
const Search = z.object({
  search: z.string().optional(),
  status: z.enum(["all", "active", "draft"]).optional(),
  categoryId: z.string().optional(),
  sort: z.enum(["updated_desc", "title_asc", "published_desc"]).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
export const Route = createFileRoute("/_app/icerik/blog/")({
  validateSearch: Search,
  component: guarded(["content.view"], PostsPage),
});

interface Row {
  id: string;
  title: string | null;
  isActive: boolean;
  publishedAt: string | null;
  updatedAt: string;
  categoryName: string | null;
  author: string | null;
  locales: string[];
}

const TABS = [
  { value: "all", label: "Tümü" },
  { value: "active", label: "Yayında / planlı", tone: "ok" },
  { value: "draft", label: "Taslak", tone: "neutral" },
] as const;

function PostsPage() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const can = useCan();
  const cats = useBlogCategories();
  const params = { ...s, limit: LIMIT, offset: s.offset ?? 0 };
  const set = (p: Partial<z.infer<typeof Search>>) =>
    void navigate({ search: { ...s, ...p, offset: 0 } });
  const counts = useQueries({
    queries: TABS.map((t) => ({
      queryKey: ["posts", "count", s.search, s.categoryId, t.value],
      queryFn: () =>
        get<{ total: number }>(
          `/blog/posts${qs({ search: s.search, categoryId: s.categoryId, status: t.value, limit: 1 })}`,
        ),
      staleTime: 30_000,
    })),
  });
  const q = useQuery({
    queryKey: ["posts", params],
    queryFn: () => get<{ items: Row[]; total: number }>(`/blog/posts${qs(params)}`),
    placeholderData: keepPreviousData,
  });
  const now = Date.now();
  return (
    <>
      <PageHeader
        title="Blog yazıları"
        subtitle="Sitedeki blog içerikleri; planlı yazılar yayın tarihinde görünür."
        actions={
          can("content.create") ? (
            <Link className="btn btn-primary btn-md" to="/icerik/blog/$id" params={{ id: "yeni" }}>
              Yeni yazı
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
          <MoreFilters
            active={
              [s.categoryId, s.sort && s.sort !== "updated_desc" ? s.sort : undefined].filter(
                Boolean,
              ).length
            }
          >
            <SelectField
              label="Kategori"
              value={s.categoryId ?? ""}
              onChange={(e) => set({ categoryId: e.target.value || undefined })}
              options={[
                { value: "", label: "Tümü" },
                ...(cats.data ?? []).map((c) => ({ value: c.id, label: c.name ?? "—" })),
              ]}
            />
            <SelectField
              label="Sıralama"
              value={s.sort ?? "updated_desc"}
              onChange={(e) => set({ sort: e.target.value as "title_asc" })}
              options={[
                { value: "updated_desc", label: "Son değişen" },
                { value: "published_desc", label: "Yayın tarihi" },
                { value: "title_asc", label: "Başlık (A–Z)" },
              ]}
            />
          </MoreFilters>
        </div>
        <FilterChips
          chips={[
            s.search
              ? {
                  key: "q",
                  label: `Arama: “${s.search}”`,
                  onRemove: () => set({ search: undefined }),
                }
              : null,
            s.categoryId
              ? {
                  key: "c",
                  label: `Kategori: ${cats.data?.find((c) => c.id === s.categoryId)?.name ?? "—"}`,
                  onRemove: () => set({ categoryId: undefined }),
                }
              : null,
          ].filter((c) => c !== null)}
          onClearAll={() => set({ search: undefined, categoryId: undefined })}
        />
      </div>
      <QueryView
        query={q}
        isEmpty={(d) => d.items.length === 0}
        empty={<EmptyState title="Yazı bulunamadı" />}
      >
        {(d) => (
          <div className={q.isPlaceholderData ? "is-refreshing" : undefined}>
            <p className="muted list-count">{d.total} yazı</p>
            <DataTable
              rows={d.items}
              rowKey={(r) => r.id}
              onRowClick={(r) => void navigate({ to: "/icerik/blog/$id", params: { id: r.id } })}
              columns={[
                {
                  key: "t",
                  header: "Başlık",
                  render: (r) => (
                    <span className="ct-title">
                      <span className="ct-icon" aria-hidden>
                        <NavIcon name="/icerik/blog" size={16} />
                      </span>
                      <span>
                        <Link to="/icerik/blog/$id" params={{ id: r.id }}>
                          {r.title ?? "(başlıksız)"}
                        </Link>
                        <span className="ct-sub is-text">{r.author ?? "Yazar belirtilmemiş"}</span>
                      </span>
                    </span>
                  ),
                },
                {
                  key: "c",
                  header: "Kategori",
                  render: (r) =>
                    r.categoryName ? <span className="cat-pill">{r.categoryName}</span> : "—",
                  hideOnMobile: true,
                },
                {
                  key: "s",
                  header: "Durum",
                  render: (r) =>
                    !r.isActive ? (
                      <Badge>Taslak</Badge>
                    ) : r.publishedAt && Date.parse(r.publishedAt) > now ? (
                      <Badge tone="info">Planlı</Badge>
                    ) : (
                      <Badge tone="success">Yayında</Badge>
                    ),
                },
                { key: "p", header: "Yayın", render: (r) => formatDateTime(r.publishedAt) },
                {
                  key: "l",
                  header: "Diller",
                  render: (r) => <LocaleChips locales={r.locales} />,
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
