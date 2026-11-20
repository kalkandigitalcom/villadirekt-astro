import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Badge, Card, Pagination, SelectField } from "../components/ui.tsx";
import { OFFER_STATUS, type Offer } from "../features/inquiries.tsx";
import { get, qs } from "../lib/api.ts";
import { formatDate, formatDateTime } from "../lib/format.ts";

const LIMIT = 50;
export const Route = createFileRoute("/_app/teklif-talepleri/")({
  validateSearch: z.object({
    status: z.enum(["pending", "contacted", "closed"]).optional(),
    offset: z.coerce.number().int().min(0).optional(),
  }),
  component: guarded(["inquiries.view"], OffersPage),
});

function OffersPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const params = { status: search.status, limit: LIMIT, offset: search.offset ?? 0 };
  const q = useQuery({
    queryKey: ["inquiries", "offers", params],
    queryFn: () => get<{ items: Offer[]; total: number }>(`/inquiries/offers${qs(params)}`),
  });
  return (
    <RequirePermission perms={["inquiries.view"]}>
      <PageHeader
        title="Teklif talepleri"
        subtitle="Sitedeki “bana villa bul” formundan gelen talepler."
      />
      <Card>
        <div className="card-body grid grid-4">
          <SelectField
            label="Durum"
            value={search.status ?? ""}
            onChange={(e) =>
              void navigate({
                search: {
                  ...(e.target.value ? { status: e.target.value as Offer["status"] } : {}),
                },
              })
            }
            options={[
              { value: "", label: "Tümü" },
              ...Object.entries(OFFER_STATUS).map(([value, s]) => ({ value, label: s.label })),
            ]}
          />
        </div>
      </Card>
      <QueryView
        query={q}
        isEmpty={(d) => d.items.length === 0}
        empty={<EmptyState title="Teklif talebi yok" />}
      >
        {(d) => (
          <>
            <DataTable
              rows={d.items}
              rowKey={(o) => o.id}
              columns={[
                {
                  key: "n",
                  header: "Ad",
                  render: (o) => (
                    <Link to="/teklif-talepleri/$id" params={{ id: o.id }}>
                      {o.fullName}
                    </Link>
                  ),
                },
                { key: "p", header: "Telefon", render: (o) => o.phone ?? "—", hideOnMobile: true },
                {
                  key: "d",
                  header: "Tarih",
                  render: (o) =>
                    o.startDate
                      ? `${formatDate(o.startDate)} – ${o.endDate ? formatDate(o.endDate) : "…"}`
                      : "Esnek",
                },
                {
                  key: "k",
                  header: "Kişi",
                  render: (o) => o.adults + o.children,
                  hideOnMobile: true,
                },
                {
                  key: "s",
                  header: "Durum",
                  render: (o) => (
                    <Badge tone={OFFER_STATUS[o.status].tone}>{OFFER_STATUS[o.status].label}</Badge>
                  ),
                },
                { key: "c", header: "Gönderim", render: (o) => formatDateTime(o.createdAt) },
              ]}
            />
            <Pagination
              offset={params.offset}
              limit={LIMIT}
              total={d.total}
              onChange={(offset) => void navigate({ search: { ...search, offset } })}
            />
          </>
        )}
      </QueryView>
    </RequirePermission>
  );
}
