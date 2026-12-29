import type { UserCreateResponse, UserSummary } from "@villa/contracts";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { SearchBox } from "../components/filters.tsx";
import { Icon } from "../components/icon.tsx";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { Button, Modal, TextField } from "../components/ui.tsx";
import { InviteBox, InviteShare } from "../features/users/invite.tsx";
import { RolePicker, useRoles } from "../features/users/role-picker.tsx";
import { lastLogin, STATE, stateOf, UserAvatar, type UserState } from "../features/users/state.tsx";
import { get, post } from "../lib/api.ts";
import { useCan, useMe } from "../lib/auth.ts";
import { formatDateTime } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";
import { searchKey } from "../lib/search.ts";
import "../catalog.css";
import "../users.css";

/** API tek seferde en çok bu kadar kullanıcı verir; ekipler bunun çok altındadır. */
const LIMIT = 100;
export const Route = createFileRoute("/_app/kullanicilar/")({
  validateSearch: z.object({
    durum: z.enum(["ok", "weak", "invited", "off"]).optional().catch(undefined),
  }),
  component: guarded(["users.view"], UsersPage),
});

const FILTERS: [UserState, string][] = [
  ["ok", "Aktif"],
  ["weak", "Giriş koruması eksik"],
  ["invited", "Davet bekliyor"],
  ["off", "Kapalı"],
];

function UsersPage() {
  const { durum } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const can = useCan();
  const me = useMe();
  const [inviting, setInviting] = useState(false);
  const [link, setLink] = useState<UserSummary | null>(null);
  const [term, setTerm] = useState("");
  const q = useQuery({
    queryKey: ["users", "all"],
    queryFn: () => get<UserSummary[]>(`/users?status=all&limit=${LIMIT}`),
  });
  const f = searchKey(term);
  return (
    <RequirePermission perms={["users.view"]}>
      <PageHeader
        title="Kullanıcılar"
        subtitle="Bu panele girebilen kişiler."
        actions={
          can("users.create") ? (
            <Button variant="primary" onClick={() => setInviting(true)}>
              <Icon name="plus" size={16} /> Kullanıcı davet et
            </Button>
          ) : null
        }
      />
      <QueryView query={q}>
        {(rows) => {
          const shown = rows
            .filter(
              (u) =>
                (!durum || stateOf(u) === durum) &&
                (!f ||
                  [u.fullName, u.email, ...u.roles.map((r) => r.name)].some((x) =>
                    searchKey(x).includes(f),
                  )),
            )
            // Kapalı hesaplar en sonda.
            .sort((a, b) => Number(b.isActive) - Number(a.isActive));
          return (
            <div className="us">
              <div className="ct-tools">
                <SearchBox
                  live
                  label="Ara"
                  placeholder="Ad, e-posta veya rol ara"
                  value={term}
                  onCommit={(v) => setTerm(v ?? "")}
                />
                {FILTERS.map(([value, label]) => {
                  const n = rows.filter((u) => stateOf(u) === value).length;
                  return n || durum === value ? (
                    <button
                      key={value}
                      type="button"
                      className="ct-chip"
                      aria-pressed={durum === value}
                      onClick={() =>
                        void navigate({ search: durum === value ? {} : { durum: value } })
                      }
                    >
                      {label} <b>{n}</b>
                    </button>
                  ) : null;
                })}
              </div>
              {shown.length ? null : (
                <EmptyState title="Kullanıcı bulunamadı">
                  Aramayı veya seçimi değiştirin.
                </EmptyState>
              )}
              <ul className="us-grid">
                {shown.map((u) => (
                  <UserCard
                    key={u.id}
                    u={u}
                    self={me.data?.user.id === u.id}
                    onInvite={can("users.create") ? () => setLink(u) : undefined}
                  />
                ))}
              </ul>
              {rows.length >= LIMIT ? (
                <p className="us-none">İlk {LIMIT} kullanıcı gösteriliyor.</p>
              ) : null}
            </div>
          );
        }}
      </QueryView>
      {inviting ? <InviteDialog onClose={() => setInviting(false)} /> : null}
      {link ? (
        <Modal
          open
          title="Davet bağlantısı"
          onClose={() => setLink(null)}
          footer={<Button onClick={() => setLink(null)}>Kapat</Button>}
        >
          <InviteBox user={link} />
        </Modal>
      ) : null}
    </RequirePermission>
  );
}

function UserCard({
  u,
  self,
  onInvite,
}: {
  u: UserSummary;
  self: boolean;
  onInvite: (() => void) | undefined;
}) {
  const state = stateOf(u);
  return (
    <li className={`us-card is-${state}`}>
      <div className="us-head">
        <UserAvatar u={u} />
        <div>
          <h3>
            <Link to="/kullanicilar/$id" params={{ id: u.id }}>
              {u.fullName}
            </Link>
            {self ? <span className="us-self">Siz</span> : null}
          </h3>
          <p>{u.email}</p>
        </div>
      </div>
      <ul className="us-tags" aria-label="Rolleri">
        {u.isSuperAdmin ? <li className="is-all">Super Admin</li> : null}
        {u.roles
          .filter((r) => !(u.isSuperAdmin && r.name === "Super Admin"))
          .map((r) => (
            <li key={r.id}>{r.name}</li>
          ))}
        {!u.isSuperAdmin && u.roles.length === 0 ? <li className="is-none">Rolü yok</li> : null}
      </ul>
      <div className="us-foot">
        <span className={`us-state is-${state}`}>{STATE[state]}</span>
        <span className="us-last" title={formatDateTime(u.lastLoginAt)}>
          {state === "invited" ? "Şifresini belirlemedi" : lastLogin(u)}
        </span>
      </div>
      {state === "invited" && onInvite ? (
        <button type="button" className="us-invite" onClick={onInvite}>
          <Icon name="link" size={17} /> Davet bağlantısı gönder
        </button>
      ) : null}
    </li>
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
      wide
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
        <div className="us-fields">
          <TextField
            label="Ad soyad"
            value={f.fullName}
            error={m.fieldErrors["fullName"]}
            onChange={(e) => setF({ ...f, fullName: e.target.value })}
          />
          <TextField
            label="E-posta"
            type="email"
            hint="Panele bu adresle girer."
            value={f.email}
            error={m.fieldErrors["email"]}
            onChange={(e) => setF({ ...f, email: e.target.value })}
          />
        </div>
        <RolePicker
          roles={roles.data ?? []}
          value={f.roleIds}
          onChange={(roleIds) => setF({ ...f, roleIds })}
        />
      </div>
    </Modal>
  );
}
