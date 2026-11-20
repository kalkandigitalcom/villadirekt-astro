import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { QueryView } from "../components/states.tsx";
import { Badge, Button, Card, Modal, Tabs } from "../components/ui.tsx";
import { VillaGeneralForm } from "../features/villas/general-form.tsx";
import { VillaImages } from "../features/villas/images.tsx";
import { VillaPrices } from "../features/villas/prices.tsx";
import { READINESS_LABEL, type VillaDetail } from "../features/villas/types.ts";
import { ApiError, del, get, post, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDateTime } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";

type Tab = "genel" | "gorseller" | "fiyatlar" | "yayin";
export const Route = createFileRoute("/_app/villalar/$id")({
  validateSearch: z.object({ tab: z.enum(["genel", "gorseller", "fiyatlar", "yayin"]).optional() }),
  component: guarded(["villas.view"], VillaPage),
});

function VillaPage() {
  const { id } = Route.useParams();
  const { tab = "genel" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const can = useCan();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["villa", id], queryFn: () => get<VillaDetail>(`/villas/${id}`) });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["villa", id] });
  const save = useAction(
    (body: Record<string, unknown>) => put<VillaDetail>(`/villas/${id}`, body),
    {
      success: "Villa kaydedildi.",
      onSuccess: (v) => (
        qc.setQueryData(["villa", id], v),
        void qc.invalidateQueries({ queryKey: ["villas"] })
      ),
    },
  );
  const conflict = save.error instanceof ApiError && save.error.isConflict;
  return (
    <RequirePermission perms={["villas.view"]}>
      <QueryView query={q}>
        {(v) => (
          <>
            <PageHeader
              title={
                <span className="row">
                  {v.realTitle ?? "Villa"}{" "}
                  {v.deletedAt ? (
                    <Badge tone="danger">Silinmiş</Badge>
                  ) : v.isActive ? (
                    <Badge tone="success">Yayında</Badge>
                  ) : (
                    <Badge>Taslak</Badge>
                  )}
                </span>
              }
              subtitle={`Revizyon ${v.revision}${v.publishedAt ? ` · Yayın: ${formatDateTime(v.publishedAt)}` : ""}`}
              back={{ to: "/villalar", label: "Villalar" }}
              actions={
                can("availability.view") ? (
                  <Link to="/takvim" search={{ villaId: id }} className="btn btn-secondary btn-md">
                    Takvim
                  </Link>
                ) : null
              }
            />
            <Tabs<Tab>
              value={tab}
              onChange={(t) => void navigate({ search: { tab: t }, replace: true })}
              tabs={[
                { value: "genel", label: "Genel" },
                { value: "gorseller", label: `Görseller (${v.images.length})` },
                { value: "fiyatlar", label: "Fiyatlar", hidden: !can("prices.view") },
                {
                  value: "yayin",
                  label: `Yayın${v.readiness.blocking.length ? ` (${v.readiness.blocking.length} eksik)` : ""}`,
                },
              ]}
            />
            {tab === "genel" ? (
              <>
                {conflict ? (
                  <div className="alert alert-warning row" role="alert">
                    {save.error?.message}
                    <Button size="sm" onClick={() => (save.reset(), refresh())}>
                      Güncel hâlini yükle
                    </Button>
                  </div>
                ) : null}
                <VillaGeneralForm
                  key={v.revision}
                  villa={v}
                  busy={save.isPending}
                  fieldErrors={save.fieldErrors}
                  onSave={(b) => save.mutate(b)}
                />
              </>
            ) : tab === "gorseller" ? (
              <VillaImages villaId={id} images={v.images} onChanged={refresh} />
            ) : tab === "fiyatlar" ? (
              <VillaPrices villaId={id} currency={v.pricingCurrency} />
            ) : (
              <PublishPanel villa={v} onChanged={refresh} />
            )}
          </>
        )}
      </QueryView>
    </RequirePermission>
  );
}

