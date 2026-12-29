import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { SearchBox, StatusTabs } from "../components/filters.tsx";
import { Icon } from "../components/icon.tsx";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { useToast } from "../components/toast.tsx";
import {
  explain,
  isRunning,
  kindOf,
  KINDS,
  runResult,
  type Kind,
  type License,
  type LicenseRun,
} from "../features/licenses.ts";
import { get, post } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDateTime, waited } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";
import "../catalog.css";
import "../content.css";
import "../licenses.css";

export const Route = createFileRoute("/_app/entegrasyonlar")({
  validateSearch: z.object({ durum: z.enum(KINDS).optional() }),
  component: guarded(["integrations.view"], LicensesPage),
});

const TABS: Record<Kind, { label: string; tone: string }> = {
  sorunlu: { label: "Sorunlu", tone: "danger" },
  eksik: { label: "Numara yok", tone: "warn" },
  bekleyen: { label: "Bekliyor", tone: "info" },
  gecerli: { label: "Geçerli", tone: "ok" },
};
const KEY = ["integrations", "ktb"];

/** Villaların turizm belgeleri: bakanlık kaydıyla karşılaştırma. Sonuç villayı kendiliğinden kapatmaz. */
function LicensesPage() {
  // İş sunucuda arka planda başlar: ilk kaydı gelene kadar (en çok bir dakika) beklenir.
  const [started, setStarted] = useState<{ after: string; at: number } | null>(null);
  const busy = (runs: LicenseRun[] | undefined) =>
    isRunning(runs?.[0]) ||
    (started !== null &&
      started.after === (runs?.[0]?.id ?? "") &&
      Date.now() - started.at < 60_000);
  const q = useQuery({
    queryKey: KEY,
    queryFn: () => get<{ villas: License[]; runs: LicenseRun[] }>("/integrations/ktb"),
    refetchInterval: (x) => (busy(x.state.data?.runs) ? 5_000 : false),
  });
  return (
    <RequirePermission perms={["integrations.view"]}>
      <PageHeader
        title="Turizm belgeleri"
        subtitle="Villaların belge numaraları Kültür ve Turizm Bakanlığı listesinde aranır."
      />
      <QueryView
        query={q}
        isEmpty={(d) => d.villas.length === 0}
        empty={<EmptyState title="Henüz villa yok" />}
      >
        {(d) => (
          <Licenses
            villas={d.villas}
            runs={d.runs}
            running={busy(d.runs)}
            onStart={() => setStarted({ after: d.runs[0]?.id ?? "", at: Date.now() })}
          />
        )}
      </QueryView>
    </RequirePermission>
  );
}

function Licenses({
  villas,
  runs,
  running,
  onStart,
}: {
  villas: License[];
  runs: LicenseRun[];
  running: boolean;
  onStart: () => void;
}) {
  const can = useCan();
  const { durum } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [text, setText] = useState("");
  const last = runs[0];
  const all = useAction(() => post("/system/jobs/ktb-license-check/run"), {
    success: "Kontrol başladı, sonuçlar geldikçe burada görünür.",
    onSuccess: onStart,
  });
  const by = (k: Kind) => villas.filter((v) => kindOf(v) === k).length;
  const count = { sorunlu: by("sorunlu"), eksik: by("eksik"), gecerli: by("gecerli") };
  const word = text.trim().toLocaleLowerCase("tr");
  const rows = villas
    .filter((v) => !durum || kindOf(v) === durum)
    .filter(
      (v) =>
        !word || `${v.name ?? ""} ${v.documentNumber ?? ""}`.toLocaleLowerCase("tr").includes(word),
    )
    .sort((a, b) => KINDS.indexOf(kindOf(a)) - KINDS.indexOf(kindOf(b)));
  const good = !count.sorunlu && !count.eksik;
  return (
    <div className="lc">
      <section className={`lc-hero ${count.sorunlu ? "is-bad" : ""}`}>
        <div className="lc-sum">
          <h2 role="status">
            {count.sorunlu
              ? `${count.sorunlu} villanın belgesine bakılmalı`
              : good
                ? "Bütün belgeler geçerli"
                : "Sorunlu belge yok"}
          </h2>
          <p>
            {running
              ? "Kontrol sürüyor, villa sayısına göre birkaç dakika sürebilir. Sayfayı kapatabilirsiniz."
              : last
                ? `Son toplu kontrol ${waited(last.createdAt)} önce. Her pazartesi sabahı kendiliğinden yapılır.`
                : "Her pazartesi sabahı kendiliğinden kontrol edilir."}
          </p>
          <div className="lc-bar" role="img" aria-label={`${villas.length} villa`}>
            {KINDS.map((k) => {
              const n = by(k);
              return n ? <i key={k} className={`is-${k}`} style={{ flexGrow: n }} /> : null;
            })}
          </div>
        </div>
        {can("integrations.update") ? (
          <button
            type="button"
            className="lc-all"
            disabled={all.isPending || running}
            onClick={() => all.mutate(undefined)}
          >
            <Icon name="swap" size={18} />
            {running ? "Kontrol ediliyor" : "Hepsini şimdi kontrol et"}
          </button>
        ) : null}
      </section>
      <div className="ct-tools lc-tools">
        <StatusTabs
          label="Belge durumu"
          value={durum}
          onChange={(v) => void navigate({ search: v ? { durum: v } : {} })}
          options={[
            { value: undefined, label: "Hepsi", count: villas.length },
            ...KINDS.map((k) => ({ value: k, ...TABS[k], count: by(k) })),
          ]}
        />
        <SearchBox
          live
          label="Villa veya belge numarası ara"
          placeholder="Villa veya numara ara"
          value={text}
          onCommit={(v) => setText(v ?? "")}
        />
      </div>
      {rows.length ? (
        <ul className="lc-list">
          {rows.map((v) => (
            <Row key={v.villaId} v={v} />
          ))}
        </ul>
      ) : (
        <EmptyState title="Burada villa yok">Başka bir durum seçin ya da aramayı silin.</EmptyState>
      )}
      {runs.length ? <Runs runs={runs} /> : null}
    </div>
  );
}

