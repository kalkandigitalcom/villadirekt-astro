import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { OfferDetail } from "../features/inquiries.tsx";

export const Route = createFileRoute("/_app/teklif-talepleri/$id")({
  component: guarded(["inquiries.view"], OfferPage),
});

function OfferPage() {
  const { id } = Route.useParams();
  return (
    <RequirePermission perms={["inquiries.view"]}>
      <PageHeader
        title="Teklif talebi"
        back={{ to: "/teklif-talepleri", label: "Teklif talepleri" }}
      />
      <OfferDetail id={id} />
    </RequirePermission>
  );
}
