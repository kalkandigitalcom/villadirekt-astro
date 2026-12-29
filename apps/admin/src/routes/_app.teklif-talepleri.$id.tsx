import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { QueryView } from "../components/states.tsx";
import type { Offer } from "../features/inquiries.tsx";
import { OfferCard } from "../features/offers/offer-card.tsx";
import { get } from "../lib/api.ts";
import "../villas.css";
import "../offers.css";

export const Route = createFileRoute("/_app/teklif-talepleri/$id")({
  component: guarded(["inquiries.view"], OfferPage),
});

function OfferPage() {
  const { id } = Route.useParams();
  const navigate = Route.useNavigate();
  const q = useQuery({
    queryKey: ["inquiries", "offer", id],
    queryFn: () => get<Offer>(`/inquiries/offers/${id}`),
  });
  return (
    <RequirePermission perms={["inquiries.view"]}>
      <PageHeader
        title="Teklif talebi"
        back={{ to: "/teklif-talepleri", label: "Teklif talepleri" }}
      />
      <div className="of-page">
        <QueryView query={q}>
          {(o) => (
            <OfferCard o={o} full onDeleted={() => void navigate({ to: "/teklif-talepleri" })} />
          )}
        </QueryView>
      </div>
    </RequirePermission>
  );
}
