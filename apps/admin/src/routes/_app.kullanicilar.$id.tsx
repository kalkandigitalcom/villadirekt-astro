import type { Role, UserDetail } from "@villa/contracts";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { DateTimeField } from "../components/date-picker.tsx";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { QueryView } from "../components/states.tsx";
import { Button, Modal, SelectField, TextAreaField, TextField } from "../components/ui.tsx";
import { InviteBox } from "../features/users/invite.tsx";
import { moduleName, PermGroups, permissionName } from "../features/users/permissions.tsx";
import { RolePicker, useRoles } from "../features/users/role-picker.tsx";
import { lastLogin, STATE, stateOf, UserAvatar } from "../features/users/state.tsx";
import { del, get, patch, post, put } from "../lib/api.ts";
import { useCan, useMe } from "../lib/auth.ts";
import { formatDateTime } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";
import { Icon } from "../components/icon.tsx";
import "../users.css";

export const Route = createFileRoute("/_app/kullanicilar/$id")({
  component: guarded(["users.view"], UserPage),
});

/** Onay isteyen işlemler: ne olacağı söylenir, geri dönüşü olan da olmayan da. */
const ASK = {
  deactivate: {
    title: "Hesap kapatılsın mı?",
    text: "Bu kişi panele giremez ve açık oturumları hemen kapanır. İstediğinizde yeniden açabilirsiniz.",
    label: "Hesabı kapat",
  },
  mfa: {
    title: "Giriş koruması sıfırlansın mı?",
    text: "Telefonundaki kod uygulaması artık çalışmaz ve oturumları kapanır. Bir sonraki girişinde korumayı yeniden kurar. Telefonunu değiştiren veya kaybeden kişi için kullanın.",
    label: "Sıfırla",
  },
  revoke: {
    title: "Bütün oturumlar kapatılsın mı?",
    text: "Bu kişi açık olduğu her cihazda panelden çıkar, yeniden giriş yapması gerekir.",
    label: "Oturumları kapat",
  },
} as const;

/**
 * Kullanıcı yönetimi. Yetki yükseltme, kendi yetkisini değiştirme ve Super Admin koruması API + veritabanında
 * zorlanır; arayüz yalnız butonları gizler. Reddedilen işlemin gerekçesi sunucudan gelir.
 */
