import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Badge, Button, Card, KeyValue, Modal, SelectField } from "../components/ui.tsx";
import { useVillaOptions, villaLabel } from "../features/reservations/hooks.ts";
import { del, get, post } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDateTime } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";

export const Route = createFileRoute("/_app/entegrasyonlar")({
  component: guarded(["integrations.view"], IntegrationsPage),
});

interface KiraligimStatus {
  configured: boolean;
  accountCursorSet: boolean;
  webhookUrl: string | null;
  webhookRegisteredAt: string | null;
  webhookSecretStored: boolean;
  lastSyncAt: string | null;
  lastSyncOk: boolean | null;
  lastErrorCode: string | null;
  connections: {
    id: string;
    villaId: string;
    propertyId: string;
    propertyName: string | null;
    status: string;
    snapshotAt: string | null;
    lastErrorCode: string | null;
  }[];
}
interface KtbState {
  villaId: string;
  realTitle: string | null;
  documentNumber: string | null;
  currentStatus: "UNCHECKED" | "VALID" | "NOT_FOUND" | "INVALID";
  lastCheckedAt: string | null;
  lastReasonCode: string | null;
  reviewState: "ok" | "needs_review";
  reviewReason: string | null;
  consecutiveFailures: number;
}
interface KtbRun {
  id: string;
  trigger: string;
  status: string;
  totalDocuments: number;
  processedDocuments: number;
  validCount: number;
  notFoundCount: number;
  invalidCount: number;
  checkFailedCount: number;
  abortReason: string | null;
  createdAt: string;
}

const LICENSE: Record<
  KtbState["currentStatus"],
  { label: string; tone: "success" | "danger" | "warning" | "neutral" }
> = {
  UNCHECKED: { label: "Kontrol edilmedi", tone: "neutral" },
  VALID: { label: "Geçerli", tone: "success" },
  NOT_FOUND: { label: "Bulunamadı", tone: "warning" },
  INVALID: { label: "Geçersiz", tone: "danger" },
};

/** Kiraligim ve KTB belge kontrolü. Anahtarlar sunucu ortam değişkenlerindedir; burada yalnız durum ve işlemler var. */
function IntegrationsPage() {
  return (
    <RequirePermission perms={["integrations.view"]}>
      <PageHeader
        title="Entegrasyonlar"
        subtitle="Dış servis hataları yalnız kısa kodla gösterilir."
      />
      <div className="stack">
        <KiraligimCard />
        <KtbCard />
      </div>
    </RequirePermission>
  );
}