function Row({ v }: { v: License }) {
  const can = useCan();
  const toast = useToast();
  const kind = kindOf(v);
  const { label, text } = explain(v);
  const name = v.name ?? "Adsız villa";
  const check = useAction(
    () =>
      post<{ currentStatus: License["status"]; lastResultStatus: string | null }>(
        `/integrations/ktb/villas/${v.villaId}/check`,
      ),
    {
      invalidate: [KEY, ["dashboard"]],
      onSuccess: (r) =>
        r.lastResultStatus === "CHECK_FAILED" || r.currentStatus === "UNCHECKED"
          ? toast("error", `${name}: bakanlık sitesinden sonuç alınamadı, yeniden deneyin.`)
          : r.currentStatus === "VALID"
            ? toast("success", `${name}: belge geçerli.`)
            : toast("error", `${name}: belge bakanlık listesinde bulunamadı.`),
    },
  );
  const edit = can("villas.view");
  return (
    <li className={`is-${kind}`}>
      {v.coverUrl ? (
        <img src={v.coverUrl} alt="" loading="lazy" />
      ) : (
        <span className="lc-nophoto" aria-hidden>
          <Icon name="home" size={24} />
        </span>
      )}
      <div className="lc-name">
        <h3>{name}</h3>
        <p>
          {v.documentNumber ? <b>{v.documentNumber}</b> : null}
          {v.isActive ? null : <span>Sitede kapalı</span>}
        </p>
      </div>
      <div className="lc-state">
        <strong>{label}</strong>
        <p>{text}</p>
        {v.lastCheckedAt ? (
          <small title={formatDateTime(v.lastCheckedAt)}>
            {waited(v.lastCheckedAt)} önce kontrol edildi
          </small>
        ) : null}
      </div>
      <div className="fq-actions">
        {can("integrations.update") && v.readable ? (
          <button
            type="button"
            disabled={check.isPending}
            aria-label={`${name}: şimdi kontrol et`}
            onClick={() => check.mutate(undefined)}
          >
            <Icon name="swap" size={17} />
            {check.isPending ? "Bakılıyor" : "Kontrol et"}
          </button>
        ) : null}
        {edit ? (
          <Link
            to="/villalar/$id"
            params={{ id: v.villaId }}
            search={{ tab: "genel", adim: "rezervasyon" }}
            className={kind === "eksik" ? "is-draft" : "is-edit"}
            aria-label={`${name}: belge numarasını ${v.documentNumber ? "değiştir" : "yaz"}`}
          >
            <Icon name="edit" size={17} />
            {v.documentNumber ? "Düzenle" : "Numarayı yaz"}
          </Link>
        ) : null}
        {v.lookupUrl ? (
          <a
            href={v.lookupUrl}
            target="_blank"
            rel="noreferrer"
            className="is-site"
            aria-label={`${name}: bakanlık sitesinde aç`}
          >
            <Icon name="external" size={17} />
            Bakanlık
          </a>
        ) : null}
      </div>
    </li>
  );
}

function Runs({ runs }: { runs: LicenseRun[] }) {
  return (
    <details className="lc-runs">
      <summary>
        Önceki toplu kontroller
        <Icon name="chevron-down" size={18} />
      </summary>
      <ul>
        {runs.map((r) => (
          <li key={r.id} className={r.status === "aborted" ? "is-bad" : ""}>
            <time dateTime={r.createdAt}>{formatDateTime(r.createdAt)}</time>
            <span>{runResult(r)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
