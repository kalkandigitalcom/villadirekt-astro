import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Badge, Card } from "../components/ui.tsx";
import { get } from "../lib/api.ts";
import { formatDate, formatMoney, RESERVATION_STATUS } from "../lib/format.ts";

export const Route = createFileRoute("/_app/")({
  component: guarded(["dashboard.view"], DashboardPage),
});

interface Dashboard {
  today: string;
  reservations: {
    pending: number;
    expiringWithin12h: number;
    arrivalsToday: number;
    departuresToday: number;
    arrivalsNext7Days: number;
    recent: {
      id: string;
      code: string;
      status: string;
      guestName: string;
      checkIn: string;
      checkOut: string;
      totalMinor: number;
      source: string;
    }[];
  } | null;
  finance: {
    month: string;
    grossMinor: number;
    commissionMinor: number;
    collectedMinor: number;
    outstandingUpcomingMinor: number;
    reservations: number;
  } | null;
  system: {
    mailFailedPermanently: number;
    mailQueued: number;
    jobsFailing: number;
    lastJobRunAt: string | null;
  } | null;
  compliance: { licensesNeedingReview: number } | null;
  inquiries: { pendingOffers: number; unreadMessages: number } | null;
  villas: { published: number; draft: number } | null;
}

function Stat({
  label,
  value,
  to,
  tone,
}: {
  label: string;
  value: string | number;
  to?: string | undefined;
  tone?: "danger" | "warning" | undefined;
}) {
  const body = (
    <div className="card-body">
      <div className="stat-value" style={tone ? { color: `var(--${tone})` } : undefined}>
        {value}
      </div>
      <div className="stat-label">{label}</div>
    </div>
  );
  return to ? (
    <Link to={to} className="card stat">
      {body}
    </Link>
  ) : (
    <div className="card stat">{body}</div>
  );
}

function DashboardPage() {
  const q = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => get<Dashboard>("/reports/dashboard"),
    refetchInterval: 60_000,
  });
  return (
    <RequirePermission perms={["dashboard.view"]}>
      <PageHeader
        title="Panel"
        subtitle={q.data ? `Bugün: ${formatDate(q.data.today)}` : undefined}
      />
      <QueryView query={q}>
        {(d) => (
          <div className="stack">
            {d.reservations ? (
              <div className="grid grid-4">
                <Stat
                  label="Bekleyen talep"
                  value={d.reservations.pending}
                  to="/rezervasyonlar?status=pending"
                  tone={d.reservations.pending ? "warning" : undefined}
                />
                <Stat
                  label="12 saatte süresi dolacak"
                  value={d.reservations.expiringWithin12h}
                  to="/rezervasyonlar?status=pending"
                  tone={d.reservations.expiringWithin12h ? "danger" : undefined}
                />
                <Stat
                  label="Bugün giriş / çıkış"
                  value={`${d.reservations.arrivalsToday} / ${d.reservations.departuresToday}`}
                />
                <Stat label="7 gün içinde giriş" value={d.reservations.arrivalsNext7Days} />
              </div>
            ) : null}
            {d.finance ? (
              <div className="grid grid-4">
                <Stat
                  label={`Brüt ciro (${d.finance.month})`}
                  value={formatMoney(d.finance.grossMinor)}
                  to="/finans"
                />
                <Stat label="Komisyon (bu ay)" value={formatMoney(d.finance.commissionMinor)} />
                <Stat label="Tahsil edilen (bu ay)" value={formatMoney(d.finance.collectedMinor)} />
                <Stat
                  label="Gelecek konaklamalarda açık bakiye"
                  value={formatMoney(d.finance.outstandingUpcomingMinor)}
                />
              </div>
            ) : null}
            <div className="grid grid-4">
              {d.inquiries ? (
                <Stat
                  label="Yeni teklif talebi"
                  value={d.inquiries.pendingOffers}
                  to="/teklif-talepleri"
                />
              ) : null}
              {d.inquiries ? (
                <Stat label="Okunmamış mesaj" value={d.inquiries.unreadMessages} to="/mesajlar" />
              ) : null}
              {d.villas ? (
                <Stat
                  label="Yayında / taslak villa"
                  value={`${d.villas.published} / ${d.villas.draft}`}
                  to="/villalar"
                />
              ) : null}
              {d.compliance ? (
                <Stat
                  label="KTB incelemesi gereken"
                  value={d.compliance.licensesNeedingReview}
                  to="/entegrasyonlar"
                  tone={d.compliance.licensesNeedingReview ? "warning" : undefined}
                />
              ) : null}
              {d.system ? (
                <Stat
                  label="Kalıcı hatalı e-posta"
                  value={d.system.mailFailedPermanently}
                  to="/sistem"
                  tone={d.system.mailFailedPermanently ? "danger" : undefined}
                />
              ) : null}
              {d.system ? (
                <Stat
                  label="Hata veren görev"
                  value={d.system.jobsFailing}
                  to="/sistem"
                  tone={d.system.jobsFailing ? "danger" : undefined}
                />
              ) : null}
            </div>
            {d.reservations ? (
              <Card title="Son rezervasyonlar" actions={<Link to="/rezervasyonlar">Tümü</Link>}>
                {d.reservations.recent.length === 0 ? (
                  <EmptyState title="Henüz rezervasyon yok" />
                ) : (
                  <DataTable
                    rows={d.reservations.recent}
                    rowKey={(r) => r.id}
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
                )}
              </Card>
            ) : null}
          </div>
        )}
      </QueryView>
    </RequirePermission>
  );
}
