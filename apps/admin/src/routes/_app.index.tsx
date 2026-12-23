import { useQueries, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState, type ReactNode } from "react";
import { guarded, RequirePermission } from "../components/layout.tsx";
import { ErrorState } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Badge } from "../components/ui.tsx";
import {
  activity,
  daySummary,
  firstName,
  greeting,
  longDate,
  occupancy,
  relativeDay,
  shortDate,
  timeAgo,
  upcomingMovements,
  type Movement,
} from "../features/dashboard/data.ts";
import type { AuditEvent, Dashboard, StayRow } from "../features/dashboard/types.ts";
import {
  CountUp,
  DashEmpty,
  Icons,
  Kpi,
  MoreLink,
  Panel,
  Ring,
} from "../features/dashboard/widgets.tsx";
import { useVillaOptions, villaLabel } from "../features/reservations/hooks.ts";
import { get, qs } from "../lib/api.ts";
import { useCan, useMe } from "../lib/auth.ts";
import {
  addDaysIso,
  formatDate,
  formatDateTime,
  formatMoney,
  RESERVATION_STATUS,
} from "../lib/format.ts";

export const Route = createFileRoute("/_app/")({
  component: guarded(["dashboard.view"], DashboardPage),
});

/**
 * PANEL (T4). Yalnız mevcut API'ler; her bölüm ilgili izin varsa istenir ve gösterilir:
 * - /reports/dashboard (dashboard.view; bölümler sunucuda izne göre null)
 * - finans: /reports/dashboard içindeki son 30 gün göstergeleri (finance.view; eski sistemle aynı 4 gösterge)
 * - /reservations onaylı, önümüzdeki 30 gün (reservations.view) → giriş/çıkış ve doluluk
 * - /reservations?status=… toplamları (reservations.view) → durum dağılımı
 * - /audit-events son kayıtlar (audit.view) → etkinlik akışı
 * Sahte veya örnek veri yoktur; veri yoksa boş durum gösterilir.
 */
const STATUSES = ["confirmed", "pending", "cancelled", "rejected"] as const;
const STATUS_COLOR: Record<(typeof STATUSES)[number], string> = {
  confirmed: "var(--kd-ok)",
  pending: "var(--kd-warn)",
  cancelled: "var(--kd-danger)",
  rejected: "var(--kd-faint)",
};

