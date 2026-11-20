import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Badge, Card, Pagination, Tabs } from "../components/ui.tsx";
import type { Message } from "../features/inquiries.tsx";
import { get, qs } from "../lib/api.ts";
import { formatDateTime } from "../lib/format.ts";

const LIMIT = 50;
type View = "gelen" | "okunmamis" | "arsiv";
export const Route = createFileRoute("/_app/mesajlar/")({
  validateSearch: z.object({
    view: z.enum(["gelen", "okunmamis", "arsiv"]).optional(),
    offset: z.coerce.number().int().min(0).optional(),
  }),
  component: guarded(["inquiries.view"], MessagesPage),
});

function MessagesPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const view: View = search.view ?? "gelen";
  const params = {
    archived: view === "arsiv" ? "true" : "false",
    unread: view === "okunmamis" ? "true" : undefined,
    limit: LIMIT,
    offset: search.offset ?? 0,
  };
  const q = useQuery({
    queryKey: ["inquiries", "messages", params],
    queryFn: () => get<{ items: Message[]; total: number }>(`/inquiries/messages${qs(params)}`),
  });
  return (
    <RequirePermission perms={["inquiries.view"]}>
      <PageHeader title="İletişim mesajları" />
      <Tabs<View>
        value={view}
        onChange={(v) => void navigate({ search: { view: v } })}
        tabs={[
          { value: "gelen", label: "Gelen kutusu" },
          { value: "okunmamis", label: "Okunmamış" },
          { value: "arsiv", label: "Arşiv" },
        ]}
      />
      <QueryView
        query={q}
        isEmpty={(d) => d.items.length === 0}
        empty={<EmptyState title="Mesaj yok" />}
      >
        {(d) => (
          <Card>
            <DataTable
              rows={d.items}
              rowKey={(m) => m.id}
              columns={[
                {
                  key: "n",
                  header: "Gönderen",
                  render: (m) => (
                    <Link
                      to="/mesajlar/$id"
                      params={{ id: m.id }}
                      style={{ fontWeight: m.isRead ? 400 : 700 }}
                    >
                      {m.fullName}
                    </Link>
                  ),
                },
                {
                  key: "m",
                  header: "Mesaj",
                  render: (m) => (m.message.length > 90 ? `${m.message.slice(0, 90)}…` : m.message),
                },
                {
                  key: "r",
                  header: "Durum",
                  render: (m) => (m.isRead ? "Okundu" : <Badge tone="warning">Yeni</Badge>),
                },
                {
                  key: "c",
                  header: "Gönderim",
                  render: (m) => formatDateTime(m.createdAt),
                  hideOnMobile: true,
                },
              ]}
            />
            <Pagination
              offset={params.offset}
              limit={LIMIT}
              total={d.total}
              onChange={(offset) => void navigate({ search: { ...search, offset } })}
            />
          </Card>
        )}
      </QueryView>
    </RequirePermission>
  );
}
