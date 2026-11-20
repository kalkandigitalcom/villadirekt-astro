import { useInfiniteQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, ErrorState, LoadingState } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Button, Modal, TextField } from "../components/ui.tsx";
import { get, qs } from "../lib/api.ts";
import { formatDateTime } from "../lib/format.ts";

const Search = z.object({
  action: z.string().optional(),
  entityType: z.string().optional(),
  entityId: z.string().optional(),
});
export const Route = createFileRoute("/_app/denetim")({
  validateSearch: Search,
  component: guarded(["audit.view"], AuditPage),
});

interface AuditEvent {
  id: string;
  createdAt: string;
  actorEmail: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  entityTitle: string | null;
  changedFields: string[] | null;
  before: unknown;
  after: unknown;
  ip: string | null;
}

/** Ekleme-yalnız denetim kaydı. Sayfalama zaman imleciyle (`before`). */
function AuditPage() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const [detail, setDetail] = useState<AuditEvent | null>(null);
  const q = useInfiniteQuery({
    queryKey: ["audit", s],
    queryFn: ({ pageParam }) =>
      get<AuditEvent[]>(`/audit-events${qs({ ...s, before: pageParam, limit: 50 })}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.length === 50 ? last.at(-1)?.createdAt : undefined),
  });
  const rows = q.data?.pages.flat() ?? [];
  return (
    <RequirePermission perms={["audit.view"]}>
      <PageHeader
        title="Denetim kaydı"
        subtitle="Kim, ne zaman, neyi değiştirdi. Kayıtlar değiştirilemez."
      />
      <div className="filters">
        <TextField
          label="İşlem"
          placeholder="reservation."
          defaultValue={s.action ?? ""}
          onKeyDown={(e) =>
            e.key === "Enter" &&
            void navigate({
              search: { ...s, action: (e.target as HTMLInputElement).value || undefined },
            })
          }
        />
        <TextField
          label="Kayıt türü"
          placeholder="reservations"
          defaultValue={s.entityType ?? ""}
          onKeyDown={(e) =>
            e.key === "Enter" &&
            void navigate({
              search: { ...s, entityType: (e.target as HTMLInputElement).value || undefined },
            })
          }
        />
        <TextField
          label="Kayıt kimliği"
          defaultValue={s.entityId ?? ""}
          onKeyDown={(e) =>
            e.key === "Enter" &&
            void navigate({
              search: { ...s, entityId: (e.target as HTMLInputElement).value || undefined },
            })
          }
        />
      </div>
      {q.isPending ? (
        <LoadingState />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title="Kayıt yok" />
      ) : (
        <>
          <DataTable
            rows={rows}
            rowKey={(e) => e.id}
            onRowClick={setDetail}
            columns={[
              { key: "at", header: "Zaman", render: (e) => formatDateTime(e.createdAt) },
              { key: "who", header: "Kim", render: (e) => e.actorEmail ?? "sistem" },
              {
                key: "what",
                header: "İşlem",
                render: (e) => <span className="code">{e.action}</span>,
              },
              {
                key: "on",
                header: "Kayıt",
                render: (e) =>
                  e.entityTitle ??
                  (e.entityType ? `${e.entityType} ${e.entityId?.slice(0, 8) ?? ""}` : "—"),
              },
              { key: "ip", header: "IP", render: (e) => e.ip ?? "—", hideOnMobile: true },
            ]}
          />
          {q.hasNextPage ? (
            <div className="pagination">
              <Button busy={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
                Daha fazla
              </Button>
            </div>
          ) : null}
        </>
      )}
      {detail ? (
        <Modal
          open
          wide
          title={detail.action}
          onClose={() => setDetail(null)}
          footer={<Button onClick={() => setDetail(null)}>Kapat</Button>}
        >
          <div className="grid grid-2">
            <div>
              <h2>Önce</h2>
              <pre className="code" style={{ whiteSpace: "pre-wrap" }}>
                {JSON.stringify(detail.before, null, 2) ?? "—"}
              </pre>
            </div>
            <div>
              <h2>Sonra</h2>
              <pre className="code" style={{ whiteSpace: "pre-wrap" }}>
                {JSON.stringify(detail.after, null, 2) ?? "—"}
              </pre>
            </div>
          </div>
        </Modal>
      ) : null}
    </RequirePermission>
  );
}
