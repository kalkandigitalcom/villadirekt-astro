import { useQueries, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState, type ReactNode } from "react";
import { guarded, RequirePermission } from "../components/layout.tsx";
import { ErrorState } from "../components/states.tsx";
import { Bay } from "../features/dashboard/bay.tsx";
import {
  activity,
  daySummary,
  firstName,
  greeting,
  longDate,
  nightlyVillas,
  occupancy,
  relativeDay,
  shortDate,
  timeAgo,
  towers,
  upcomingMovements,
  type Movement,
} from "../features/dashboard/data.ts";
import { Offers } from "../features/dashboard/offers.tsx";
import type { AuditEvent, Dashboard, StayRow } from "../features/dashboard/types.ts";
import { CountUp, DashEmpty, Icons, MoreLink } from "../features/dashboard/widgets.tsx";
import { useVillaOptions, villaLabel } from "../features/reservations/hooks.ts";
import { get, qs } from "../lib/api.ts";
import { useCan, useMe } from "../lib/auth.ts";
import { addDaysIso, formatDateTime, formatMoneyShort, RESERVATION_STATUS } from "../lib/format.ts";
import "../villas.css";
import "../dashboard.css";

export const Route = createFileRoute("/_app/")({
  component: guarded(["dashboard.view"], DashboardPage),
});

/**
 * PANEL. Giriş ekranındaki koy burada sürer: yamaçta bu gece dolu olan villa sayısı kadar ışık yanar. Sonra sırayla
 * bugün ve bekleyen işler, önümüzdeki 30 gece, girişler/çıkışlar, finans, son kayıtlar. Yalnız mevcut API'ler; her bölüm ilgili izin varsa istenir ve gösterilir:
 * - /reports/dashboard (dashboard.view; bölümler sunucuda izne göre null)
 * - finans: /reports/dashboard içindeki son 30 gün göstergeleri (finance.view; eski sistemle aynı 4 gösterge)
 * - /reservations onaylı, önümüzdeki 30 gün (reservations.view) → giriş/çıkış ve doluluk
 * - /reservations?status=… toplamları (reservations.view) → durum dağılımı
 * - /audit-events son kayıtlar (audit.view) → etkinlik akışı
 * Sahte veya örnek veri yoktur; veri yoksa boş durum gösterilir.
 */