function DashboardPage() {
  const can = useCan();
  const { data: me } = useMe();
  const q = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => get<Dashboard>("/reports/dashboard"),
    refetchInterval: 60_000,
  });
  const today = q.data?.today ?? "";
  // Sorgular yalnız `today` gelince çalışır (enabled); öncesinde boş değerler kullanılmaz.
  const canRes = can("reservations.view");

  const stays = useQuery({
    queryKey: ["dashboard", "stays", today],
    queryFn: () =>
      get<{ items: StayRow[]; total: number }>(
        `/reservations${qs({ status: "confirmed", from: today, to: addDaysIso(today, 30), limit: 200 })}`,
      ),
    enabled: !!today && canRes,
    staleTime: 60_000,
  });
  const statusCounts = useQueries({
    queries: STATUSES.map((status) => ({
      queryKey: ["dashboard", "status", status],
      queryFn: () => get<{ total: number }>(`/reservations${qs({ status, limit: 1 })}`),
      enabled: canRes,
      staleTime: 60_000,
    })),
  });
  const audit = useQuery({
    queryKey: ["dashboard", "audit"],
    queryFn: () => get<AuditEvent[]>(`/audit-events${qs({ limit: 8 })}`),
    enabled: can("audit.view"),
    refetchInterval: 60_000,
  });
  const villas = useVillaOptions(canRes || can("villas.view"));
  const villaName = useMemo(() => {
    const m = new Map((villas.data ?? []).map((v) => [v.id, villaLabel(v)]));
    return (id: string) => m.get(id) ?? "Villa";
  }, [villas.data]);

  return (
    <RequirePermission perms={["dashboard.view"]}>
      {q.isPending ? (
        <DashSkeleton />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <div className="dash">
          <Hero d={q.data} name={firstName(me?.user.fullName)} />
          <KpiRow d={q.data} />

          {q.data.finance || q.data.reservations ? (
            <div
              className={`dash-row ${q.data.finance && q.data.reservations ? "dash-row-21" : ""}`}
            >
              {q.data.finance ? (
                <Panel
                  title="Finans"
                  sub="Son 30 gün · oluşturulma tarihine göre · satış ve komisyon onaylılardan · TL"
                  action={<MoreLink to="/finans">Finans</MoreLink>}
                  delay={120}
                >
                  <FinanceStrip d={q.data.finance} />
                </Panel>
              ) : null}
              {q.data.reservations ? (
                <Panel
                  title="Doluluk"
                  sub="Önümüzdeki 30 gün · onaylı rezervasyonlara göre"
                  delay={180}
                >
                  <Occupancy
                    stays={stays}
                    today={today}
                    published={q.data.villas?.published ?? null}
                  />
                  <StatusBreakdown results={statusCounts} />
                </Panel>
              ) : null}
            </div>
          ) : null}

          {q.data.reservations || q.data.system || audit.data || can("audit.view") ? (
            <div className="dash-row dash-row-21">
              {q.data.reservations ? (
                <Panel
                  title="Yaklaşan giriş ve çıkışlar"
                  sub="Önümüzdeki 14 gün"
                  action={<MoreLink to="/takvim">Takvim</MoreLink>}
                  delay={220}
                >
                  <Movements stays={stays} today={today} villaName={villaName} />
                </Panel>
              ) : null}
              <div className="dash-col">
                {can("audit.view") ? (
                  <Panel
                    title="Son etkinlikler"
                    sub="Denetim kaydından"
                    action={<MoreLink to="/denetim">Tümü</MoreLink>}
                    delay={260}
                  >
                    <ActivityFeed audit={audit} />
                  </Panel>
                ) : null}
                {q.data.system || q.data.compliance ? (
                  <Panel title="Sistem durumu" delay={300}>
                    <Health d={q.data} />
                  </Panel>
                ) : null}
              </div>
            </div>
          ) : null}

          {q.data.reservations ? (
            <div className="dash-row">
              <Panel
                title="Son rezervasyonlar"
                action={<MoreLink to="/rezervasyonlar">Tümü</MoreLink>}
                delay={320}
              >
                <RecentReservations rows={q.data.reservations.recent} />
              </Panel>
            </div>
          ) : null}
        </div>
      )}
    </RequirePermission>
  );
}

/* ── Karşılama ve günün operasyonu ── */
function Hero({ d, name }: { d: Dashboard; name: string }) {
  const can = useCan();
  const r = d.reservations;
  return (
    <section className="dash-hero dash-in" aria-labelledby="dash-title">
      <span className="dash-hero-art" aria-hidden />
      <div className="dash-hero-text">
        <div className="dash-eyebrow">
          <h1 id="dash-title" className="dash-eyebrow-title">
            Panel
          </h1>
          <span aria-hidden>·</span>
          <time dateTime={d.today}>{longDate(d.today)}</time>
        </div>
        <p className="dash-greeting">
          {greeting()}
          {name ? `, ${name}` : ""}.
        </p>
        <p className="dash-summary">{daySummary(d)}</p>
        <div className="dash-actions">
          {can("reservations.create") ? (
            <Link to="/rezervasyonlar/yeni" className="btn btn-primary btn-md">
              {Icons.plus} Yeni rezervasyon
            </Link>
          ) : null}
          {can("availability.view") ? (
            <Link to="/takvim" className="btn btn-md">
              {Icons.calendar} Takvim
            </Link>
          ) : null}
        </div>
      </div>
      {r ? (
        <dl className="dash-today">
          <TodayStat label="Bugün giriş" value={r.arrivalsToday} icon={Icons.arrival} />
          <TodayStat label="Bugün çıkış" value={r.departuresToday} icon={Icons.departure} />
          <TodayStat label="7 gün içinde giriş" value={r.arrivalsNext7Days} icon={Icons.calendar} />
          <TodayStat
            label="Onay bekleyen"
            value={r.pending}
            icon={Icons.clock}
            to="/rezervasyonlar"
            search={{ status: "pending" }}
          />
        </dl>
      ) : null}
    </section>
  );
}

