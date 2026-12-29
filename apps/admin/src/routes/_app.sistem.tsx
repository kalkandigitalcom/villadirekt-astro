import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Icon } from "../components/icon.tsx";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { QueryView } from "../components/states.tsx";
import { Button } from "../components/ui.tsx";
import {
  jobError,
  jobInfo,
  jobResult,
  jobState,
  mailError,
  mailName,
  type JobRow,
  type JobState,
} from "../features/system/jobs.ts";
import { get, post } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDateTime, waited } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";
import "../system.css";

export const Route = createFileRoute("/_app/sistem")({
  component: guarded(["system.view"], SystemPage),
});

interface MailView {
  /** Gönderici henüz bağlı değil: e-postalar sırada bekler. */
  paused?: boolean;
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

const STATE: Record<JobState, string> = {
  ok: "Sorunsuz",
  failed: "Hata verdi",
  late: "Gecikti",
  never: "Hiç çalışmadı",
  running: "Şu an çalışıyor",
};
const BAD: JobState[] = ["failed", "late", "never"];

/** Otomatik işler ve e-posta sırası. Elle başlatma/yeniden deneme kritik izinle ve denetimle. */
function SystemPage() {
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
  const bad = (jobs.data ?? []).filter((j) => BAD.includes(jobState(j))).length;
  const lost = mail.data?.failed.filter((f) => f.permanent).length ?? 0;
  const issues = [
    bad ? `${bad} otomatik iş` : "",
    lost ? `${lost} e-posta` : "",
    mail.data?.paused ? "e-posta gönderimi" : "",
  ].filter(Boolean);
  return (
    <RequirePermission perms={["system.view"]}>
      <PageHeader
        title="Otomatik işler"
        subtitle="Panel kapalıyken de kendiliğinden yapılan işler ve gönderilen e-postalar."
      />
      <div className="sy">
        {jobs.data && mail.data ? (
          <section className={`sy-hero ${issues.length ? "is-bad" : ""}`} role="status">
            <Icon name={issues.length ? "alert" : "check"} size={30} />
            <div>
              <h2>{issues.length ? "Bakılması gereken var" : "Her şey yolunda"}</h2>
              <p>
                {issues.length
                  ? `İlgi bekleyenler: ${issues.join(", ")}.`
                  : "Bütün işler zamanında çalıştı, bekleyen sorun yok."}
              </p>
            </div>
          </section>
        ) : null}
        <QueryView query={jobs}>
          {(rows) => (
            <ul className="sy-jobs">
              {[...rows]
                .sort(
                  (a, b) => Number(BAD.includes(jobState(b))) - Number(BAD.includes(jobState(a))),
                )
                .map((j) => (
                  <JobCard key={j.name} j={j} />
                ))}
            </ul>
          )}
        </QueryView>
        <section className="sy-mail" aria-label="E-postalar">
          <h2>E-postalar</h2>
          <QueryView query={mail}>{(m) => <Mail m={m} />}</QueryView>
        </section>
      </div>
    </RequirePermission>
  );
}

function JobCard({ j }: { j: JobRow }) {
  const can = useCan();
  const run = useAction(() => post(`/system/jobs/${j.name}/run`), {
    success: "Başlatıldı, sonucu birazdan burada görünür.",
    invalidate: [["system", "jobs"]],
  });
  const info = jobInfo(j);
  const state = jobState(j);
  const result = jobResult(j);
  return (
    <li className={`sy-job is-${state}`}>
      <div className="sy-top">
        <span className="sy-state">{STATE[state]}</span>
        {info.when ? (
          <span className="sy-when">
            <Icon name="clock" size={15} /> {info.when}
          </span>
        ) : null}
      </div>
      <h3>{info.title}</h3>
      <p className="sy-what">{info.what}</p>
      <div className="sy-last">
        {j.lastRun ? (
          <>
            <b title={formatDateTime(j.lastRun.started_at)}>
              Son çalışma {waited(j.lastRun.started_at)} önce
            </b>
            <p>
              {state === "failed"
                ? jobError(j.lastRun.error)
                : state === "late"
                  ? "Zamanında çalışmadı. Elle başlatın, yine gecikirse sunucudaki zamanlamaya bakılmalı."
                  : result}
            </p>
            {state === "failed" && j.lastRun.error ? (
              <small>
                Hata kodu: <span className="code">{j.lastRun.error}</span>
              </small>
            ) : null}
          </>
        ) : (
          <p>Sunucuda henüz zamanlanmamış olabilir. Şimdi bir kez çalıştırabilirsiniz.</p>
        )}
      </div>
      {can("integrations.update") ? (
        <button
          type="button"
          className="sy-run"
          disabled={run.isPending || state === "running"}
          aria-label={`${info.title}: şimdi çalıştır`}
          onClick={() => run.mutate(undefined)}
        >
          Şimdi çalıştır
        </button>
      ) : null}
    </li>
  );
}

function Mail({ m }: { m: MailView }) {
  const can = useCan();
  const retry = useAction((id: string) => post(`/system/mail/${id}/retry`), {
    success: "E-posta yeniden sıraya alındı.",
    invalidate: [["system", "mail"]],
  });
  const waiting = (m.counts["pending"] ?? 0) + (m.counts["sending"] ?? 0);
  return (
    <div className="sy-box">
      {m.paused ? (
        <p className="sy-paused">
          <Icon name="alert" size={18} />
          <span>
            <b>E-posta gönderimi henüz açık değil.</b>{" "}
            {waiting
              ? `${waiting} e-posta sırada bekliyor, gönderim açılınca hepsi gider.`
              : "Yeni e-postalar gönderim açılana kadar sırada bekler."}
          </span>
        </p>
      ) : null}
      <dl className="sy-counts">
        <div>
          <dt>Gönderildi</dt>
          <dd>{m.counts["sent"] ?? 0}</dd>
        </div>
        <div>
          <dt>Sırada bekliyor</dt>
          <dd>{waiting}</dd>
        </div>
        <div className={m.counts["failed"] ? "is-bad" : ""}>
          <dt>Gönderilemedi</dt>
          <dd>{m.counts["failed"] ?? 0}</dd>
        </div>
      </dl>
      {m.failed.length ? (
        <ul className="sy-failed" aria-label="Gönderilemeyen e-postalar">
          {m.failed.map((f) => (
            <li key={f.id}>
              <div>
                <b>{mailName(f.template)}</b>
                <span>{f.toEmail}</span>
                <p>
                  {mailError(f.lastError)}{" "}
                  {f.permanent
                    ? `${f.attempts} kez denendi, artık kendiliğinden denenmez.`
                    : `${formatDateTime(f.nextAttemptAt)} için yeniden denenecek.`}
                </p>
              </div>
              {f.permanent && can("integrations.update") ? (
                <Button
                  size="sm"
                  busy={retry.isPending && retry.variables === f.id}
                  onClick={() => retry.mutate(f.id)}
                >
                  Yeniden dene
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
