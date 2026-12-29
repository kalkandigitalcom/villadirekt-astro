import type { Role } from "@villa/contracts";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Icon } from "../components/icon.tsx";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { QueryView } from "../components/states.tsx";
import { Button, Modal } from "../components/ui.tsx";
import { MODULES, moduleName } from "../features/users/permissions.tsx";
import { RoleDialog } from "../features/users/role-dialog.tsx";
import { useRoles } from "../features/users/role-picker.tsx";
import { del } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { useAction } from "../lib/mutation.ts";
import "../content.css";
import "../users.css";

export const Route = createFileRoute("/_app/roller")({
  component: guarded(["roles.view"], RolesPage),
});

/** Roller. Oluşturma/düzenleme yalnız Super Admin (KRR-17); Super Admin rolü korunur. */
function RolesPage() {
  const can = useCan();
  const roles = useRoles();
  const [edit, setEdit] = useState<{ role: Role | null; from?: Role } | null>(null);
  const [removing, setRemoving] = useState<Role | null>(null);
  const remove = useAction((id: string) => del(`/roles/${id}`), {
    success: "Rol silindi.",
    invalidate: [["roles"]],
    onSuccess: () => setRemoving(null),
  });
  return (
    <RequirePermission perms={["roles.view"]}>
      <PageHeader
        title="Roller"
        subtitle="Rol, bir kişinin panelde neleri görüp değiştirebileceğini belirler."
        actions={
          can("roles.create") ? (
            <Button variant="primary" onClick={() => setEdit({ role: null })}>
              <Icon name="plus" size={16} /> Yeni rol
            </Button>
          ) : null
        }
      />
      <QueryView query={roles}>
        {(rows) => (
          <ul className="us-grid rl-grid">
            {rows.map((r) => (
              <RoleCard
                key={r.id}
                r={r}
                onOpen={() => setEdit({ role: r })}
                onCopy={() => setEdit({ role: null, from: r })}
                onRemove={() => setRemoving(r)}
              />
            ))}
          </ul>
        )}
      </QueryView>
      {edit ? (
        <RoleDialog
          role={edit.role}
          from={edit.from}
          roles={roles.data ?? []}
          onClose={() => setEdit(null)}
        />
      ) : null}
      {removing ? (
        <Modal
          open
          title="Rol silinsin mi?"
          onClose={() => setRemoving(null)}
          footer={
            <>
              <Button onClick={() => setRemoving(null)}>Vazgeç</Button>
              <Button
                variant="danger"
                busy={remove.isPending}
                onClick={() => remove.mutate(removing.id)}
              >
                Kalıcı olarak sil
              </Button>
            </>
          }
        >
          <p>“{removing.name}” rolü silinir ve geri alınamaz. Bu rolü kullanan kimse yok.</p>
        </Modal>
      ) : null}
    </RequirePermission>
  );
}

function RoleCard({
  r,
  onOpen,
  onCopy,
  onRemove,
}: {
  r: Role;
  onOpen: () => void;
  onCopy: () => void;
  onRemove: () => void;
}) {
  const can = useCan();
  const has = MODULES.map(([m, list]) => ({
    m,
    on: list.filter((p) => r.permissions.includes(p.key)),
  })).filter((x) => x.on.length > 0);
  const works = has.filter((x) => x.on.some((p) => !p.action.startsWith("view")));
  const sees = has.filter((x) => !works.includes(x));
  return (
    <li className={`us-card rl-card ${r.grantsAll ? "is-all" : ""}`}>
      <div>
        <h3>{r.name}</h3>
        <p className="rl-people">
          {r.userCount ? `${r.userCount} kişide var` : "Henüz kimsede yok"}
        </p>
      </div>
      {r.grantsAll ? (
        <p>Panelde her şeyi yapar, sonradan eklenen bölümler dahil. Değiştirilemez ve silinemez.</p>
      ) : (
        <>
          {r.description ? <p>{r.description}</p> : null}
          {works.length ? (
            <div className="rl-group">
              <h4>
                <Icon name="edit" size={15} /> Çalıştığı bölümler
              </h4>
              <p>{works.map((x) => moduleName(x.m)).join(", ")}</p>
            </div>
          ) : null}
          {sees.length ? (
            <div className="rl-group is-view">
              <h4>
                <Icon name="check" size={15} /> Yalnız gördükleri
              </h4>
              <p>{sees.map((x) => moduleName(x.m)).join(", ")}</p>
            </div>
          ) : null}
          {has.length ? null : <p className="rl-none">Hiçbir bölümü göremez.</p>}
          <div className="fq-actions rl-actions">
            <button type="button" className="is-edit" onClick={onOpen}>
              <Icon name="edit" size={17} /> {can("roles.update") ? "Düzenle" : "İncele"}
            </button>
            {can("roles.create") ? (
              <button type="button" onClick={onCopy}>
                <Icon name="copy" size={17} /> Kopyala
              </button>
            ) : null}
            {can("roles.delete") && !r.isSystem ? (
              <button
                type="button"
                className="is-del"
                aria-label="Sil"
                disabled={r.userCount > 0}
                title={r.userCount > 0 ? "Önce bu roldeki kişilere başka rol verin" : "Sil"}
                onClick={onRemove}
              >
                <Icon name="trash" size={17} />
              </button>
            ) : null}
          </div>
        </>
      )}
    </li>
  );
}
