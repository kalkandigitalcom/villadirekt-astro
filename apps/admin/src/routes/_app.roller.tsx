import type { Role } from "@villa/contracts";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Modal,
  TextAreaField,
  TextField,
} from "../components/ui.tsx";
import { del, get, patch, post, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { useAction } from "../lib/mutation.ts";

export const Route = createFileRoute("/_app/roller")({
  component: guarded(["roles.view"], RolesPage),
});

interface PermissionDef {
  key: string;
  module: string;
  action: string;
  description: string;
  critical: boolean;
}

/** Roller ve izin matrisi. Rol oluşturma/düzenleme yalnız Super Admin (KRR-17); Super Admin rolü korunur. */
function RolesPage() {
  const can = useCan();
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => get<Role[]>("/roles") });
  const [edit, setEdit] = useState<Role | "new" | null>(null);
  const remove = useAction((id: string) => del(`/roles/${id}`), {
    success: "Rol silindi.",
    invalidate: [["roles"]],
  });
  return (
    <RequirePermission perms={["roles.view"]}>
      <PageHeader
        title="Roller ve izinler"
        actions={
          can("roles.create") ? (
            <Button variant="primary" onClick={() => setEdit("new")}>
              Yeni rol
            </Button>
          ) : null
        }
      />
      <QueryView query={roles}>
        {(rows) => (
          <DataTable
            rows={rows}
            rowKey={(r) => r.id}
            columns={[
              {
                key: "name",
                header: "Rol",
                render: (r) => (
                  <span>
                    <strong>{r.name}</strong> {r.isSystem ? <Badge>Sistem</Badge> : null}{" "}
                    {r.grantsAll ? <Badge tone="info">Tüm izinler</Badge> : null}
                  </span>
                ),
              },
              {
                key: "desc",
                header: "Açıklama",
                render: (r) => r.description ?? "—",
                hideOnMobile: true,
              },
              {
                key: "perm",
                header: "İzin",
                align: "right",
                render: (r) => (r.grantsAll ? "Tümü" : r.permissions.length),
              },
              { key: "users", header: "Kullanıcı", align: "right", render: (r) => r.userCount },
              {
                key: "act",
                header: "İşlem",
                render: (r) => (
                  <span className="row">
                    <Button size="sm" variant="ghost" onClick={() => setEdit(r)}>
                      {can("roles.update") && !r.grantsAll ? "Düzenle" : "İncele"}
                    </Button>
                    {can("roles.delete") && !r.isSystem ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={r.userCount > 0}
                        title={r.userCount > 0 ? "Kullanıcısı olan rol silinemez" : undefined}
                        onClick={() => confirm("Rol silinsin mi?") && remove.mutate(r.id)}
                      >
                        Sil
                      </Button>
                    ) : null}
                  </span>
                ),
              },
            ]}
          />
        )}
      </QueryView>
      {edit ? (
        <RoleDialog role={edit === "new" ? null : edit} onClose={() => setEdit(null)} />
      ) : null}
    </RequirePermission>
  );
}

function RoleDialog({ role, onClose }: { role: Role | null; onClose: () => void }) {
  const can = useCan();
  const perms = useQuery({
    queryKey: ["permissions"],
    queryFn: () => get<PermissionDef[]>("/permissions"),
  });
  const editable = role ? can("roles.update") && !role.grantsAll : can("roles.create");
  const [f, setF] = useState({
    key: "",
    name: role?.name ?? "",
    description: role?.description ?? "",
    permissions: role?.permissions ?? [],
  });
  const groups = useMemo(() => {
    const m = new Map<string, PermissionDef[]>();
    for (const p of perms.data ?? []) m.set(p.module, [...(m.get(p.module) ?? []), p]);
    return [...m.entries()];
  }, [perms.data]);
  const save = useAction(
    async () => {
      if (!role)
        return post("/roles", {
          key: f.key,
          name: f.name,
          description: f.description || null,
          permissions: f.permissions,
        });
      await patch(`/roles/${role.id}`, { name: f.name, description: f.description || null });
      return put(`/roles/${role.id}/permissions`, { permissions: f.permissions });
    },
    {
      success: "Rol kaydedildi. Etkilenen kullanıcıların yetkileri hemen güncellenir.",
      invalidate: [["roles"]],
      onSuccess: onClose,
    },
  );
  const toggle = (key: string, on: boolean) =>
    setF({
      ...f,
      permissions: on ? [...f.permissions, key] : f.permissions.filter((p) => p !== key),
    });
  return (
    <Modal
      open
      wide
      title={role ? role.name : "Yeni rol"}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{editable ? "Vazgeç" : "Kapat"}</Button>
          {editable ? (
            <Button variant="primary" busy={save.isPending} onClick={() => save.mutate(undefined)}>
              Kaydet
            </Button>
          ) : null}
        </>
      }
    >
      <div className="stack">
        <div className="grid grid-2">
          {!role ? (
            <TextField
              label="Anahtar"
              hint="küçük harf, rakam, alt çizgi"
              value={f.key}
              error={save.fieldErrors["key"]}
              onChange={(e) => setF({ ...f, key: e.target.value })}
            />
          ) : null}
          <TextField
            label="Ad"
            value={f.name}
            disabled={!editable}
            error={save.fieldErrors["name"]}
            onChange={(e) => setF({ ...f, name: e.target.value })}
          />
        </div>
        <TextAreaField
          label="Açıklama"
          rows={2}
          value={f.description}
          disabled={!editable}
          onChange={(e) => setF({ ...f, description: e.target.value })}
        />
        {role?.grantsAll ? (
          <div className="alert alert-info">
            Super Admin rolü tüm izinlere sahiptir ve değiştirilemez.
          </div>
        ) : (
          <QueryView query={perms}>
            {() => (
              <div className="perm-grid">
                {groups.map(([module, list]) => (
                  <Card key={module} title={module}>
                    <div className="stack">
                      {list.map((p) => (
                        <Checkbox
                          key={p.key}
                          disabled={!editable}
                          label={`${p.description}${p.critical ? " ⚠" : ""}`}
                          checked={f.permissions.includes(p.key)}
                          onChange={(on) => toggle(p.key, on)}
                        />
                      ))}
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </QueryView>
        )}
        <p className="muted">
          ⚠ kritik izin (finans, kişisel veri, kullanıcı yönetimi). Sahip olmadığınız bir izni role
          ekleyemezsiniz.
        </p>
      </div>
    </Modal>
  );
}