function TodayStat({
  label,
  value,
  icon,
  tone,
  to,
  search,
}: {
  label: string;
  value: number;
  icon: ReactNode;
  tone?: "danger" | undefined;
  to?: string;
  search?: Record<string, string>;
}) {
  // <dl> içinde yalnız <div> > <dt>/<dd> geçerli; bağlantı etiket içinde, tüm kartı kaplar.
  const icon_ = (
    <span className="dash-today-icon" aria-hidden>
      {icon}
    </span>
  );
  return (
    <div className={`dash-today-item ${to ? "is-link" : ""} ${tone ? `is-${tone}` : ""}`}>
      <dt>
        {icon_}
        {to ? (
          <Link to={to as "/"} search={search as never} className="stretched">
            {label}
          </Link>
        ) : (
          label
        )}
      </dt>
      <dd>
        <CountUp value={value} />
      </dd>
    </div>
  );
}

/* ── KPI kartları ── */
function KpiRow({ d }: { d: Dashboard }) {
  const cards = [];
  if (d.reservations)
    cards.push(
      <Kpi
        key="res"
        label="Bekleyen talep"
        value={d.reservations.pending}
        accent="blue"
        icon={Icons.calendar}
        to="/rezervasyonlar"
        search={{ status: "pending" }}
        sub="Onay bekleyen rezervasyon talepleri"
      />,
    );
  if (d.finance)
    cards.push(
      <Kpi
        key="fin"
        label="Satış (son 30 gün)"
        value={d.finance.totalSalesMinor}
        format={formatMoney}
        accent="teal"
        icon={Icons.money}
        to="/finans"
        sub={
          <>
            Komisyon {formatMoney(d.finance.totalCommissionMinor)} · {d.finance.confirmedCount}{" "}
            onaylı
          </>
        }
      />,
    );
  if (d.villas)
    cards.push(
      <Kpi
        key="vil"
        label="Yayındaki villa"
        value={d.villas.published}
        accent="violet"
        icon={Icons.villa}
        to="/villalar"
        sub={`${d.villas.draft} taslak villa`}
      />,
    );
  if (d.inquiries)
    cards.push(
      <Kpi
        key="inq"
        label="Yeni teklif talebi"
        value={d.inquiries.pendingOffers}
        accent="orange"
        icon={Icons.inbox}
        action={<MoreLink to="/teklif-talepleri">Aç</MoreLink>}
        sub={
          <Link to="/mesajlar" className="kpi-sublink">
            {d.inquiries.unreadMessages} okunmamış mesaj
          </Link>
        }
      />,
    );
  if (!cards.length) return null;
  return (
    <div className="kpi-row" data-count={cards.length}>
      {cards.map((c, i) => (
        <div key={c.key} className="kpi-cell" style={{ ["--i" as string]: i }}>
          {c}
        </div>
      ))}
    </div>
  );
}

/* ── Finans şeridi (son 30 gün; eski sistemle aynı 4 gösterge) ── */
function FinanceStrip({ d }: { d: NonNullable<Dashboard["finance"]> }) {
  return (
    <dl className="fin-strip">
      <div>
        <dt>Onaylı satış</dt>
        <dd>{formatMoney(d.totalSalesMinor)}</dd>
      </div>
      <div>
        <dt>Onaylı komisyon</dt>
        <dd>{formatMoney(d.totalCommissionMinor)}</dd>
      </div>
      <div>
        <dt>Onaylı rezervasyon</dt>
        <dd>{d.confirmedCount.toLocaleString("tr-TR")}</dd>
      </div>
      <div>
        <dt>Bekleyen rezervasyon</dt>
        <dd>{d.pendingCount.toLocaleString("tr-TR")}</dd>
      </div>
    </dl>
  );
}

