import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { sitePath } from "@villa/domain";
import { z } from "zod";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Badge, Pagination, SelectField, TextField } from "../components/ui.tsx";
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

function PagesPage() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const can = useCan();
  const params = { ...s, limit: LIMIT, offset: s.offset ?? 0 };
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
            <Link className="btn btn-primary" to="/icerik/sayfalar/$id" params={{ id: "yeni" }}>
              Yeni sayfa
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
            { value: "active", label: "Yayında" },
            { value: "draft", label: "Taslak" },
          ]}
        />
        <SelectField
          label="Sıralama"
          value={s.sort ?? "updated_desc"}
          onChange={(e) => void navigate({ search: { ...s, sort: e.target.value as "title_asc" } })}
          options={[
            { value: "updated_desc", label: "Son değişen" },
            { value: "title_asc", label: "Başlık (A–Z)" },
          ]}
        />
      </div>
      <QueryView
        query={q}
        isEmpty={(d) => d.items.length === 0}
        empty={<EmptyState title="Sayfa bulunamadı" />}
      >
        {(d) => (
          <>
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
                    <Link to="/icerik/sayfalar/$id" params={{ id: r.id }}>
                      {r.title ?? "(başlıksız)"}
                    </Link>
                  ),
                },
                {
                  key: "p",
                  header: "Adres",
                  render: (r) =>
                    r.slug ? <span className="code">{sitePath("tr", "page", r.slug)}</span> : "—",
                  hideOnMobile: true,
                },
                {
                  key: "l",
                  header: "Diller",
                  render: (r) => r.locales.map((l) => l.toUpperCase()).join(", "),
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
          </>
        )}
      </QueryView>
    </>
  );
}
