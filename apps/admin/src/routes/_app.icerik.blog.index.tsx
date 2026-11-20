import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Badge, Pagination, SelectField, TextField } from "../components/ui.tsx";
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

function PostsPage() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const can = useCan();
  const cats = useBlogCategories();
  const params = { ...s, limit: LIMIT, offset: s.offset ?? 0 };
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
        actions={
          can("content.create") ? (
            <Link className="btn btn-primary" to="/icerik/blog/$id" params={{ id: "yeni" }}>
              Yeni yazı
            </Link>
          ) : null
        }
      />
      <div className="filters">
        <TextField
          label="Ara"
          placeholder="Başlık veya adres"
          defaultValue={s.search ?? ""}
          onKeyDown={(e) =>
            e.key === "Enter" &&
            void navigate({
              search: {
                ...s,
                offset: 0,
                search: (e.target as HTMLInputElement).value || undefined,
              },
            })
          }
        />
        <SelectField
          label="Durum"
          value={s.status ?? "all"}
          onChange={(e) =>
            void navigate({ search: { ...s, offset: 0, status: e.target.value as "all" } })
          }
          options={[
            { value: "all", label: "Tümü" },
            { value: "active", label: "Yayında / planlı" },
            { value: "draft", label: "Taslak" },
          ]}
        />
        <SelectField
          label="Kategori"
          value={s.categoryId ?? ""}
          onChange={(e) =>
            void navigate({ search: { ...s, offset: 0, categoryId: e.target.value || undefined } })
          }
          options={[
            { value: "", label: "Tümü" },
            ...(cats.data ?? []).map((c) => ({ value: c.id, label: c.name ?? "—" })),
          ]}
        />
        <SelectField
          label="Sıralama"
          value={s.sort ?? "updated_desc"}
          onChange={(e) => void navigate({ search: { ...s, sort: e.target.value as "title_asc" } })}
          options={[
            { value: "updated_desc", label: "Son değişen" },
            { value: "published_desc", label: "Yayın tarihi" },
            { value: "title_asc", label: "Başlık (A–Z)" },
          ]}
        />
      </div>
      <QueryView
        query={q}
        isEmpty={(d) => d.items.length === 0}
        empty={<EmptyState title="Yazı bulunamadı" />}
      >
        {(d) => (
          <>
            <DataTable
              rows={d.items}
              rowKey={(r) => r.id}
              onRowClick={(r) => void navigate({ to: "/icerik/blog/$id", params: { id: r.id } })}
              columns={[
                {
                  key: "t",
                  header: "Başlık",
                  render: (r) => (
                    <Link to="/icerik/blog/$id" params={{ id: r.id }}>
                      {r.title ?? "(başlıksız)"}
                    </Link>
                  ),
                },
                {
                  key: "c",
                  header: "Kategori",
                  render: (r) => r.categoryName ?? "—",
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
                  render: (r) => r.locales.map((l) => l.toUpperCase()).join(", "),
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
          </>
        )}
      </QueryView>
    </>
  );
}
