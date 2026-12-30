import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { MessageView } from "../features/messages/message-view.tsx";

export const Route = createFileRoute("/_app/mesajlar/$id")({
  component: guarded(["inquiries.view"], MessagePage),
});

/** Tek mesaj (bildirim ve işlem geçmişi bağlantıları buraya gelir). */
function MessagePage() {
  const { id } = Route.useParams();
  const navigate = Route.useNavigate();
  return (
    <RequirePermission perms={["inquiries.view"]}>
      <PageHeader title="Mesaj" back={{ to: "/mesajlar", label: "Mesajlar" }} />
      <div className="ms-pane ms-page">
        <MessageView key={id} id={id} onGone={() => void navigate({ to: "/mesajlar" })} />
      </div>
    </RequirePermission>
  );
}
