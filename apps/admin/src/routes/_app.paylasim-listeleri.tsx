import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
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
      <QueryView query={q} isEmpty={(d) => d.length === 0} empty={<EmptyState title="Liste yok" />}>
        {(rows) => (
          <DataTable
            rows={rows}
            rowKey={(r) => r.id}
            columns={[
              { key: "t", header: "Başlık", render: (r) => r.title ?? "(başlıksız)" },
              { key: "v", header: "Villa", align: "right", render: (r) => r.villaIds.length },
              {
                key: "c",
                header: "Oluşturma",
                render: (r) => formatDateTime(r.createdAt),
                hideOnMobile: true,
              },
              {
                key: "e",
                header: "Geçerlilik",
                render: (r) => (r.expiresAt ? formatDateTime(r.expiresAt) : "Süresiz"),
                hideOnMobile: true,
              },
              {
                key: "s",
                header: "Durum",
                render: (r) =>
                  r.revokedAt ? (
                    <Badge>İptal</Badge>
                  ) : r.expiresAt && Date.parse(r.expiresAt) <= now ? (
                    <Badge tone="warning">Süresi doldu</Badge>
                  ) : (
                    <Badge tone="success">Etkin</Badge>
                  ),
              },
              {
                key: "a",
                header: "",
                render: (r) =>
                  canCreate && !r.revokedAt ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      busy={revoke.isPending && revoke.variables === r.id}
                      onClick={() =>
                        confirm("Bağlantı iptal edilsin mi? Müşteri listeyi artık açamaz.") &&
                        revoke.mutate(r.id)
                      }
                    >
                      İptal et
                    </Button>
                  ) : null,
              },
            ]}
          />
        )}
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
        <TextField
          label="Son geçerlilik günü"
          type="date"
          value={expires}
          error={save.fieldErrors["expiresAt"]}
          hint="Boşsa iptal edilene kadar geçerli."
          onChange={(e) => setExpires(e.target.value)}
        />
        <TextField label="Villa ara" value={filter} onChange={(e) => setFilter(e.target.value)} />
        {save.fieldErrors["villaIds"] ? (
          <p className="field-msg">{save.fieldErrors["villaIds"]}</p>
        ) : null}
        <div className="stack" style={{ maxHeight: 260, overflowY: "auto" }}>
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
