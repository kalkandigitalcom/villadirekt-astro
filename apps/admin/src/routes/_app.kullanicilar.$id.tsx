import type { Role, UserDetail } from "@villa/contracts";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { DateTimeField } from "../components/date-picker.tsx";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  KeyValue,
  Modal,
  SelectField,
  TextAreaField,
  TextField,
} from "../components/ui.tsx";
import { initials } from "../features/inquiries.tsx";
import { del, get, patch, post, put } from "../lib/api.ts";
import { useCan, useMe } from "../lib/auth.ts";
import { formatDateTime } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";
import { Icon } from "../components/icon.tsx";

export const Route = createFileRoute("/_app/kullanicilar/$id")({
  component: guarded(["users.view"], UserPage),
});

interface PermissionDef {
  key: string;
  module: string;
  description: string;
  critical: boolean;
}

/**
 * Kullanıcı yönetimi. Yetki yükseltme, kendi yetkisini değiştirme ve Super Admin koruması API + veritabanında
 * zorlanır; arayüz yalnız butonları gizler. Reddedilen işlemin gerekçesi sunucudan gelir.
 */
function UserPage() {
  const { id } = Route.useParams();
  const can = useCan();
  const me = useMe();
  const q = useQuery({ queryKey: ["user", id], queryFn: () => get<UserDetail>(`/users/${id}`) });
  const roles = useQuery({
    queryKey: ["roles"],
    queryFn: () => get<Role[]>("/roles"),
    enabled: can("users.assign_roles"),
  });
  const [dialog, setDialog] = useState<"roles" | "edit" | "override" | null>(null);
  const inv = [["user", id], ["users"]];
  const deactivate = useUserAction(
    id,
    "/deactivate",
    "Kullanıcı pasife alındı; oturumları kapatıldı.",
  );
  const activate = useUserAction(id, "/activate", "Kullanıcı aktifleştirildi.");
  const resend = useUserAction(id, "/invite", "Davet yeniden gönderildi.");
  const reset = useUserAction(id, "/password-reset", "Şifre sıfırlama bağlantısı gönderildi.");
  const mfa = useUserAction(id, "/mfa-reset", "2FA sıfırlandı; oturumlar kapatıldı.");
  const revoke = useUserAction(id, "/sessions/revoke", "Tüm oturumlar kapatıldı.");
  const removeOverride = useAction((p: string) => del(`/users/${id}/overrides/${p}`), {
    success: "Özel izin kaldırıldı.",
    invalidate: inv,
  });
  const self = me.data?.user.id === id;
  return (
    <RequirePermission perms={["users.view"]}>
      <QueryView query={q}>
        {(u) => (
          <div className="stack">
            <PageHeader
              title={
                <span className="user-title">
                  <span className={`avatar avatar-lg ${u.isActive ? "" : "is-off"}`} aria-hidden>
                    {initials(u.fullName)}
                  </span>
                  <span className="row">
                    {u.fullName} {u.isSuperAdmin ? <Badge tone="info">Super Admin</Badge> : null}{" "}
                    {!u.isActive ? <Badge>Pasif</Badge> : null}
                  </span>
                </span>
              }
              subtitle={u.email}
              back={{ to: "/kullanicilar", label: "Kullanıcılar" }}
              actions={
                self ? (
                  <span className="muted">Kendi hesabınızı profil sayfasından yönetin.</span>
                ) : (
                  <>
                    {can("users.update") ? (
                      <Button onClick={() => setDialog("edit")}>Düzenle</Button>
                    ) : null}
                    {can("users.deactivate") ? (
                      u.isActive ? (
                        <Button
                          variant="danger"
                          busy={deactivate.isPending}
                          onClick={() =>
                            confirm("Pasife alınsın mı?") && deactivate.mutate(undefined)
                          }
                        >
                          Pasife al
                        </Button>
                      ) : (
                        <Button
                          busy={activate.isPending}
                          onClick={() => activate.mutate(undefined)}
                        >
                          Aktifleştir
                        </Button>
                      )
                    ) : null}
                  </>
                )
              }
            />
            <div className="grid grid-2">
              <Card title="Hesap ve güvenlik">
                <ul className="sec-list" aria-label="Güvenlik durumu">
                  <SecItem
                    ok={!u.invitationPending && u.isActive}
                    label={
                      u.invitationPending
                        ? "Davet kabul edilmedi"
                        : u.isActive
                          ? "Hesap aktif"
                          : "Hesap pasif"
                    }
                  />
                  <SecItem
                    ok={u.totpEnabled}
                    label={u.totpEnabled ? "2FA kurulu" : "2FA kurulmadı"}
                  />
                  <SecItem
                    ok={u.overrides.every((o) => o.effect !== "grant")}
                    neutral
                    label={`${u.overrides.length} özel izin`}
                  />
                </ul>
                <KeyValue
                  items={[
                    [
                      "Durum",
                      u.invitationPending ? "Davet bekliyor" : u.isActive ? "Aktif" : "Pasif",
                    ],
                    ["2FA", u.totpEnabled ? "Kurulu" : "Kurulmadı"],
                    ["Son giriş", formatDateTime(u.lastLoginAt)],
                    ["Oluşturma", formatDateTime(u.createdAt)],
                  ]}
                />
                {!self && can("users.reset_credentials", "users.create") ? (
                  <div className="row sec-actions">
                    {u.invitationPending && can("users.create") ? (
                      <Button
                        size="sm"
                        busy={resend.isPending}
                        onClick={() => resend.mutate(undefined)}
                      >
                        Daveti yeniden gönder
                      </Button>
                    ) : null}
                    {can("users.reset_credentials") ? (
                      <>
                        <Button
                          size="sm"
                          busy={reset.isPending}
                          onClick={() => reset.mutate(undefined)}
                        >
                          Şifre sıfırlama gönder
                        </Button>
                        <Button
                          size="sm"
                          busy={mfa.isPending}
                          onClick={() => confirm("2FA sıfırlansın mı?") && mfa.mutate(undefined)}
                        >
                          2FA sıfırla
                        </Button>
                        <Button
                          size="sm"
                          busy={revoke.isPending}
                          onClick={() => revoke.mutate(undefined)}
                        >
                          Oturumları kapat
                        </Button>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </Card>
              <Card
                title="Roller"
                actions={
                  !self && can("users.assign_roles") ? (
                    <Button size="sm" onClick={() => setDialog("roles")}>
                      Rolleri değiştir
                    </Button>
                  ) : null
                }
              >
                {u.roles.length ? (
                  <div className="row">
                    {u.roles.map((r) => (
                      <Badge key={r.id} tone="info">
                        {r.name}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <p className="muted">Rol yok.</p>
                )}
              </Card>
            </div>
            <Card
              title="Özel izinler (ek izin / kısıtlama)"
              actions={
                !self && can("users.manage_permissions") ? (
                  <Button size="sm" onClick={() => setDialog("override")}>
                    Ekle
                  </Button>
                ) : null
              }
            >
              {u.overrides.length === 0 ? (
                <p className="muted">Yok.</p>
              ) : (
                <DataTable
                  rows={u.overrides}
                  rowKey={(o) => o.permission}
                  columns={[
                    {
                      key: "p",
                      header: "İzin",
                      render: (o) => <span className="code">{o.permission}</span>,
                    },
                    {
                      key: "e",
                      header: "Tür",
                      render: (o) =>
                        o.effect === "grant" ? (
                          <Badge tone="success">Ek izin</Badge>
                        ) : (
                          <Badge tone="danger">Kısıtlama</Badge>
                        ),
                    },
                    { key: "r", header: "Gerekçe", render: (o) => o.reason },
                    { key: "x", header: "Bitiş", render: (o) => formatDateTime(o.expiresAt) },
                    {
                      key: "a",
                      header: "",
                      render: (o) =>
                        !self && can("users.manage_permissions") ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => removeOverride.mutate(o.permission)}
                          >
                            Kaldır
                          </Button>
                        ) : null,
                    },
                  ]}
                />
              )}
            </Card>
            <Card title={`Etkin izinler (${u.effectivePermissions.length})`}>
              <PermGroups perms={u.effectivePermissions} />
            </Card>
            {dialog === "roles" ? (
              <RolesDialog user={u} roles={roles.data ?? []} onClose={() => setDialog(null)} />
            ) : null}
            {dialog === "edit" ? <EditDialog user={u} onClose={() => setDialog(null)} /> : null}
            {dialog === "override" ? (
              <OverrideDialog userId={u.id} onClose={() => setDialog(null)} />
            ) : null}
          </div>
        )}
      </QueryView>
    </RequirePermission>
  );
}

/** Etkin izinler modül (ilk bölüm) bazında gruplanır; yalnız gösterim. */
export function PermGroups({ perms }: { perms: string[] }) {
  const groups = new Map<string, string[]>();
  for (const p of perms) {
    const m = p.split(".")[0] ?? p;
    groups.set(m, [...(groups.get(m) ?? []), p]);
  }
  if (perms.length === 0) return <p className="muted">İzin yok.</p>;
  return (
    <div className="perm-groups">
      {[...groups.entries()].map(([m, list]) => (
        <section key={m} className="perm-group">
          <h3>
            {m} <span className="muted">{list.length}</span>
          </h3>
          <div className="perm-chips">
            {list.map((p) => (
              <span key={p} className="code">
                {p}
              </span>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function SecItem({ ok, label, neutral }: { ok: boolean; label: string; neutral?: boolean }) {
  return (
    <li className={`sec-item ${ok ? "is-ok" : neutral ? "is-neutral" : "is-warn"}`}>
      <span className="sec-dot" aria-hidden>
        <Icon name={ok ? "check" : neutral ? "dot" : "alert"} size={13} />
      </span>
      {label}
    </li>
  );
}

function useUserAction(id: string, path: string, success: string) {
  return useAction(() => post(`/users/${id}${path}`), {
    success,
    invalidate: [["user", id], ["users"]],
  });
}

function RolesDialog({
  user,
  roles,
  onClose,
}: {
  user: UserDetail;
  roles: Role[];
  onClose: () => void;
}) {
  const [ids, setIds] = useState(user.roles.map((r) => r.id));
  const m = useAction(() => put(`/users/${user.id}/roles`, { roleIds: ids }), {
    success: "Roller güncellendi.",
    invalidate: [["user", user.id], ["users"]],
    onSuccess: onClose,
  });
  return (
    <Modal
      open
      title="Roller"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" busy={m.isPending} onClick={() => m.mutate(undefined)}>
            Kaydet
          </Button>
        </>
      }
    >
      <div className="picker-options role-picker">
        {roles.map((r) => (
          <Checkbox
            key={r.id}
            label={`${r.name}${r.description ? ` — ${r.description}` : ""}`}
            checked={ids.includes(r.id)}
            onChange={(on) => setIds(on ? [...ids, r.id] : ids.filter((x) => x !== r.id))}
          />
        ))}
      </div>
    </Modal>
  );
}

function EditDialog({ user, onClose }: { user: UserDetail; onClose: () => void }) {
  const [f, setF] = useState({ fullName: user.fullName, email: user.email });
  const m = useAction(() => patch(`/users/${user.id}`, f), {
    success: "Kaydedildi.",
    invalidate: [["user", user.id], ["users"]],
    onSuccess: onClose,
  });
  return (
    <Modal
      open
      title="Kullanıcıyı düzenle"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" busy={m.isPending} onClick={() => m.mutate(undefined)}>
            Kaydet
          </Button>
        </>
      }
    >
      <div className="stack">
        <TextField
          label="Ad soyad"
          value={f.fullName}
          error={m.fieldErrors["fullName"]}
          onChange={(e) => setF({ ...f, fullName: e.target.value })}
        />
        <TextField
          label="E-posta"
          type="email"
          value={f.email}
          error={m.fieldErrors["email"]}
          onChange={(e) => setF({ ...f, email: e.target.value })}
        />
      </div>
    </Modal>
  );
}

function OverrideDialog({ userId, onClose }: { userId: string; onClose: () => void }) {
  const perms = useQuery({
    queryKey: ["permissions"],
    queryFn: () => get<PermissionDef[]>("/permissions"),
  });
  const [f, setF] = useState({ permission: "", effect: "grant", reason: "", expiresAt: "" });
  const [expiresIncomplete, setExpiresIncomplete] = useState(false);
  const m = useAction(
    () =>
      put(`/users/${userId}/overrides/${f.permission}`, {
        effect: f.effect,
        reason: f.reason,
        expiresAt: f.expiresAt ? new Date(f.expiresAt).toISOString() : null,
      }),
    { success: "Özel izin kaydedildi.", invalidate: [["user", userId]], onSuccess: onClose },
  );
  return (
    <Modal
      open
      title="Özel izin"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button
            variant="primary"
            busy={m.isPending}
            // Bitiş isteğe bağlı; ama tarih girilip saat girilmediyse gönderilmez.
            disabled={!f.permission || expiresIncomplete}
            onClick={() => m.mutate(undefined)}
          >
            Kaydet
          </Button>
        </>
      }
    >
      <div className="stack">
        <SelectField
          label="İzin"
          value={f.permission}
          onChange={(e) => setF({ ...f, permission: e.target.value })}
          options={[
            { value: "", label: "Seçin" },
            ...(perms.data ?? []).map((p) => ({
              value: p.key,
              label: `${p.key} — ${p.description}${p.critical ? " (kritik)" : ""}`,
            })),
          ]}
        />
        <SelectField
          label="Tür"
          value={f.effect}
          onChange={(e) => setF({ ...f, effect: e.target.value })}
          options={[
            { value: "grant", label: "Ek izin ver" },
            { value: "deny", label: "Kısıtla (rolden gelse bile)" },
          ]}
        />
        <TextAreaField
          label="Gerekçe"
          rows={2}
          value={f.reason}
          error={m.fieldErrors["reason"]}
          onChange={(e) => setF({ ...f, reason: e.target.value })}
        />
        <DateTimeField
          label="Bitiş (isteğe bağlı)"
          value={f.expiresAt}
          onChange={(v) => setF({ ...f, expiresAt: v })}
          onIncomplete={setExpiresIncomplete}
        />
      </div>
    </Modal>
  );
}