function PublishPanel({ villa, onChanged }: { villa: VillaDetail; onChanged: () => void }) {
  const can = useCan();
  const [link, setLink] = useState<string | null>(null);
  const inv = { invalidate: [["villas"]], onSuccess: onChanged };
  const publish = useAction(() => post(`/villas/${villa.id}/publish`), {
    success: "Villa yayına alındı.",
    ...inv,
  });
  const unpublish = useAction(() => post(`/villas/${villa.id}/unpublish`), {
    success: "Villa yayından kaldırıldı.",
    ...inv,
  });
  const remove = useAction(() => del(`/villas/${villa.id}`), {
    success: "Villa silindi (geri yüklenebilir).",
    ...inv,
  });
  const restore = useAction(() => post(`/villas/${villa.id}/restore`), {
    success: "Villa geri yüklendi (taslak).",
    ...inv,
  });
  const privateLink = useAction(
    () => post<{ path: string; url: string | null }>(`/villas/${villa.id}/private-link`),
    {
      success: "Gizli bağlantı oluşturuldu.",
      onSuccess: (r) => (setLink(r.url ?? r.path), onChanged()),
    },
  );
  const revokeLink = useAction(() => del(`/villas/${villa.id}/private-link`), {
    success: "Gizli bağlantı kaldırıldı.",
    onSuccess: onChanged,
  });
  const { blocking, warnings } = villa.readiness;
  return (
    <div className="stack">
      <Card title="Yayın kontrolü">
        {blocking.length === 0 ? (
          <div className="alert alert-info">Yayın için engel yok.</div>
        ) : null}
        <ul>
          {blocking.map((b) => (
            <li key={b.code + (b.detail ?? "")}>
              <Badge tone="danger">Eksik</Badge> {READINESS_LABEL[b.code] ?? b.code}{" "}
              {b.detail ?? ""}
            </li>
          ))}
          {warnings.map((w) => (
            <li key={w.code + (w.detail ?? "")}>
              <Badge tone="warning">Uyarı</Badge> {READINESS_LABEL[w.code] ?? w.code}{" "}
              {w.detail ?? ""}
            </li>
          ))}
        </ul>
        <div className="row">
          {!villa.deletedAt && !villa.isActive && can("villas.publish") ? (
            <Button
              variant="primary"
              disabled={blocking.length > 0}
              busy={publish.isPending}
              onClick={() => publish.mutate(undefined)}
            >
              Yayına al
            </Button>
          ) : null}
          {villa.isActive && can("villas.publish") ? (
            <Button busy={unpublish.isPending} onClick={() => unpublish.mutate(undefined)}>
              Yayından kaldır
            </Button>
          ) : null}
          {!villa.deletedAt && can("villas.delete") ? (
            <Button
              variant="danger"
              busy={remove.isPending}
              onClick={() =>
                confirm("Villa silinsin mi? (Geri yüklenebilir)") && remove.mutate(undefined)
              }
            >
              Sil
            </Button>
          ) : null}
          {villa.deletedAt && can("villas.delete") ? (
            <Button busy={restore.isPending} onClick={() => restore.mutate(undefined)}>
              Geri yükle
            </Button>
          ) : null}
        </div>
      </Card>
      {!villa.deletedAt && can("villas.update") ? (
        <Card title="Gizli bağlantı (yayında değilken paylaşmak için)">
          <p className="muted">
            Bağlantı yalnız oluşturulduğunda gösterilir; yenisi oluşturulursa eskisi geçersiz olur.
          </p>
          <div className="row">
            <Button busy={privateLink.isPending} onClick={() => privateLink.mutate(undefined)}>
              {villa.hasPrivateLink ? "Yeni bağlantı oluştur" : "Bağlantı oluştur"}
            </Button>
            {villa.hasPrivateLink ? (
              <Button
                variant="ghost"
                busy={revokeLink.isPending}
                onClick={() => revokeLink.mutate(undefined)}
              >
                Kaldır
              </Button>
            ) : null}
          </div>
        </Card>
      ) : null}
      {link ? (
        <Modal
          open
          title="Gizli bağlantı"
          onClose={() => setLink(null)}
          footer={<Button onClick={() => setLink(null)}>Kapat</Button>}
        >
          <div className="alert alert-warning">Bu bağlantı yalnız şimdi gösterilir.</div>
          <p className="code">{link}</p>
        </Modal>
      ) : null}
    </div>
  );
}
