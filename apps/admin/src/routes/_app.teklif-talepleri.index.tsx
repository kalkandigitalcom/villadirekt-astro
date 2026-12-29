import { useQueries, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { StatusTabs } from "../components/filters.tsx";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { Pagination } from "../components/ui.tsx";
import { OFFER_STATUS, type Offer } from "../features/inquiries.tsx";
import { OfferCard } from "../features/offers/offer-card.tsx";
import { get, qs } from "../lib/api.ts";
import "../villas.css";
import "../offers.css";

const LIMIT = 24;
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
        title="Teklif talepleri"
        subtitle="Sitedeki teklif formundan gelenler. Uygun villaları bulup müşteriye tek bağlantıyla gönderin."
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
          search.status ? (
            <EmptyState title="Bu durumda talep yok">Başka bir durum seçin.</EmptyState>
          ) : (
            <EmptyState title="Teklif talebi yok">
              Sitedeki teklif formu doldurulduğunda talepler burada görünür.
            </EmptyState>
          )
        }
      >
        {(d) => (
          <>
            <ul className="of-grid">
              {d.items.map((o, i) => (
                <li key={o.id}>
                  <OfferCard o={o} index={i} />
                </li>
              ))}
            </ul>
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