const STATUSES = ["confirmed", "pending", "cancelled", "rejected"] as const;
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

  const nightly = useMemo(
    () => (stays.data && today ? nightlyVillas(stays.data.items, today) : null),
    [stays.data, today],
  );
  const tonight = nightly?.[0] ?? null;

  return (
    <RequirePermission perms={["dashboard.view"]}>
      {q.isPending ? (
        <DashSkeleton />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <div className="dh">
          <Hero d={q.data} name={firstName(me?.user.fullName)} tonight={tonight} />
          <Today d={q.data} />
          <Offers />
          {q.data.reservations ? (
            <Section
              title="Önümüzdeki 30 gece"
              sub="Her sütun bir gece, yanan pencereler dolu villalar. Onaylı rezervasyonlara göre."
              action={<MoreLink to="/takvim">Takvim</MoreLink>}
            >
              <Nights stays={stays} today={today} nightly={nightly} villas={q.data.villas} />
            </Section>
          ) : null}
          {q.data.reservations || q.data.finance ? (
            <div className={`dh-cols ${q.data.reservations && q.data.finance ? "dh-cols-32" : ""}`}>
              {q.data.reservations ? (
                <Section title="Yaklaşan giriş ve çıkışlar" sub="Önümüzdeki 14 gün">
                  <Movements stays={stays} today={today} villaName={villaName} />
                </Section>
              ) : null}
              {q.data.finance ? (
                <Section
                  title="Finans"
                  sub="Son 30 günde oluşturulan kayıtlar"
                  action={<MoreLink to="/finans">Finans</MoreLink>}
                >
                  <Finance d={q.data.finance} />
                </Section>
              ) : null}
            </div>
          ) : null}
          {q.data.reservations ? (
            <Section
              title="Son rezervasyonlar"
              action={<MoreLink to="/rezervasyonlar">Tümü</MoreLink>}
            >
              <StatusLine results={statusCounts} />
              <Recent rows={q.data.reservations.recent} />
            </Section>
          ) : null}
          {q.data.system || q.data.compliance || can("audit.view") ? (
            <div className="dh-cols">
              {can("audit.view") ? (
                <Section title="Son etkinlikler" action={<MoreLink to="/denetim">Tümü</MoreLink>}>
                  <ActivityFeed audit={audit} />
                </Section>
              ) : null}
              {q.data.system || q.data.compliance ? (
                <Section title="Sistem durumu">
                  <Health d={q.data} />
                </Section>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </RequirePermission>
  );
}

function Section({
  title,
  sub,
  action,
  children,
}: {
  title: string;
  sub?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="dh-sec">
      <header>
        <div>
          <h2>{title}</h2>
          {sub ? <p>{sub}</p> : null}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

/* ── Karşılama: giriş ekranındaki koy, bu gecenin ışıklarıyla ── */
function Hero({ d, name, tonight }: { d: Dashboard; name: string; tonight: number | null }) {
  const can = useCan();
  return (
    <section className="dh-hero" aria-labelledby="dash-title">
      <Bay occupied={tonight} />
      <h1 id="dash-title" className="sr-only">
        Panel
      </h1>
      <div className="dh-hero-text">
        <time dateTime={d.today}>{longDate(d.today)}</time>
        <p className="dh-greeting">
          {greeting()}
          {name ? `, ${name}` : ""}.
        </p>
        <p className="dh-summary">{daySummary(d)}</p>
        <div className="dh-actions">
          {can("reservations.create") ? (
            <Link to="/rezervasyonlar/yeni" className="dh-cta">
              Yeni rezervasyon
            </Link>
          ) : null}
          {can("availability.view") ? (
            <Link to="/takvim" className="dh-cta is-quiet">
              Takvim
            </Link>
          ) : null}
        </div>
      </div>
      {tonight !== null ? (
        <p className="dh-tonight">
          {tonight
            ? `Bu gece ${tonight.toLocaleString("tr-TR")} villa dolu`
            : "Bu gece dolu villa yok"}
        </p>
      ) : null}
    </section>
  );
}

/* ── Bugün ve bekleyen işler: tek bant ── */
function Today({ d }: { d: Dashboard }) {
  const r = d.reservations;
  const i = d.inquiries;
  const items: {
    label: string;
    value: number;
    /** Yapılacak iş: sıfırdan büyükse öne çıkar. */
    todo?: boolean;
    to?: string;
    search?: Record<string, string>;
  }[] = [
    ...(r
      ? [
          { label: "Bugün giriş", value: r.arrivalsToday },
          { label: "Bugün çıkış", value: r.departuresToday },
          { label: "7 gün içinde giriş", value: r.arrivalsNext7Days },
          {
            label: "Onay bekleyen",
            value: r.pending,
            todo: true,
            to: "/rezervasyonlar",
            search: { status: "pending" },
          },
        ]
      : []),
    ...(i
      ? [
          {
            label: "Yeni teklif talebi",
            value: i.pendingOffers,
            todo: true,
            to: "/teklif-talepleri",
          },
          { label: "Okunmamış mesaj", value: i.unreadMessages, todo: true, to: "/mesajlar" },
        ]
      : []),
  ];
  if (!items.length) return null;
  return (
    <dl className="dh-today">
      {items.map((x) => (
        <div
          key={x.label}
          className={`${x.value ? "" : "is-zero"} ${x.todo && x.value ? "is-todo" : ""}`}
        >
          <dt>
            {x.to ? (
              <Link to={x.to as "/"} search={x.search as never}>
                {x.label}
              </Link>
            ) : (
              x.label
            )}
          </dt>
          <dd>
            <CountUp value={x.value} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/* ── Önümüzdeki 30 gece ── */
type StaysQuery = ReturnType<typeof useQuery<{ items: StayRow[]; total: number }>>;

function Nights({
  stays,
  today,
  nightly,
  villas,
}: {
  stays: StaysQuery;
  today: string;
  nightly: number[] | null;
  villas: Dashboard["villas"];
}) {
  const [at, setAt] = useState<number | null>(null);
  if (stays.isError) return <ErrorState error={stays.error} onRetry={() => void stays.refetch()} />;
  if (stays.isPending || !nightly) return <div className="skeleton" style={{ height: 190 }} />;
  const t = towers(nightly);
  const o = occupancy(stays.data.items, today, villas?.published ?? null);
  const say = (i: number) => {
    const n = nightly[i] ?? 0;
    const when = i === 0 ? "Bu gece" : longDate(addDaysIso(today, i)).replace(/ \d{4}$/, "");
    return `${when}: ${n ? `${n} villa dolu` : "dolu villa yok"}`;
  };
  return (
    <div className="dh-nights">
      <div className="dh-sky-wrap">
        <p className={`dh-sky-say ${at === null && o.nights ? "is-hint" : ""}`} aria-hidden>
          {at === null
            ? o.nights
              ? "Bir gecenin üstüne gelin"
              : "Bu 30 gecede onaylı konaklama yok"
            : say(at)}
        </p>
        <ol
          className="dh-sky"
          style={{ ["--floors" as string]: t.floors }}
          onPointerLeave={() => setAt(null)}
        >
          {nightly.map((_, i) => (
            <li key={i} style={{ ["--i" as string]: i }}>
              <Link
                to="/rezervasyonlar"
                search={
                  {
                    status: "confirmed",
                    from: addDaysIso(today, i),
                    to: addDaysIso(today, i + 1),
                  } as never
                }
                aria-label={say(i)}
                onPointerEnter={() => setAt(i)}
                onFocus={() => setAt(i)}
              >
                <span className="dh-tower">
                  <span style={{ height: `${((t.lit[i] ?? 0) / t.floors) * 100}%` }} />
                </span>
              </Link>
              {i % 7 === 0 ? (
                <span className="dh-day" aria-hidden>
                  {i === 0 ? "Bu gece" : shortDate(addDaysIso(today, i))}
                </span>
              ) : null}
            </li>
          ))}
        </ol>
        {t.perWindow > 1 ? <p className="dh-note">Bir pencere {t.perWindow} villadır.</p> : null}
        {stays.data.total > stays.data.items.length ? (
          <p className="dh-note">İlk {stays.data.items.length} rezervasyon üzerinden hesaplandı.</p>
        ) : null}
      </div>
      <dl className="dh-facts">
        {o.rate !== null ? (
          <div>
            <dt>Yaklaşık doluluk</dt>
            <dd>{percent(o.rate)}</dd>
          </div>
        ) : null}
        <div>
          <dt>Dolu gece</dt>
          <dd>{o.nights.toLocaleString("tr-TR")}</dd>
        </div>
        {villas ? (
          <div>
            <dt>Yayındaki villa</dt>
            <dd>
              <Link to="/villalar">{villas.published.toLocaleString("tr-TR")}</Link>
              {villas.draft ? <span>{villas.draft} taslak villa</span> : null}
            </dd>
          </div>
        ) : null}
      </dl>
    </div>
  );
}

/** %0 ile %1 arası "%0" diye yuvarlanıp yok sayılmaz. */
function percent(rate: number) {
  const p = rate * 100;
  return p > 0 && p < 1 ? "%1'den az" : `%${Math.round(p)}`;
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
  if (stays.isPending) return <div className="skeleton" style={{ height: 180 }} />;
  if (stays.isError) return <ErrorState error={stays.error} onRetry={() => void stays.refetch()} />;
  const m = upcomingMovements(stays.data.items, today, 14);
  const list = tab === "arrival" ? m.arrivals : m.departures;
  return (
    <>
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
        <p className="dh-empty">
          <b>
            {tab === "arrival" ? "Önümüzdeki 14 günde giriş yok" : "Önümüzdeki 14 günde çıkış yok"}
          </b>
          Onaylanan rezervasyonlar burada tarih sırasıyla görünür.
        </p>
      ) : (
        <ul
          className="dh-lines"
          role="tabpanel"
          aria-label={tab === "arrival" ? "Girişler" : "Çıkışlar"}
        >
          {list.slice(0, 6).map((mv: Movement) => (
            <li key={`${mv.kind}-${mv.stay.id}`}>
              <Link to="/rezervasyonlar/$id" params={{ id: mv.stay.id }}>
                <span className="dh-date">{shortDate(mv.date)}</span>
                <span className="dh-who">
                  <b>{mv.stay.guestName}</b>
                  <span>
                    {villaName(mv.stay.villaId)}, {mv.stay.nights} gece
                    {mv.stay.guests ? `, ${mv.stay.guests} kişi` : ""}
                  </span>
                </span>
                <span className={`dh-when ${mv.date === today ? "is-now" : ""}`}>
                  {relativeDay(mv.date, today)}
                </span>
              </Link>
            </li>
          ))}
          {list.length > 6 ? (
            <li className="dh-more-row">
              <MoreLink
                to="/rezervasyonlar"
                search={{ status: "confirmed", from: today, to: addDaysIso(today, 14) }}
              >
                {list.length - 6} kayıt daha
              </MoreLink>
            </li>
          ) : null}
        </ul>
      )}
    </>
  );
}

/* ── Finans (son 30 gün) ── */
function Finance({ d }: { d: NonNullable<Dashboard["finance"]> }) {
  return (
    <dl className="dh-fin">
      <div className="is-main">
        <dt>Onaylı satış</dt>
        <dd>
          <CountUp
            value={d.totalSalesMinor} // Sayaç akarken kuruş görünmesin; son değer tamdır.
            format={(n) =>
              formatMoneyShort(n === d.totalSalesMinor ? n : Math.round(n / 100) * 100)
            }
          />
        </dd>
      </div>
      <div>
        <dt>Onaylı komisyon</dt>
        <dd>{formatMoneyShort(d.totalCommissionMinor)}</dd>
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

/* ── Son rezervasyonlar ── */
function StatusLine({
  results,
}: {
  results: { data?: { total: number } | undefined; isPending: boolean; isError: boolean }[];
}) {
  if (results.some((r) => r.isPending || r.isError)) return null;
  const counts = STATUSES.map((s, i) => ({ s, n: results[i]?.data?.total ?? 0 }));
  if (counts.every((c) => c.n === 0)) return null;
  return (
    <ul className="dh-status" aria-label="Rezervasyon durumları">
      {counts.map(({ s, n }) => (
        <li key={s} className={`is-${s}`}>
          <Link to="/rezervasyonlar" search={{ status: s } as never}>
            {RESERVATION_STATUS[s]?.label} <b>{n.toLocaleString("tr-TR")}</b>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Recent({ rows }: { rows: NonNullable<Dashboard["reservations"]>["recent"] }) {
  if (!rows.length)
    return (
      <p className="dh-empty">
        <b>Henüz rezervasyon yok</b>
        Web sitesinden gelen talepler ve panelden oluşturulan rezervasyonlar burada listelenir.
      </p>
    );
  return (
    <ul className="dh-lines dh-recent">
      {rows.map((r) => (
        <li key={r.id}>
          <Link to="/rezervasyonlar/$id" params={{ id: r.id }}>
            <span className="dh-who">
              <b>{r.guestName}</b>
              <span>{r.code}</span>
            </span>
            <span className="dh-span">
              {shortDate(r.checkIn)} – {shortDate(r.checkOut)} {r.checkOut.slice(0, 4)}
            </span>
            <span className={`dh-state is-${r.status}`}>{RESERVATION_STATUS[r.status]?.label}</span>
            <span className="dh-sum">{formatMoneyShort(r.totalMinor)}</span>
          </Link>
        </li>
      ))}
    </ul>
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
                {e.entityTitle ? (
                  <span className="feed-entity">
                    {" · "}
                    {e.entityType === "villas" && e.entityId ? (
                      <Link to="/villalar/$id" params={{ id: e.entityId }}>
                        {e.entityTitle}
                      </Link>
                    ) : (
                      e.entityTitle
                    )}
                  </span>
                ) : null}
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

function DashSkeleton() {
  return (
    <div className="dh" aria-busy="true" aria-label="Panel yükleniyor">
      <span className="dh-hero is-loading" />
      <span className="skeleton" style={{ height: 120, borderRadius: 28 }} />
      <span className="skeleton" style={{ height: 340, borderRadius: 28 }} />
    </div>
  );
}
