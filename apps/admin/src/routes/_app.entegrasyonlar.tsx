import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Badge, Button, Card } from "../components/ui.tsx";
import { get, post } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDateTime } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";
import { Icon } from "../components/icon.tsx";

export const Route = createFileRoute("/_app/entegrasyonlar")({
  component: guarded(["integrations.view"], IntegrationsPage),
});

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

/** KTB belge kontrolü. Anahtarlar sunucu ortam değişkenlerindedir; burada yalnız durum ve işlemler var. */
function IntegrationsPage() {
  return (
    <RequirePermission perms={["integrations.view"]}>
      <PageHeader
        title="Entegrasyonlar"
        subtitle="Dış servis hataları yalnız kısa kodla gösterilir."
      />
      <div className="stack">
        <KtbCard />
      </div>
    </RequirePermission>
  );
}

function IntegTitle({
  mark,
  name,
  desc,
  state,
}: {
  mark: string;
  name: string;
  desc: string;
  state: { tone: "ok" | "danger" | "neutral"; label: string } | null;
}) {
  return (
    <span className="integ-title">
      <span className="integ-mark" aria-hidden>
        {mark}
      </span>
      <span className="integ-name">
        <span>{name}</span>
        <span className="integ-desc">{desc}</span>
      </span>
      {state ? <span className={`integ-state tone-${state.tone}`}>{state.label}</span> : null}
    </span>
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
    <Card
      className="integ-card"
      title={
        <IntegTitle
          mark="KTB"
          name="KTB turizm belgesi kontrolü"
          desc="Villaların turizm belgesi geçerliliği"
          state={
            !q.data
              ? null
              : q.data.states.some((x) => x.reviewState === "needs_review")
                ? { tone: "danger", label: "İnceleme bekleyen var" }
                : { tone: "ok", label: "Sorun yok" }
          }
        />
      }
    >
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
            <div className="integ-stats">
              {(Object.keys(LICENSE) as KtbState["currentStatus"][]).map((k) => (
                <div key={k} className={`tone-${LICENSE[k].tone}`}>
                  <span className="integ-k">{LICENSE[k].label}</span>
                  <span className="integ-v">
                    {d.states.filter((x) => x.currentStatus === k).length}
                  </span>
                </div>
              ))}
            </div>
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
                      render: (r) => (
                        <span className="ktb-result">
                          <span title="Geçerli">
                            <Icon name="check" size={13} label="Geçerli" /> {r.validCount}
                          </span>
                          <span title="Bulunamadı">
                            <Icon name="help" size={13} label="Bulunamadı" /> {r.notFoundCount}
                          </span>
                          <span title="Geçersiz">
                            <Icon name="x" size={13} label="Geçersiz" /> {r.invalidCount}
                          </span>
                          <span title="Kontrol edilemedi">
                            <Icon name="alert" size={13} label="Kontrol edilemedi" />{" "}
                            {r.checkFailedCount}
                          </span>
                        </span>
                      ),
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
