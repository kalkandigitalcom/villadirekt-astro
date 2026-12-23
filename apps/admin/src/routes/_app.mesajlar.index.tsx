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
import { initials, MessageDetail, type Message } from "../features/inquiries.tsx";
import { get, qs } from "../lib/api.ts";
import { formatDateTime } from "../lib/format.ts";

const LIMIT = 50;
type View = "gelen" | "okunmamis" | "arsiv";
const VIEWS: { value: View; label: string }[] = [
  { value: "gelen", label: "Gelen kutusu" },
  { value: "okunmamis", label: "Okunmamış" },
  { value: "arsiv", label: "Arşiv" },
];
const filterOf = (v: View) => ({
  archived: v === "arsiv" ? "true" : "false",
  unread: v === "okunmamis" ? "true" : undefined,
});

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
  const [preview, setPreview] = useState<Message | null>(null);
  const params = { ...filterOf(view), limit: LIMIT, offset: search.offset ?? 0 };
  const q = useQuery({
    queryKey: ["inquiries", "messages", params],
    queryFn: () => get<{ items: Message[]; total: number }>(`/inquiries/messages${qs(params)}`),
  });
  const counts = useQueries({
    queries: VIEWS.map((v) => ({
      queryKey: ["inquiries", "messages", "count", v.value],
      queryFn: () =>
        get<{ total: number }>(`/inquiries/messages${qs({ ...filterOf(v.value), limit: 1 })}`),
      staleTime: 30_000,
    })),
  });
  return (
    <RequirePermission perms={["inquiries.view"]}>
      <PageHeader
        title="İletişim mesajları"
        subtitle="Sitedeki iletişim formundan gelen mesajlar."
      />
      <div className="list-toolbar">
        <StatusTabs<View>
          label="Klasör"
          value={view}
          onChange={(v) => void navigate({ search: { view: v ?? "gelen" } })}
          options={VIEWS.map((v, i) => ({
            value: v.value,
            label: v.label,
            count: counts[i]?.data?.total,
            ...(v.value === "okunmamis" ? { tone: "warn" } : {}),
          }))}
        />
      </div>
      <QueryView
        query={q}
        isEmpty={(d) => d.items.length === 0}
        empty={
          <EmptyState title="Mesaj yok">
            {view === "arsiv"
              ? "Arşivlenen mesajlar burada görünür."
              : "Sitedeki iletişim formu doldurulduğunda mesajlar burada listelenir."}
          </EmptyState>
        }
      >
        {(d) => (
          <>
            <DataTable
              rows={d.items}
              rowKey={(m) => m.id}
              caption="Mesajlar. Satıra tıklayınca sağda önizleme açılır."
              onRowClick={(m) => setPreview(m)}
              columns={[
                {
                  key: "n",
                  header: "Gönderen",
                  render: (m) => (
                    <span className={`msg-from ${m.isRead ? "" : "is-unread"}`}>
                      <span className="inq-avatar sm" aria-hidden>
                        {initials(m.fullName)}
                      </span>
                      <Link
                        to="/mesajlar/$id"
                        params={{ id: m.id }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {m.fullName}
                      </Link>
                    </span>
                  ),
                },
                {
                  key: "m",
                  header: "Mesaj",
                  render: (m) => (
                    <span className="msg-snippet">
                      {m.message.length > 90 ? `${m.message.slice(0, 90)}…` : m.message}
                    </span>
                  ),
                },
                {
                  key: "r",
                  header: "Durum",
                  render: (m) =>
                    m.isRead ? (
                      <span className="muted">Okundu</span>
                    ) : (
                      <Badge tone="warning">Yeni</Badge>
                    ),
                },
                {
                  key: "l",
                  header: "Dil",
                  render: (x) => (x.locale ? x.locale.toUpperCase() : "—"),
                  hideOnMobile: true,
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
          </>
        )}
      </QueryView>
      <Drawer
        open={!!preview}
        onClose={() => setPreview(null)}
        title="Mesaj"
        footer={
          preview ? (
            <>
              <Button variant="ghost" onClick={() => setPreview(null)}>
                Kapat
              </Button>
              <Link
                to="/mesajlar/$id"
                params={{ id: preview.id }}
                className="btn btn-primary btn-md"
              >
                Tam sayfada aç
              </Link>
            </>
          ) : null
        }
      >
        {preview ? <MessageDetail id={preview.id} /> : null}
      </Drawer>
    </RequirePermission>
  );
}
