import type { Role, UserSummary } from "@villa/contracts";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Badge, Button, Checkbox, Modal, SelectField, TextField } from "../components/ui.tsx";
import { get, post, qs } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDateTime } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";

const Search = z.object({
  search: z.string().optional(),
  status: z.enum(["active", "inactive", "all"]).optional(),
});
export const Route = createFileRoute("/_app/kullanicilar/")({
  validateSearch: Search,
  component: guarded(["users.view"], UsersPage),
});

export const useRoles = (enabled = true) =>
  useQuery({ queryKey: ["roles"], queryFn: () => get<Role[]>("/roles"), enabled });

function UsersPage() {
  const s = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const can = useCan();
  const [inviting, setInviting] = useState(false);
  const q = useQuery({
    queryKey: ["users", s],
    queryFn: () => get<UserSummary[]>(`/users${qs({ ...s, limit: 100 })}`),
    placeholderData: keepPreviousData,
  });
  return (
    <RequirePermission perms={["users.view"]}>
      <PageHeader
        title="Kullanıcılar"
        actions={
          can("users.create") ? (
            <Button variant="primary" onClick={() => setInviting(true)}>
              Kullanıcı davet et
            </Button>
          ) : null
        }
      />
      <div className="filters">
        <TextField
          label="Ara"
          placeholder="Ad veya e-posta"
          defaultValue={s.search ?? ""}
          onKeyDown={(e) =>
            e.key === "Enter" &&
            void navigate({
              search: { ...s, search: (e.target as HTMLInputElement).value || undefined },
            })
          }
        />
        <SelectField
          label="Durum"
          value={s.status ?? "active"}
          onChange={(e) => void navigate({ search: { ...s, status: e.target.value as "active" } })}
          options={[
            { value: "active", label: "Aktif" },
            { value: "inactive", label: "Pasif" },
            { value: "all", label: "Tümü" },
          ]}
        />
      </div>
      <QueryView
        query={q}
        isEmpty={(d) => d.length === 0}
        empty={<EmptyState title="Kullanıcı bulunamadı" />}
      >
        {(rows) => (
          <DataTable
            rows={rows}
            rowKey={(u) => u.id}
            onRowClick={(u) => void navigate({ to: "/kullanicilar/$id", params: { id: u.id } })}
            columns={[
              {
                key: "name",
                header: "Ad",
                render: (u) => (
                  <span>
                    <strong>{u.fullName}</strong>{" "}
                    {u.isSuperAdmin ? <Badge tone="info">Super Admin</Badge> : null}
                  </span>
                ),
              },
              { key: "email", header: "E-posta", render: (u) => u.email },
              {
                key: "roles",
                header: "Roller",
                render: (u) => u.roles.map((r) => r.name).join(", ") || "—",
              },
              {
                key: "state",
                header: "Durum",
                render: (u) =>
                  !u.isActive ? (
                    <Badge>Pasif</Badge>
                  ) : u.invitationPending ? (
                    <Badge tone="warning">Davet bekliyor</Badge>
                  ) : !u.totpEnabled ? (
                    <Badge tone="warning">2FA kurulmadı</Badge>
                  ) : (
                    <Badge tone="success">Aktif</Badge>
                  ),
              },
              {
                key: "last",
                header: "Son giriş",
                render: (u) => formatDateTime(u.lastLoginAt),
                hideOnMobile: true,
              },
            ]}
          />
        )}
      </QueryView>
      {inviting ? <InviteDialog onClose={() => setInviting(false)} /> : null}
    </RequirePermission>
  );
}

function InviteDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const roles = useRoles();
  const [f, setF] = useState({ email: "", fullName: "", roleIds: [] as string[] });
  const m = useAction(() => post<{ id: string }>("/users", f), {
    success: "Davet e-postası gönderildi.",
    invalidate: [["users"]],
    onSuccess: (u) => void navigate({ to: "/kullanicilar/$id", params: { id: u.id } }),
  });
  return (
    <Modal
      open
      title="Kullanıcı davet et"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" busy={m.isPending} onClick={() => m.mutate(undefined)}>
            Davet gönder
          </Button>
        </>
      }
    >
      <div className="stack">
        <TextField
          label="E-posta"
          type="email"
          value={f.email}
          error={m.fieldErrors["email"]}
          onChange={(e) => setF({ ...f, email: e.target.value })}
        />
        <TextField
          label="Ad soyad"
          value={f.fullName}
          error={m.fieldErrors["fullName"]}
          onChange={(e) => setF({ ...f, fullName: e.target.value })}
        />
        <fieldset style={{ border: 0, padding: 0 }}>
          <legend className="muted">
            Roller (yalnız sahip olduğunuz izinleri içeren roller verilebilir)
          </legend>
          <div className="stack">
            {(roles.data ?? []).map((r) => (
              <Checkbox
                key={r.id}
                label={r.name}
                checked={f.roleIds.includes(r.id)}
                onChange={(on) =>
                  setF({
                    ...f,
                    roleIds: on ? [...f.roleIds, r.id] : f.roleIds.filter((x) => x !== r.id),
                  })
                }
              />
            ))}
          </div>
        </fieldset>
      </div>
    </Modal>
  );
}
