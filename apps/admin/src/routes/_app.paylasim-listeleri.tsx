import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { DateField } from "../components/date-picker.tsx";
import { useMemo, useState } from "react";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { StatusTabs } from "../components/filters.tsx";
import { Badge, Button, Checkbox, Modal, TextAreaField, TextField } from "../components/ui.tsx";
import { useVillaOptions, villaLabel } from "../features/reservations/hooks.ts";
import { get, post } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDateTime } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";

export const Route = createFileRoute("/_app/paylasim-listeleri")({
  component: guarded(["villas.view"], SharedListsPage),
});

interface Row {
  id: string;
  title: string | null;
  note: string | null;
  villaIds: string[];
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

type ListTab = "all" | "active" | "expired" | "revoked";
const stateOf = (r: Row, now: number): Exclude<ListTab, "all"> =>
  r.revokedAt ? "revoked" : r.expiresAt && Date.parse(r.expiresAt) <= now ? "expired" : "active";

/**
 * Müşteriye özel villa seçkisi. Bağlantı yalnız oluşturulduğu anda gösterilir (veritabanında hash'i saklanır);
 * kaybolursa yeni liste oluşturulur. Listede yalnız yayındaki villalar sitede görünür.
 */
function SharedListsPage() {
  const can = useCan();
  const canCreate = can("villas.update", "reservations.create");
  const q = useQuery({
    queryKey: ["shared-lists"],
    queryFn: async () => (await get<{ items: Row[] }>("/shared-lists")).items,
  });
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const revoke = useAction((id: string) => post(`/shared-lists/${id}/revoke`), {
    success: "Bağlantı iptal edildi.",
    invalidate: [["shared-lists"]],
  });
  const [tab, setTab] = useState<ListTab>("all");
  const villas = useVillaOptions();
  const byId = useMemo(() => new Map((villas.data ?? []).map((v) => [v.id, v])), [villas.data]);
  const now = Date.now();
  return (
    <>
      <PageHeader
        title="Paylaşım listeleri"
        subtitle="Müşteriye özel villa seçkisi bağlantıları."
        actions={
          canCreate ? (
            <Button variant="primary" onClick={() => setCreating(true)}>
              Yeni liste
            </Button>
          ) : null
        }
      />
      {created ? (
        <div className="alert alert-warning stack" role="status">
          <strong>Bağlantı oluşturuldu — yalnız şimdi gösteriliyor, kopyalayın:</strong>
          <div className="copy-box">
            <input
              readOnly
              value={created}
              aria-label="Paylaşım bağlantısı"
              onFocus={(e) => e.currentTarget.select()}
            />
            <Button size="sm" onClick={() => void navigator.clipboard?.writeText(created)}>
              Kopyala
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setCreated(null)}>
              Kapat
            </Button>
          </div>
        </div>
      ) : null}
      <QueryView
        query={q}
        isEmpty={(d) => d.length === 0}
        empty={
          <EmptyState title="Liste yok">
            Müşteriye birden çok villayı tek bağlantıyla göndermek için yeni liste oluşturun.
          </EmptyState>
        }
      >
        {(rows) => {
          const counts = { all: rows.length, active: 0, expired: 0, revoked: 0 };
          for (const r of rows) counts[stateOf(r, now)] += 1;
          const shown = rows.filter((r) => tab === "all" || stateOf(r, now) === tab);
          return (
            <div className="stack">
              <StatusTabs<ListTab>
                label="Liste durumu"
                value={tab}
                onChange={(v) => setTab(v ?? "all")}
                options={[
                  { value: "all", label: "Tümü", count: counts.all },
                  { value: "active", label: "Etkin", count: counts.active },
                  { value: "expired", label: "Süresi doldu", count: counts.expired },
                  { value: "revoked", label: "İptal", count: counts.revoked },
                ]}
              />
              {shown.length === 0 ? (
                <EmptyState title="Bu durumda liste yok" />
              ) : (
                <ul className="share-grid">
                  {shown.map((r) => {
                    const st = stateOf(r, now);
                    return (
                      <li key={r.id} className={`share-card is-${st}`}>
                        <div className="share-head">
                          <strong>{r.title ?? "(başlıksız)"}</strong>
                          {st === "revoked" ? (
                            <Badge>İptal</Badge>
                          ) : st === "expired" ? (
                            <Badge tone="warning">Süresi doldu</Badge>
                          ) : (
                            <Badge tone="success">Etkin</Badge>
                          )}
                        </div>
                        {r.note ? <p className="share-note">{r.note}</p> : null}
                        <ul className="share-villas" aria-label="Listedeki villalar">
                          {r.villaIds.slice(0, 6).map((id) => {
                            const v = byId.get(id);
                            return <li key={id}>{v ? villaLabel(v) : "Villa"}</li>;
                          })}
                          {r.villaIds.length > 6 ? (
                            <li className="more">+{r.villaIds.length - 6}</li>
                          ) : null}
                        </ul>
                        <dl className="share-facts">
                          <div>
                            <dt>Villa</dt>
                            <dd className="num">{r.villaIds.length}</dd>
                          </div>
                          <div>
                            <dt>Oluşturma</dt>
                            <dd>{formatDateTime(r.createdAt)}</dd>
                          </div>
                          <div>
                            <dt>Geçerlilik</dt>
                            <dd>{r.expiresAt ? formatDateTime(r.expiresAt) : "Süresiz"}</dd>
                          </div>
                        </dl>
                        {canCreate && !r.revokedAt ? (
                          <div className="share-actions">
                            <Button
                              size="sm"
                              variant="ghost"
                              busy={revoke.isPending && revoke.variables === r.id}
                              onClick={() =>
                                confirm(
                                  "Bağlantı iptal edilsin mi? Müşteri listeyi artık açamaz.",
                                ) && revoke.mutate(r.id)
                              }
                            >
                              İptal et
                            </Button>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        }}
      </QueryView>
      {creating ? (
        <CreateDialog
          onClose={() => setCreating(false)}
          onCreated={(url) => (setCreated(url), setCreating(false))}
        />
      ) : null}
    </>
  );
}

function CreateDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (url: string) => void;
}) {
  const villas = useVillaOptions();
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [expires, setExpires] = useState("");
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const list = useMemo(() => {
    const f = filter.trim().toLocaleLowerCase("tr");
    return (villas.data ?? []).filter(
      (v) => !f || villaLabel(v).toLocaleLowerCase("tr").includes(f),
    );
  }, [villas.data, filter]);
  const save = useAction(
    () =>
      post<{ url: string | null; path: string }>("/shared-lists", {
        title: title.trim() || null,
        note: note.trim() || null,
        villaIds: selected,
        expiresAt: expires ? new Date(`${expires}T23:59:59`).toISOString() : null,
      }),
    { invalidate: [["shared-lists"]], onSuccess: (r) => onCreated(r.url ?? r.path) },
  );
  return (
    <Modal
      open
      title="Yeni paylaşım listesi"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button
            variant="primary"
            busy={save.isPending}
            disabled={selected.length === 0}
            onClick={() => save.mutate(undefined)}
          >
            Oluştur ({selected.length})
          </Button>
        </>
      }
    >
      <div className="stack">
        <TextField
          label="Başlık (müşteri görür)"
          value={title}
          maxLength={160}
          onChange={(e) => setTitle(e.target.value)}
        />
        <TextAreaField
          label="Not (müşteri görür)"
          rows={2}
          value={note}
          maxLength={2000}
          onChange={(e) => setNote(e.target.value)}
        />
        <DateField
          label="Son geçerlilik günü"
          value={expires}
          error={save.fieldErrors["expiresAt"]}
          hint="Boşsa iptal edilene kadar geçerli."
          onChange={setExpires}
        />
        <TextField label="Villa ara" value={filter} onChange={(e) => setFilter(e.target.value)} />
        {save.fieldErrors["villaIds"] ? (
          <p className="field-msg">{save.fieldErrors["villaIds"]}</p>
        ) : null}
        <p className="muted share-picked">{selected.length} villa seçildi</p>
        <div className="share-picker">
          {list.map((v) => (
            <Checkbox
              key={v.id}
              label={`${villaLabel(v)}${v.isActive ? "" : " (taslak — sitede görünmez)"}`}
              checked={selected.includes(v.id)}
              onChange={(on) =>
                setSelected((s) => (on ? [...s, v.id] : s.filter((x) => x !== v.id)))
              }
            />
          ))}
        </div>
      </div>
    </Modal>
  );
}