/* ── Doluluk ve durum dağılımı ── */
type StaysQuery = ReturnType<typeof useQuery<{ items: StayRow[]; total: number }>>;

function Occupancy({
  stays,
  today,
  published,
}: {
  stays: StaysQuery;
  today: string;
  published: number | null;
}) {
  if (stays.isPending) return <div className="skeleton ring-skeleton" />;
  if (stays.isError) return <ErrorState error={stays.error} onRetry={() => void stays.refetch()} />;
  const o = occupancy(stays.data.items, today, published);
  const pct = o.rate === null ? null : Math.round(o.rate * 100);
  return (
    <div className="occ">
      <Ring
        value={o.rate}
        label={pct === null ? `${o.nights} dolu gece` : `Yaklaşık doluluk yüzde ${pct}`}
      >
        <strong>{pct === null ? o.nights : `%${pct}`}</strong>
        <span>{pct === null ? "dolu gece" : "doluluk"}</span>
      </Ring>
      <dl className="occ-facts">
        <div>
          <dt>Dolu gece</dt>
          <dd>{o.nights.toLocaleString("tr-TR")}</dd>
        </div>
        {published !== null ? (
          <div>
            <dt>Yayındaki villa</dt>
            <dd>{published}</dd>
          </div>
        ) : null}
        {stays.data.total > stays.data.items.length ? (
          <p className="occ-note">
            İlk {stays.data.items.length} rezervasyon üzerinden hesaplandı.
          </p>
        ) : null}
      </dl>
    </div>
  );
}