function UserPage() {
  const { id } = Route.useParams();
  const can = useCan();
  const me = useMe();
  const q = useQuery({ queryKey: ["user", id], queryFn: () => get<UserDetail>(`/users/${id}`) });
  const roles = useRoles(can("users.assign_roles"));
  const [dialog, setDialog] = useState<"roles" | "edit" | "override" | null>(null);
  const [ask, setAsk] = useState<keyof typeof ASK | null>(null);
  const done = () => setAsk(null);
  const deactivate = useUserAction(id, "/deactivate", "Hesap kapatıldı.", done);
  const activate = useUserAction(id, "/activate", "Hesap yeniden açıldı.");
  const reset = useUserAction(id, "/password-reset", "Şifre sıfırlama e-postası gönderiliyor.");
  const mfa = useUserAction(id, "/mfa-reset", "Giriş koruması sıfırlandı.", done);
  const revoke = useUserAction(id, "/sessions/revoke", "Bütün oturumlar kapatıldı.", done);
  const removeOverride = useAction((p: string) => del(`/users/${id}/overrides/${p}`), {
    success: "Kişiye özel izin kaldırıldı.",
    invalidate: [["user", id], ["users"]],
  });
  const self = me.data?.user.id === id;
  const asked = { deactivate, mfa, revoke };
  return (
    <RequirePermission perms={["users.view"]}>
      <QueryView query={q}>
        {(u) => {
          const state = stateOf(u);
          const secure = !self && !u.invitationPending && can("users.reset_credentials");
          return (
            <div className="us us-page">
              <PageHeader title="Kullanıcı" back={{ to: "/kullanicilar", label: "Kullanıcılar" }} />
              <section className={`us-hero is-${state}`}>
                <UserAvatar u={u} large />
                <div className="us-who">
                  <h2>{u.fullName}</h2>
                  <p>{u.email}</p>
                  <p>
                    {state === "weak" ? "Aktif" : STATE[state]}. {lastLogin(u)}.
                  </p>
                </div>
                {self ? (
                  <Link to="/profil" className="us-btn">
                    Kendi profilinizi açın
                  </Link>
                ) : (
                  <div className="us-hero-actions">
                    {can("users.update") ? (
                      <button type="button" className="us-btn" onClick={() => setDialog("edit")}>
                        <Icon name="edit" size={17} /> Düzenle
                      </button>
                    ) : null}
                    {can("users.deactivate") ? (
                      u.isActive ? (
                        <button
                          type="button"
                          className="us-btn is-quiet"
                          onClick={() => setAsk("deactivate")}
                        >
                          Hesabı kapat
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="us-btn"
                          disabled={activate.isPending}
                          onClick={() => activate.mutate(undefined)}
                        >
                          Hesabı yeniden aç
                        </button>
                      )
                    ) : null}
                  </div>
                )}
              </section>
              {u.invitationPending && u.isActive && can("users.create") ? (
                <section className="us-box">
                  <h2>Davet bekliyor</h2>
                  <InviteBox user={u} />
                </section>
              ) : null}
              <div className="us-cols">
                <section className="us-box">
                  <header>
                    <h2>Rolleri</h2>
                    {!self && can("users.assign_roles") ? (
                      <Button size="sm" onClick={() => setDialog("roles")}>
                        Rolleri değiştir
                      </Button>
                    ) : null}
                  </header>
                  {u.roles.length ? (
                    <ul className="us-list">
                      {u.roles.map((r) => (
                        <li key={r.id}>
                          <div>
                            <b>{r.name}</b>
                            <p>{roles.data?.find((x) => x.id === r.id)?.description}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="us-none">Rolü yok, panelde hiçbir bölümü göremez.</p>
                  )}
                </section>
                <section className="us-box">
                  <h2>Giriş güvenliği</h2>
                  <ul className="us-list" aria-label="Güvenlik durumu">
                    <li>
                      <div>
                        <b className={u.totpEnabled ? "is-ok" : "is-warn"}>
                          {u.totpEnabled ? "Telefon koduyla korunuyor" : "Telefon kodu kurulmadı"}
                        </b>
                        <p>
                          {u.totpEnabled
                            ? "Girerken şifreden sonra telefonundaki kod da sorulur."
                            : "Bir sonraki girişinde kurması istenir."}
                        </p>
                      </div>
                      {secure && u.totpEnabled ? (
                        <Button size="sm" onClick={() => setAsk("mfa")}>
                          Kodu sıfırla
                        </Button>
                      ) : null}
                    </li>
                    {secure ? (
                      <>
                        <li>
                          <div>
                            <b>Şifre</b>
                            <p>Unuttuysa yeni şifre bağlantısı e-postayla gider.</p>
                          </div>
                          <Button
                            size="sm"
                            busy={reset.isPending}
                            onClick={() => reset.mutate(undefined)}
                          >
                            Şifre sıfırlama gönder
                          </Button>
                        </li>
                        <li>
                          <div>
                            <b>Açık oturumlar</b>
                            <p>Kayıp veya paylaşılan cihazdan çıkarır.</p>
                          </div>
                          <Button size="sm" onClick={() => setAsk("revoke")}>
                            Hepsini kapat
                          </Button>
                        </li>
                      </>
                    ) : null}
                  </ul>
                  <p className="us-none">Hesap {formatDateTime(u.createdAt)} tarihinde açıldı.</p>
                </section>
              </div>
              <section className="us-box">
                <header>
                  <h2>Kişiye özel izinler</h2>
                  {!self && can("users.manage_permissions") ? (
                    <Button size="sm" onClick={() => setDialog("override")}>
                      Ekle
                    </Button>
                  ) : null}
                </header>
                {u.overrides.length === 0 ? (
                  <p className="us-none">
                    Yok, yalnız rolündeki izinler geçerli. Rolü değiştirmeden tek bir izin eklemek
                    veya kapatmak için kullanılır.
                  </p>
                ) : (
                  <ul className="us-list">
                    {u.overrides.map((o) => (
                      <li key={o.permission}>
                        <div>
                          <b className={o.effect === "grant" ? "is-ok" : "is-warn"}>
                            {o.effect === "grant" ? "İzin verildi" : "Kapatıldı"}:{" "}
                            {permissionName(o.permission)}
                          </b>
                          <p>
                            {o.reason}
                            {o.expiresAt ? ` (${formatDateTime(o.expiresAt)} tarihine kadar)` : ""}
                          </p>
                        </div>
                        {!self && can("users.manage_permissions") ? (
                          <Button
                            size="sm"
                            busy={removeOverride.isPending}
                            onClick={() => removeOverride.mutate(o.permission)}
                          >
                            Kaldır
                          </Button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="us-box" aria-label="Neler yapabilir">
                <h2>Neler yapabilir</h2>
                {u.isSuperAdmin ? (
                  <p className="us-none">Super Admin, panelde her şeyi yapabilir.</p>
                ) : (
                  <PermGroups perms={u.effectivePermissions} />
                )}
              </section>
              {dialog === "roles" ? (
                <RolesDialog user={u} roles={roles.data ?? []} onClose={() => setDialog(null)} />
              ) : null}
              {dialog === "edit" ? <EditDialog user={u} onClose={() => setDialog(null)} /> : null}
              {dialog === "override" ? (
                <OverrideDialog userId={u.id} onClose={() => setDialog(null)} />
              ) : null}
              {ask ? (
                <Modal
                  open
                  title={ASK[ask].title}
                  onClose={done}
                  footer={
                    <>
                      <Button onClick={done}>Vazgeç</Button>
                      <Button
                        variant="danger"
                        busy={asked[ask].isPending}
                        onClick={() => asked[ask].mutate(undefined)}
                      >
                        {ASK[ask].label}
                      </Button>
                    </>
                  }
                >
                  <p>
                    <b>{u.fullName}</b>: {ASK[ask].text}
                  </p>
                </Modal>
              ) : null}
            </div>
          );
        }}
      </QueryView>
    </RequirePermission>
  );
}

function useUserAction(id: string, path: string, success: string, onSuccess?: () => void) {
  return useAction(() => post(`/users/${id}${path}`), {
    success,
    invalidate: [["user", id], ["users"]],
    ...(onSuccess ? { onSuccess } : {}),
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
      wide
      title={`${user.fullName} için roller`}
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
      <RolePicker roles={roles} value={ids} onChange={setIds} />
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

interface PermissionDef {
  key: string;
  module: string;
  description: string;
  critical: boolean;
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
              label: `${moduleName(p.module)}: ${p.description}`,
            })),
          ]}
        />
        <SelectField
          label="Tür"
          value={f.effect}
          onChange={(e) => setF({ ...f, effect: e.target.value })}
          options={[
            { value: "grant", label: "Bu izni ver" },
            { value: "deny", label: "Bu izni kapat, rolünde olsa bile" },
          ]}
        />
        <TextAreaField
          label="Gerekçe"
          hint="Sonradan neden verildiği anlaşılsın diye kaydedilir."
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
