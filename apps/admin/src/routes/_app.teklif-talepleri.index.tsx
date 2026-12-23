import { useQueries, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { Drawer } from "../components/drawer.tsx";
import { StatusTabs } from "../components/filters.tsx";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Badge, Button, Pagination } from "../components/ui.tsx";
import { OFFER_STATUS, OfferDetail, type Offer } from "../features/inquiries.tsx";
import { get, qs } from "../lib/api.ts";
import { formatDate, formatDateTime } from "../lib/format.ts";

const LIMIT = 50;
const STATUSES = ["pending", "contacted", "closed"] as const;
const TONE: Record<Offer["status"], string> = {
  pending: "warn",
  contacted: "info",
  closed: "neutral",
};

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
  const [preview, setPreview] = useState<Offer | null>(null);
  const params = { status: search.status, limit: LIMIT, offset: search.offset ?? 0 };
  const q = useQuery({
    queryKey: ["inquiries", "offers", params],
    queryFn: () => get<{ items: Offer[]; total: number }>(`/inquiries/offers${qs(params)}`),
  });
  // Sekme sayıları: mevcut liste uç noktasından yalnız toplam (limit=1).
  const counts = useQueries({
    queries: [undefined, ...STATUSES].map((status) => ({
      queryKey: ["inquiries", "offers", "count", status ?? "all"],
      queryFn: () => get<{ total: number }>(`/inquiries/offers${qs({ status, limit: 1 })}`),
      staleTime: 30_000,
    })),
  });
  return (
    <RequirePermission perms={["inquiries.view"]}>
      <PageHeader
        title="Teklif Talepleri"
        subtitle="Sitedeki “bana villa bul” formundan gelen talepler."
      />
      <div className="list-toolbar">
        <StatusTabs
          label="Durum"
          value={search.status}
          onChange={(status) => void navigate({ search: status ? { status } : {} })}
          options={[
            { value: undefined, label: "Tümü", count: counts[0]?.data?.total },
            ...STATUSES.map((st, i) => ({
              value: st,
              label: OFFER_STATUS[st].label,
              count: counts[i + 1]?.data?.total,
              tone: TONE[st],
            })),
          ]}
        />
      </div>
      <QueryView
        query={q}
        isEmpty={(d) => d.items.length === 0}
        empty={
          <EmptyState title="Teklif talebi yok">
            Sitedeki form doldurulduğunda talepler burada listelenir.
          </EmptyState>
        }
      >
        {(d) => (
          <>
            <DataTable
              rows={d.items}
              rowKey={(o) => o.id}
              caption="Teklif talepleri. Satıra tıklayınca sağda önizleme açılır."
              onRowClick={(o) => setPreview(o)}
              columns={[
                {
                  key: "n",
                  header: "Ad",
                  render: (o) => (
                    <Link
                      to="/teklif-talepleri/$id"
                      params={{ id: o.id }}
                      className="cell-strong"
                      onClick={(e) => e.stopPropagation()}
                    >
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
                {
                  key: "l",
                  header: "Dil",
                  render: (x) => (x.locale ? x.locale.toUpperCase() : "—"),
                  hideOnMobile: true,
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
      <Drawer
        open={!!preview}
        onClose={() => setPreview(null)}
        title="Teklif talebi"
        footer={
          preview ? (
            <>
              <Button variant="ghost" onClick={() => setPreview(null)}>
                Kapat
              </Button>
              <Link
                to="/teklif-talepleri/$id"
                params={{ id: preview.id }}
                className="btn btn-primary btn-md"
              >
                Tam sayfada aç
              </Link>
            </>
          ) : null
        }
      >
        {preview ? <OfferDetail id={preview.id} /> : null}
      </Drawer>
    </RequirePermission>
  );
}