function KiraligimCard() {
  const can = useCan();
  const q = useQuery({
    queryKey: ["integrations", "kiraligim"],
    queryFn: () => get<KiraligimStatus>("/integrations/kiraligim"),
  });
  const villas = useVillaOptions();
  const [connect, setConnect] = useState(false);
  const inv = { invalidate: [["integrations"], ["calendar"]] };
  const sync = useAction(() => post("/integrations/kiraligim/sync"), {
    success: "Senkronizasyon tamamlandı.",
    ...inv,
  });
  const webhook = useAction(
    (op: "register" | "rotate" | "delete") =>
      op === "delete"
        ? del("/integrations/kiraligim/webhook")
        : post(
            op === "rotate"
              ? "/integrations/kiraligim/webhook/rotate"
              : "/integrations/kiraligim/webhook",
          ),
    { success: "Webhook güncellendi.", ...inv },
  );
  const disconnect = useAction((id: string) => del(`/integrations/kiraligim/connections/${id}`), {
    success: "Bağlantı kesildi.",
    ...inv,
  });
  const snapshot = useAction(
    (id: string) => post(`/integrations/kiraligim/connections/${id}/snapshot`),
    { success: "Takvim yenilendi.", ...inv },
  );
  const edit = can("integrations.update");
  const villaName = (id: string) => {
    const v = villas.data?.find((x) => x.id === id);
    return v ? villaLabel(v) : id.slice(0, 8);
  };
  return (
    <Card
      title="Kiraligim"
      actions={
        edit && q.data?.configured ? (
          <>
            <Button size="sm" busy={sync.isPending} onClick={() => sync.mutate(undefined)}>
              Şimdi senkronize et
            </Button>
            <Button size="sm" variant="primary" onClick={() => setConnect(true)}>
              Villa bağla
            </Button>
          </>
        ) : null
      }
    >
      <QueryView query={q}>
        {(s) =>
          !s.configured ? (
            <EmptyState title="Kiraligim yapılandırılmamış">
              Sunucu ortamında Kiraligim API anahtarı tanımlı değil. Canlıya geçiş kontrol listesine
              bakın.
            </EmptyState>
          ) : (
            <div className="stack">
              <KeyValue
                items={[
                  [
                    "Son senkron",
                    s.lastSyncAt ? (
                      <span>
                        {formatDateTime(s.lastSyncAt)}{" "}
                        {s.lastSyncOk ? (
                          <Badge tone="success">Başarılı</Badge>
                        ) : (
                          <Badge tone="danger">Hata {s.lastErrorCode ?? ""}</Badge>
                        )}
                      </span>
                    ) : (
                      "—"
                    ),
                  ],
                  [
                    "Webhook",
                    s.webhookRegisteredAt ? (
                      <span>
                        {s.webhookUrl} <Badge tone="success">Kayıtlı</Badge>
                      </span>
                    ) : (
                      <Badge tone="warning">Kayıtlı değil — yalnız periyodik senkron</Badge>
                    ),
                  ],
                ]}
              />
              {edit ? (
                <div className="row">
                  <Button
                    size="sm"
                    variant="ghost"
                    busy={webhook.isPending}
                    onClick={() => webhook.mutate("register")}
                  >
                    Webhook kaydet
                  </Button>
                  {s.webhookRegisteredAt ? (
                    <Button size="sm" variant="ghost" onClick={() => webhook.mutate("rotate")}>
                      Gizli anahtarı yenile
                    </Button>
                  ) : null}
                  {s.webhookRegisteredAt ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => confirm("Webhook silinsin mi?") && webhook.mutate("delete")}
                    >
                      Webhook sil
                    </Button>
                  ) : null}
                </div>
              ) : null}
              {s.connections.length === 0 ? (
                <EmptyState title="Bağlı villa yok" />
              ) : (
                <DataTable
                  rows={s.connections}
                  rowKey={(c) => c.id}
                  columns={[
                    { key: "v", header: "Villa", render: (c) => villaName(c.villaId) },
                    {
                      key: "p",
                      header: "Kiraligim ilanı",
                      render: (c) => c.propertyName ?? c.propertyId,
                    },
                    {
                      key: "s",
                      header: "Durum",
                      render: (c) => (
                        <Badge tone={c.status === "active" ? "success" : "warning"}>
                          {c.status}
                        </Badge>
                      ),
                    },
                    {
                      key: "t",
                      header: "Son takvim",
                      render: (c) => (c.snapshotAt ? formatDateTime(c.snapshotAt) : "—"),
                      hideOnMobile: true,
                    },
                    {
                      key: "e",
                      header: "Hata",
                      render: (c) => c.lastErrorCode ?? "—",
                      hideOnMobile: true,
                    },
                    {
                      key: "a",
                      header: "",
                      render: (c) =>
                        edit ? (
                          <span className="row">
                            <Button
                              size="sm"
                              variant="ghost"
                              busy={snapshot.isPending && snapshot.variables === c.id}
                              onClick={() => snapshot.mutate(c.id)}
                            >
                              Takvimi yenile
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                confirm(
                                  "Bağlantı kesilsin mi? Kiraligim'den gelen bloklar kaldırılır.",
                                ) && disconnect.mutate(c.id)
                              }
                            >
                              Bağlantıyı kes
                            </Button>
                          </span>
                        ) : null,
                    },
                  ]}
                />
              )}
            </div>
          )
        }
      </QueryView>
      {connect ? (
        <ConnectDialog
          connected={new Set(q.data?.connections.map((c) => c.villaId))}
          onClose={() => setConnect(false)}
        />
      ) : null}
    </Card>
  );
}

