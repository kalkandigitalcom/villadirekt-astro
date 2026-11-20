import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Button, Modal, TextField } from "../components/ui.tsx";
import { useOwners, type OwnerRow } from "../features/villas/hooks.ts";
import { del, get, post, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { useAction } from "../lib/mutation.ts";

export const Route = createFileRoute("/_app/sahipler")({
  component: guarded(["owners.view"], OwnersPage),
});

/** Mülk sahipleri. IBAN şifreli saklanır; listede maskeli, düzenlemede açık (görüntüleme denetlenir). */
function OwnersPage() {
  const can = useCan();
  const q = useOwners();
  const [edit, setEdit] = useState<OwnerRow | "new" | null>(null);
  const remove = useAction((id: string) => del(`/owners/${id}`), {
    success: "Mülk sahibi silindi.",
    invalidate: [["owners"]],
  });
  return (
    <RequirePermission perms={["owners.view"]}>
      <PageHeader
        title="Mülk sahipleri"
        actions={
          can("owners.create") ? (
            <Button variant="primary" onClick={() => setEdit("new")}>
              Yeni mülk sahibi
            </Button>
          ) : null
        }
      />
      <QueryView
        query={q}
        isEmpty={(d) => d.length === 0}
        empty={<EmptyState title="Mülk sahibi yok" />}
      >
        {(rows) => (
          <DataTable
            rows={rows}
            rowKey={(o) => o.id}
            columns={[
              {
                key: "name",
                header: "Ad soyad",
                render: (o) => `${o.firstName ?? ""} ${o.lastName ?? ""}`,
              },
              { key: "phone", header: "Telefon", render: (o) => o.phone ?? "—" },
              {
                key: "email",
                header: "E-posta",
                render: (o) => o.email ?? "—",
                hideOnMobile: true,
              },
              {
                key: "iban",
                header: "IBAN",
                render: (o) => <span className="code">{o.iban ?? "—"}</span>,
                hideOnMobile: true,
              },
              { key: "villas", header: "Villa", align: "right", render: (o) => o.villaCount ?? 0 },
              {
                key: "act",
                header: "İşlem",
                render: (o) => (
                  <span className="row">
                    {can("owners.update") ? (
                      <Button size="sm" variant="ghost" onClick={() => setEdit(o)}>
                        Düzenle
                      </Button>
                    ) : null}
                    {can("owners.delete") ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => confirm("Silinsin mi?") && remove.mutate(o.id)}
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
        <OwnerDialog owner={edit === "new" ? null : edit} onClose={() => setEdit(null)} />
      ) : null}
    </RequirePermission>
  );
}

function OwnerDialog({ owner, onClose }: { owner: OwnerRow | null; onClose: () => void }) {
  const [f, setF] = useState({
    firstName: owner?.firstName ?? "",
    lastName: owner?.lastName ?? "",
    phone: owner?.phone ?? "",
    email: owner?.email ?? "",
    iban: "",
  });
  const [loaded, setLoaded] = useState(!owner);
  const loadFull = async () => {
    if (!owner) return;
    const full = await get<OwnerRow>(`/owners/${owner.id}`);
    setF((x) => ({ ...x, iban: full.iban ?? "" }));
    setLoaded(true);
  };
  const m = useAction(
    () => {
      const body = {
        firstName: f.firstName,
        lastName: f.lastName,
        phone: f.phone || null,
        email: f.email || null,
        iban: f.iban || null,
      };
      return owner ? put(`/owners/${owner.id}`, body) : post("/owners", body);
    },
    { success: "Kaydedildi.", invalidate: [["owners"]], onSuccess: onClose },
  );
  return (
    <Modal
      open
      title={owner ? "Mülk sahibini düzenle" : "Yeni mülk sahibi"}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button
            variant="primary"
            busy={m.isPending}
            disabled={!loaded}
            onClick={() => m.mutate(undefined)}
          >
            Kaydet
          </Button>
        </>
      }
    >
      <div className="grid grid-2">
        <TextField
          label="Ad"
          value={f.firstName}
          error={m.fieldErrors["firstName"]}
          onChange={(e) => setF({ ...f, firstName: e.target.value })}
        />
        <TextField
          label="Soyad"
          value={f.lastName}
          error={m.fieldErrors["lastName"]}
          onChange={(e) => setF({ ...f, lastName: e.target.value })}
        />
        <TextField
          label="Telefon"
          value={f.phone}
          onChange={(e) => setF({ ...f, phone: e.target.value })}
        />
        <TextField
          label="E-posta"
          type="email"
          value={f.email}
          error={m.fieldErrors["email"]}
          onChange={(e) => setF({ ...f, email: e.target.value })}
        />
      </div>
      {loaded ? (
        <TextField
          label="IBAN"
          value={f.iban}
          error={m.fieldErrors["iban"]}
          onChange={(e) => setF({ ...f, iban: e.target.value })}
        />
      ) : (
        <p className="row muted" style={{ marginTop: 12 }}>
          IBAN gizli.{" "}
          <Button size="sm" onClick={() => void loadFull()}>
            IBAN'ı göster ve düzenle (kayda geçer)
          </Button>
        </p>
      )}
    </Modal>
  );
}
