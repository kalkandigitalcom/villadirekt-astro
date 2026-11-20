import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { MessageDetail } from "../features/inquiries.tsx";

export const Route = createFileRoute("/_app/mesajlar/$id")({
  component: guarded(["inquiries.view"], MessagePage),
});

function MessagePage() {
  const { id } = Route.useParams();
  return (
    <RequirePermission perms={["inquiries.view"]}>
      <PageHeader title="Mesaj" back={{ to: "/mesajlar", label: "Mesajlar" }} />
      <MessageDetail id={id} />
    </RequirePermission>
  );
}