function ConnectDialog({ connected, onClose }: { connected: Set<string>; onClose: () => void }) {
  const props = useQuery({
    queryKey: ["integrations", "kiraligim", "properties"],
    queryFn: async () =>
      (await get<{ items: { id: string; name: string }[] }>("/integrations/kiraligim/properties"))
        .items,
  });
  const villas = useVillaOptions();
  const [f, setF] = useState({ propertyId: "", villaId: "" });
  const m = useAction(
    () =>
      post("/integrations/kiraligim/connections", {
        ...f,
        propertyName: props.data?.find((p) => p.id === f.propertyId)?.name ?? null,
      }),
    {
      success: "Villa bağlandı; mevcut doluluk alındı.",
      invalidate: [["integrations"], ["calendar"]],
      onSuccess: onClose,
    },
  );
  return (
    <Modal
      open
      title="Kiraligim ilanını villaya bağla"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button
            variant="primary"
            disabled={!f.propertyId || !f.villaId}
            busy={m.isPending}
            onClick={() => m.mutate(undefined)}
          >
            Bağla
          </Button>
        </>
      }
    >
      <QueryView
        query={props}
        isEmpty={(d) => d.length === 0}
        empty={<EmptyState title="Kiraligim'de ilan yok" />}
      >
        {(items) => (
          <div className="stack">
            <SelectField
              label="Kiraligim ilanı"
              value={f.propertyId}
              onChange={(e) => setF({ ...f, propertyId: e.target.value })}
              options={[
                { value: "", label: "Seçin" },
                ...items.map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
            <SelectField
              label="Villa"
              value={f.villaId}
              error={m.fieldErrors["villaId"]}
              onChange={(e) => setF({ ...f, villaId: e.target.value })}
              options={[
                { value: "", label: "Seçin" },
                ...(villas.data ?? [])
                  .filter((v) => !v.deletedAt && !connected.has(v.id))
                  .map((v) => ({ value: v.id, label: villaLabel(v) })),
              ]}
            />
          </div>
        )}
      </QueryView>
    </Modal>
  );
}

function KtbCard() {
  const can = useCan();
  const q = useQuery({
    queryKey: ["integrations", "ktb"],
    queryFn: () => get<{ states: KtbState[]; runs: KtbRun[] }>("/integrations/ktb"),
  });
  const check = useAction((villaId: string) => post(`/integrations/ktb/villas/${villaId}/check`), {
    success: "Belge kontrol edildi.",
    invalidate: [["integrations", "ktb"], ["dashboard"]],
  });
  return (
    <Card title="KTB turizm belgesi kontrolü">
      <QueryView
        query={q}
        isEmpty={(d) => d.states.length === 0}
        empty={
          <EmptyState title="Belge numarası girilmiş villa yok">
            Villa düzenleme ekranında turizm belge numarasını girin.
          </EmptyState>
        }
      >
        {(d) => (
          <div className="stack">
            <DataTable
              rows={d.states}
              rowKey={(s) => s.villaId}
              columns={[
                { key: "v", header: "Villa", render: (s) => s.realTitle ?? "—" },
                {
                  key: "n",
                  header: "Belge no",
                  render: (s) => <span className="code">{s.documentNumber ?? "—"}</span>,
                },
                {
                  key: "s",
                  header: "Durum",
                  render: (s) => (
                    <Badge tone={LICENSE[s.currentStatus].tone}>
                      {LICENSE[s.currentStatus].label}
                    </Badge>
                  ),
                },
                {
                  key: "r",
                  header: "İnceleme",
                  render: (s) =>
                    s.reviewState === "needs_review" ? (
                      <span title={s.reviewReason ?? undefined}>
                        <Badge tone="danger">İnceleme gerekli</Badge>
                      </span>
                    ) : (
                      "—"
                    ),
                },
                {
                  key: "t",
                  header: "Son kontrol",
                  render: (s) => (s.lastCheckedAt ? formatDateTime(s.lastCheckedAt) : "—"),
                  hideOnMobile: true,
                },
                {
                  key: "a",
                  header: "",
                  render: (s) =>
                    can("integrations.update") ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        busy={check.isPending && check.variables === s.villaId}
                        onClick={() => check.mutate(s.villaId)}
                      >
                        Şimdi kontrol et
                      </Button>
                    ) : null,
                },
              ]}
            />
            {d.runs.length > 0 ? (
              <details>
                <summary>Son toplu kontroller</summary>
                <DataTable
                  rows={d.runs}
                  rowKey={(r) => r.id}
                  columns={[
                    { key: "t", header: "Zaman", render: (r) => formatDateTime(r.createdAt) },
                    { key: "s", header: "Durum", render: (r) => r.status },
                    {
                      key: "p",
                      header: "İşlenen",
                      render: (r) => `${r.processedDocuments}/${r.totalDocuments}`,
                    },
                    {
                      key: "x",
                      header: "Sonuç",
                      render: (r) =>
                        `✓${r.validCount} ?${r.notFoundCount} ✗${r.invalidCount} !${r.checkFailedCount}`,
                    },
                    {
                      key: "e",
                      header: "Not",
                      render: (r) => r.abortReason ?? "—",
                      hideOnMobile: true,
                    },
                  ]}
                />
              </details>
            ) : null}
          </div>
        )}
      </QueryView>
    </Card>
  );
}
