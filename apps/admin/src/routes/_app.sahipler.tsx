import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { SearchBox } from "../components/filters.tsx";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { Button, Modal, TextField } from "../components/ui.tsx";
import { initials } from "../features/inquiries.tsx";
import { useOwners, type OwnerRow } from "../features/villas/hooks.ts";
import { del, get, post, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { useAction } from "../lib/mutation.ts";
import { searchKey } from "../lib/search.ts";

export const Route = createFileRoute("/_app/sahipler")({
  component: guarded(["owners.view"], OwnersPage),
});

/** Mülk sahipleri. IBAN şifreli saklanır; listede maskeli, düzenlemede açık (görüntüleme denetlenir). */
function OwnersPage() {
  const can = useCan();
  const q = useOwners();
  const [edit, setEdit] = useState<OwnerRow | "new" | null>(null);
  const [term, setTerm] = useState("");
  const remove = useAction((id: string) => del(`/owners/${id}`), {
    success: "Mülk sahibi silindi.",
    invalidate: [["owners"]],
  });
  return (
    <RequirePermission perms={["owners.view"]}>
      <PageHeader
        title="Mülk sahipleri"
        subtitle="Villa sahipleri ve ödeme bilgileri. IBAN listede maskeli gösterilir."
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
        empty={
          <EmptyState title="Mülk sahibi yok">
            Villalara bağlamak için önce mülk sahibi ekleyin.
          </EmptyState>
        }
      >
        {(rows) => {
          const f = searchKey(term);
          const shown = rows.filter(
            (o) =>
              !f ||
              [fullName(o), o.phone, o.email]
                .filter(Boolean)
                .some((x) => searchKey(x as string).includes(f)),
          );
          return (
            <div className="stack">
              <dl className="mini-stats">
                <div>
                  <dt>Mülk sahibi</dt>
                  <dd>{rows.length}</dd>
                </div>
                <div>
                  <dt>Bağlı villa</dt>
                  <dd>{rows.reduce((n, o) => n + (o.villaCount ?? 0), 0)}</dd>
                </div>
                <div>
                  <dt>Villasız</dt>
                  <dd>{rows.filter((o) => !o.villaCount).length}</dd>
                </div>
                <div>
                  <dt>IBAN kayıtlı</dt>
                  <dd>{rows.filter((o) => o.iban).length}</dd>
                </div>
              </dl>
              <div className="list-toolbar">
                <SearchBox
                  label="Ara"
                  placeholder="Ad, telefon veya e-posta"
                  value={term}
                  onCommit={(v) => setTerm(v ?? "")}
                />
                <span className="muted">{shown.length} kişi</span>
              </div>
              {shown.length === 0 ? (
                <EmptyState title="Eşleşen mülk sahibi yok" />
              ) : (
                <ul className="owner-grid">
                  {shown.map((o) => (
                    <li key={o.id} className="owner-card">
                      <div className="owner-head">
                        <span className="avatar" aria-hidden>
                          {initials(fullName(o) || "?")}
                        </span>
                        <span className="owner-name">
                          <strong>{fullName(o) || "(adsız)"}</strong>
                          <span className={o.villaCount ? "owner-villas" : "muted"}>
                            {o.villaCount ?? 0} villa
                          </span>
                        </span>
                      </div>
                      <dl className="owner-facts">
                        <div>
                          <dt>Telefon</dt>
                          <dd>{o.phone ? <a href={`tel:${o.phone}`}>{o.phone}</a> : "—"}</dd>
                        </div>
                        <div>
                          <dt>E-posta</dt>
                          <dd>{o.email ? <a href={`mailto:${o.email}`}>{o.email}</a> : "—"}</dd>
                        </div>
                        <div>
                          <dt>IBAN</dt>
                          <dd>{o.iban ? <span className="code">{o.iban}</span> : "—"}</dd>
                        </div>
                      </dl>
                      {can("owners.update") || can("owners.delete") ? (
                        <div className="owner-actions">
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
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        }}
      </QueryView>
      {edit ? (
        <OwnerDialog owner={edit === "new" ? null : edit} onClose={() => setEdit(null)} />
      ) : null}
    </RequirePermission>
  );
}

const fullName = (o: OwnerRow) => `${o.firstName ?? ""} ${o.lastName ?? ""}`.trim();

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
