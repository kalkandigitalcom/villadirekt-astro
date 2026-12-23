import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Badge, Button, Card, Modal } from "../components/ui.tsx";
import { get, post } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDateTime } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";
import { Icon } from "../components/icon.tsx";

export const Route = createFileRoute("/_app/sistem")({
  component: guarded(["system.view"], SystemPage),
});

interface JobRow {
  name: string;
  description: string;
  schedule: string;
  lastRun: {
    status: string;
    started_at: string;
    finished_at: string | null;
    error: string | null;
    summary: unknown;
  } | null;
}
interface MailView {
  counts: Record<string, number>;
  failed: {
    id: string;
    template: string;
    toEmail: string;
    attempts: number;
    lastError: string | null;
    nextAttemptAt: string;
    createdAt: string;
    permanent: boolean;
  }[];
}

const JOB_STATUS: Record<string, { label: string; tone: "success" | "danger" | "warning" }> = {
  succeeded: { label: "Başarılı", tone: "success" },
  failed: { label: "Başarısız", tone: "danger" },
  running: { label: "Çalışıyor", tone: "warning" },
};

/** Zamanlanmış görevler ve e-posta kuyruğu. Elle başlatma/yeniden deneme kritik izinle ve denetimle. */
function SystemPage() {
  const can = useCan();
  const jobs = useQuery({
    queryKey: ["system", "jobs"],
    queryFn: async () => (await get<{ items: JobRow[] }>("/system/jobs")).items,
    refetchInterval: 15_000,
  });
  const mail = useQuery({
    queryKey: ["system", "mail"],
    queryFn: () => get<MailView>("/system/mail"),
    refetchInterval: 15_000,
  });
  const [summary, setSummary] = useState<JobRow | null>(null);
  const run = useAction((name: string) => post(`/system/jobs/${name}/run`), {
    success: "Görev başlatıldı (arka planda).",
    invalidate: [["system", "jobs"]],
  });
  const retry = useAction((id: string) => post(`/system/mail/${id}/retry`), {
    success: "E-posta yeniden kuyruğa alındı.",
    invalidate: [["system", "mail"]],
  });
  return (
    <RequirePermission perms={["system.view"]}>
      <PageHeader
        title="Görevler ve e-posta"
        subtitle="Görevler sunucuda zamanlanmış olarak çalışır; burada durumlarını görür ve gerekirse elle başlatırsınız."
      />
      <div className="stack">
        <Card
          title="Zamanlanmış görevler"
          actions={
            jobs.data ? (
              <span className="sys-sum" aria-label="Görev özeti">
                <span className="tone-ok">
                  {jobs.data.filter((j) => j.lastRun?.status === "succeeded").length} sorunsuz
                </span>
                <span className="tone-danger">
                  {jobs.data.filter((j) => j.lastRun?.status === "failed").length} hatalı
                </span>
                <span className="tone-neutral">
                  {jobs.data.filter((j) => !j.lastRun).length} çalışmamış
                </span>
              </span>
            ) : null
          }
        >
          <QueryView query={jobs}>
            {(rows) => (
              <ul className="job-list">
                {rows.map((j) => {
                  const st = j.lastRun ? JOB_STATUS[j.lastRun.status] : undefined;
                  return (
                    <li
                      key={j.name}
                      className={`job-row is-${j.lastRun ? (st?.tone ?? "info") : "never"}`}
                    >
                      <span className="job-dot" aria-hidden />
                      <span className="job-main">
                        <strong>{j.description}</strong>
                        <span className="job-meta">
                          <span className="code">{j.name}</span>
                          <span className="job-cron" title="Zamanlama (UTC)">
                            <Icon name="clock" size={13} />{" "}
                            <span className="code">{j.schedule}</span> UTC
                          </span>
                        </span>
                        {j.lastRun?.error ? (
                          <span className="job-error code">{j.lastRun.error}</span>
                        ) : null}
                      </span>
                      <span className="job-last">
                        {j.lastRun ? (
                          <>
                            <Badge tone={st?.tone}>{st?.label}</Badge>
                            <span className="muted">{formatDateTime(j.lastRun.started_at)}</span>
                          </>
                        ) : (
                          <Badge tone="warning">Hiç çalışmadı</Badge>
                        )}
                      </span>
                      <span className="job-actions">
                        {j.lastRun ? (
                          <Button size="sm" variant="ghost" onClick={() => setSummary(j)}>
                            Özet
                          </Button>
                        ) : null}
                        {can("integrations.update") ? (
                          <Button
                            size="sm"
                            busy={run.isPending && run.variables === j.name}
                            onClick={() => run.mutate(j.name)}
                          >
                            Şimdi çalıştır
                          </Button>
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </QueryView>
        </Card>
        <Card title="E-posta kuyruğu">
          <QueryView query={mail}>
            {(m) => (
              <div className="stack">
                <div className="mail-stats">
                  {["pending", "sending", "sent", "failed"].map((s) => (
                    <Badge
                      key={s}
                      tone={s === "failed" ? "danger" : s === "sent" ? "success" : "info"}
                    >
                      {
                        {
                          pending: "Bekleyen",
                          sending: "Gönderiliyor",
                          sent: "Gönderildi",
                          failed: "Hatalı",
                        }[s]
                      }
                      : {m.counts[s] ?? 0}
                    </Badge>
                  ))}
                </div>
                {m.failed.length === 0 ? (
                  <EmptyState title="Hatalı e-posta yok" />
                ) : (
                  <DataTable
                    rows={m.failed}
                    rowKey={(f) => f.id}
                    columns={[
                      {
                        key: "t",
                        header: "Şablon",
                        render: (f) => <span className="code">{f.template}</span>,
                      },
                      { key: "to", header: "Alıcı", render: (f) => f.toEmail },
                      {
                        key: "e",
                        header: "Hata",
                        render: (f) => <span className="code">{f.lastError ?? "—"}</span>,
                      },
                      {
                        key: "a",
                        header: "Deneme",
                        align: "right",
                        render: (f) => f.attempts,
                        hideOnMobile: true,
                      },
                      {
                        key: "s",
                        header: "Durum",
                        render: (f) =>
                          f.permanent ? (
                            <Badge tone="danger">Kalıcı</Badge>
                          ) : (
                            <Badge tone="warning">Sonraki: {formatDateTime(f.nextAttemptAt)}</Badge>
                          ),
                      },
                      {
                        key: "x",
                        header: "",
                        render: (f) =>
                          f.permanent && can("integrations.update") ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              busy={retry.isPending}
                              onClick={() => retry.mutate(f.id)}
                            >
                              Yeniden dene
                            </Button>
                          ) : null,
                      },
                    ]}
                  />
                )}
              </div>
            )}
          </QueryView>
        </Card>
      </div>
      {summary ? (
        <Modal
          open
          wide
          title={summary.description}
          onClose={() => setSummary(null)}
          footer={<Button onClick={() => setSummary(null)}>Kapat</Button>}
        >
          <pre className="code code-block">{JSON.stringify(summary.lastRun, null, 2)}</pre>
        </Modal>
      ) : null}
    </RequirePermission>
  );
}