function StatusBreakdown({
  results,
}: {
  results: { data?: { total: number } | undefined; isPending: boolean; isError: boolean }[];
}) {
  if (results.some((r) => r.isPending)) return <div className="skeleton bars-skeleton" />;
  if (results.some((r) => r.isError))
    return <p className="muted dash-inline-note">Durum dağılımı yüklenemedi.</p>;
  const counts = STATUSES.map((s, i) => ({ s, n: results[i]?.data?.total ?? 0 }));
  const total = counts.reduce((a, c) => a + c.n, 0);
  return (
    <div className="status-dist">
      <p className="status-dist-title">
        Rezervasyon durumu <span>{total.toLocaleString("tr-TR")} kayıt</span>
      </p>
      {total === 0 ? (
        <p className="muted dash-inline-note">Henüz rezervasyon kaydı yok.</p>
      ) : (
        <>
          <div className="status-stack" aria-hidden>
            {counts.map(({ s, n }) =>
              n ? (
                <span
                  key={s}
                  style={{ flexGrow: n, background: STATUS_COLOR[s] }}
                  title={RESERVATION_STATUS[s]?.label}
                />
              ) : null,
            )}
          </div>
          <ul className="status-legend">
            {counts.map(({ s, n }) => (
              <li key={s}>
                <Link to="/rezervasyonlar" search={{ status: s } as never}>
                  <i style={{ background: STATUS_COLOR[s] }} aria-hidden />
                  {RESERVATION_STATUS[s]?.label}
                  <b>{n.toLocaleString("tr-TR")}</b>
                  <span className="muted">%{Math.round((n / total) * 100)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/* ── Yaklaşan giriş / çıkışlar ── */
function Movements({
  stays,
  today,
  villaName,
}: {
  stays: StaysQuery;
  today: string;
  villaName: (id: string) => string;
}) {
  const [tab, setTab] = useState<"arrival" | "departure">("arrival");
  if (stays.isPending)
    return (
      <div className="stack" style={{ gap: 10 }}>
        {[0, 1, 2].map((i) => (
          <span key={i} className="skeleton" style={{ height: 52 }} />
        ))}
      </div>
    );
  if (stays.isError) return <ErrorState error={stays.error} onRetry={() => void stays.refetch()} />;
  const m = upcomingMovements(stays.data.items, today, 14);
  const list = tab === "arrival" ? m.arrivals : m.departures;
  return (
    <div className="moves">
      <div className="seg-tabs" role="tablist" aria-label="Hareket türü">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "arrival"}
          onClick={() => setTab("arrival")}
        >
          Girişler <span>{m.arrivals.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "departure"}
          onClick={() => setTab("departure")}
        >
          Çıkışlar <span>{m.departures.length}</span>
        </button>
      </div>
      {list.length === 0 ? (
        <DashEmpty
          icon={tab === "arrival" ? Icons.arrival : Icons.departure}
          title={
            tab === "arrival" ? "Önümüzdeki 14 günde giriş yok" : "Önümüzdeki 14 günde çıkış yok"
          }
        >
          Onaylanan rezervasyonlar burada tarih sırasıyla görünür.
        </DashEmpty>
      ) : (
        <div role="tabpanel" aria-label={tab === "arrival" ? "Girişler" : "Çıkışlar"}>
          <ul className="move-list">
            {list.slice(0, 8).map((mv: Movement) => (
              <li key={`${mv.kind}-${mv.stay.id}`}>
                <Link to="/rezervasyonlar/$id" params={{ id: mv.stay.id }} className="move">
                  <span className={`move-date ${mv.date === today ? "is-today" : ""}`}>
                    <b>{shortDate(mv.date).split(" ")[0]}</b>
                    {shortDate(mv.date).split(" ")[1]}
                  </span>
                  <span className="move-main">
                    <strong>{villaName(mv.stay.villaId)}</strong>
                    <span>
                      {mv.stay.guestName}
                      {mv.stay.guests ? ` · ${mv.stay.guests} kişi` : ""} · {mv.stay.nights} gece
                    </span>
                  </span>
                  <span className="move-when">
                    {relativeDay(mv.date, today)}
                    <span className="code">{mv.stay.code}</span>
                  </span>
                </Link>
              </li>
            ))}
            {list.length > 8 ? (
              <li className="move-more">
                <MoreLink
                  to="/rezervasyonlar"
                  search={{ status: "confirmed", from: today, to: addDaysIso(today, 14) }}
                >
                  {list.length - 8} kayıt daha
                </MoreLink>
              </li>
            ) : null}
          </ul>
        </div>
      )}
    </div>
  );
}

/* ── Etkinlik akışı ── */
function ActivityFeed({ audit }: { audit: ReturnType<typeof useQuery<AuditEvent[]>> }) {
  if (audit.isPending)
    return (
      <div className="stack" style={{ gap: 10 }}>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="skeleton" style={{ height: 34 }} />
        ))}
      </div>
    );
  if (audit.isError) return <ErrorState error={audit.error} onRetry={() => void audit.refetch()} />;
  if (!audit.data.length)
    return (
      <DashEmpty icon={Icons.activity} title="Henüz etkinlik yok">
        Paneldeki işlemler burada zaman sırasıyla görünür.
      </DashEmpty>
    );
  return (
    <ol className="feed">
      {audit.data.map((e) => {
        const a = activity(e);
        return (
          <li key={e.id} className={`feed-item tone-${a.tone}`}>
            <span className="feed-dot" aria-hidden />
            <div>
              <p className="feed-text">
                {a.label}
                {e.entityTitle ? <span className="feed-entity"> · {e.entityTitle}</span> : null}
              </p>
              <p className="feed-meta">
                {e.actorEmail ?? "Sistem"} ·{" "}
                <time dateTime={e.createdAt} title={formatDateTime(e.createdAt)}>
                  {timeAgo(e.createdAt)}
                </time>
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/* ── Sistem durumu ── */
function Health({ d }: { d: Dashboard }) {
  const s = d.system;
  const issues = (s?.mailFailedPermanently ?? 0) + (s?.jobsFailing ?? 0);
  const rows: {
    label: string;
    value: string;
    tone: "ok" | "warn" | "danger";
    icon: ReactNode;
    to: string;
  }[] = [];
  if (s) {
    rows.push(
      {
        label: "Kalıcı hatalı e-posta",
        value: String(s.mailFailedPermanently),
        tone: s.mailFailedPermanently ? "danger" : "ok",
        icon: Icons.mail,
        to: "/sistem",
      },
      {
        label: "Hata veren görev",
        value: String(s.jobsFailing),
        tone: s.jobsFailing ? "danger" : "ok",
        icon: Icons.job,
        to: "/sistem",
      },
      {
        label: "Gönderim kuyruğu",
        value: String(s.mailQueued),
        tone: "ok",
        icon: Icons.mail,
        to: "/sistem",
      },
      {
        label: "Son görev çalışması",
        value: s.lastJobRunAt ? timeAgo(s.lastJobRunAt) : "Kayıt yok",
        tone: s.lastJobRunAt ? "ok" : "warn",
        icon: Icons.clock,
        to: "/sistem",
      },
    );
  }
  if (d.compliance)
    rows.push({
      label: "KTB incelemesi gereken",
      value: String(d.compliance.licensesNeedingReview),
      tone: d.compliance.licensesNeedingReview ? "warn" : "ok",
      icon: Icons.shield,
      to: "/entegrasyonlar",
    });
  return (
    <div className="health">
      {s ? (
        <p className={`health-status ${issues ? "is-bad" : "is-good"}`} role="status">
          <span className="health-pulse" aria-hidden />
          {issues ? "Dikkat gerektiren kayıt var" : "Sistem sorunsuz çalışıyor"}
        </p>
      ) : null}
      <ul className="health-list">
        {rows.map((r) => (
          <li key={r.label}>
            <Link to={r.to as "/"} className={`health-row tone-${r.tone}`}>
              <span className="health-icon" aria-hidden>
                {r.icon}
              </span>
              <span className="health-label">{r.label}</span>
              <span className="health-value">
                {r.value}
                <span className="sr-only">
                  {r.tone === "ok" ? " (normal)" : r.tone === "warn" ? " (uyarı)" : " (sorun)"}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ── Son rezervasyonlar (önceki paneldeki tablo korunur) ── */
function RecentReservations({ rows }: { rows: NonNullable<Dashboard["reservations"]>["recent"] }) {
  if (!rows.length)
    return (
      <DashEmpty icon={Icons.list} title="Henüz rezervasyon yok">
        Web sitesinden gelen talepler ve panelden oluşturulan rezervasyonlar burada listelenir.
      </DashEmpty>
    );
  return (
    <DataTable
      rows={rows}
      rowKey={(r) => r.id}
      caption="Son rezervasyonlar"
      columns={[
        {
          key: "code",
          header: "Kod",
          render: (r) => (
            <Link to="/rezervasyonlar/$id" params={{ id: r.id }}>
              {r.code}
            </Link>
          ),
        },
        { key: "guest", header: "Misafir", render: (r) => r.guestName },
        {
          key: "dates",
          header: "Tarih",
          render: (r) => `${formatDate(r.checkIn)} – ${formatDate(r.checkOut)}`,
        },
        {
          key: "status",
          header: "Durum",
          render: (r) => (
            <Badge tone={RESERVATION_STATUS[r.status]?.tone}>
              {RESERVATION_STATUS[r.status]?.label}
            </Badge>
          ),
        },
        {
          key: "total",
          header: "Toplam",
          align: "right",
          render: (r) => formatMoney(r.totalMinor),
          hideOnMobile: true,
        },
      ]}
    />
  );
}

function DashSkeleton() {
  return (
    <div className="dash" aria-busy="true" aria-label="Panel yükleniyor">
      <span className="skeleton" style={{ height: 210, borderRadius: 22 }} />
      <div className="kpi-row" data-count={4}>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="skeleton" style={{ height: 150, borderRadius: 18 }} />
        ))}
      </div>
      <span className="skeleton" style={{ height: 340, borderRadius: 18 }} />
    </div>
  );
}
