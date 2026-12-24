import type { Role, UserCreateResponse, UserSummary } from "@villa/contracts";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { FilterChips, SearchBox, StatusTabs } from "../components/filters.tsx";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Badge, Button, Checkbox, Modal, TextField } from "../components/ui.tsx";
import { initials } from "../features/inquiries.tsx";
import { InviteShare } from "../features/users/invite.tsx";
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
        subtitle="Yönetim paneline erişen ekip üyeleri, rolleri ve güvenlik durumu."
        actions={
          can("users.create") ? (
            <Button variant="primary" onClick={() => setInviting(true)}>
              Kullanıcı davet et
            </Button>
          ) : null
        }
      />
      <div className="list-toolbar" role="search">
        <StatusTabs<"active" | "inactive" | "all">
          label="Durum"
          value={s.status ?? "active"}
          onChange={(v) => void navigate({ search: { ...s, status: v ?? "active" } })}
          options={[
            { value: "active", label: "Aktif", tone: "ok" },
            { value: "inactive", label: "Pasif", tone: "neutral" },
            { value: "all", label: "Tümü" },
          ]}
        />
        <div className="filters list-filters">
          <SearchBox
            label="Ara"
            placeholder="Ad veya e-posta"
            value={s.search ?? ""}
            onCommit={(search) => void navigate({ search: { ...s, search } })}
          />
        </div>
        <FilterChips
          chips={
            s.search
              ? [
                  {
                    key: "q",
                    label: `Arama: “${s.search}”`,
                    onRemove: () => void navigate({ search: { ...s, search: undefined } }),
                  },
                ]
              : []
          }
          onClearAll={() => void navigate({ search: { ...s, search: undefined } })}
        />
      </div>
      <QueryView
        query={q}
        isEmpty={(d) => d.length === 0}
        empty={<EmptyState title="Kullanıcı bulunamadı" />}
      >
        {(rows) => (
          <div className="stack">
            <dl className="mini-stats">
              <div>
                <dt>Listelenen</dt>
                <dd>{rows.length}</dd>
              </div>
              <div>
                <dt>Davet bekleyen</dt>
                <dd>{rows.filter((u) => u.invitationPending).length}</dd>
              </div>
              <div>
                <dt>2FA kurulmamış</dt>
                <dd>
                  {rows.filter((u) => u.isActive && !u.invitationPending && !u.totpEnabled).length}
                </dd>
              </div>
              <div>
                <dt>Super Admin</dt>
                <dd>{rows.filter((u) => u.isSuperAdmin).length}</dd>
              </div>
            </dl>
            <DataTable
              rows={rows}
              rowKey={(u) => u.id}
              onRowClick={(u) => void navigate({ to: "/kullanicilar/$id", params: { id: u.id } })}
              columns={[
                {
                  key: "name",
                  header: "Ad",
                  render: (u) => (
                    <span className="user-cell">
                      <span className={`avatar ${u.isActive ? "" : "is-off"}`} aria-hidden>
                        {initials(u.fullName)}
                      </span>
                      <span>
                        <span className="uc-name">
                          <strong>{u.fullName}</strong>
                          {u.isSuperAdmin ? <Badge tone="info">Super Admin</Badge> : null}
                        </span>
                        <span className="user-mail">{u.email}</span>
                      </span>
                    </span>
                  ),
                },
                {
                  key: "roles",
                  header: "Roller",
                  render: (u) =>
                    u.roles.length ? (
                      <span className="role-chips">
                        {u.roles.map((r) => (
                          <span key={r.id} className="cat-pill">
                            {r.name}
                          </span>
                        ))}
                      </span>
                    ) : (
                      "—"
                    ),
                  hideOnMobile: true,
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
          </div>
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
  const m = useAction(() => post<UserCreateResponse>("/users", f), {
    success: "Kullanıcı eklendi.",
    invalidate: [["users"]],
  });
  if (m.data) {
    const user = m.data;
    const open = () => void navigate({ to: "/kullanicilar/$id", params: { id: user.id } });
    return (
      <Modal
        open
        title="Davet hazır"
        onClose={open}
        footer={
          <Button variant="primary" onClick={open}>
            Bitti
          </Button>
        }
      >
        <InviteShare invite={user.invite} fullName={user.fullName} email={user.email} />
      </Modal>
    );
  }
  return (
    <Modal
      open
      title="Kullanıcı davet et"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" busy={m.isPending} onClick={() => m.mutate(undefined)}>
            Davet oluştur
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
        <fieldset className="picker">
          <legend className="muted">
            Roller (yalnız sahip olduğunuz izinleri içeren roller verilebilir)
          </legend>
          <div className="picker-options">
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
