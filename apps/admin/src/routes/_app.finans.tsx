import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Badge, Button, Card, SelectField, TextField } from "../components/ui.tsx";
import { useToast } from "../components/toast.tsx";
import { useVillaOptions, villaLabel } from "../features/reservations/hooks.ts";
import { download, errorMessage, get, qs } from "../lib/api.ts";
import { formatDate, formatMoney, RESERVATION_STATUS } from "../lib/format.ts";

const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const Route = createFileRoute("/_app/finans")({
  validateSearch: z.object({
    from: iso.optional(),
    to: iso.optional(),
    villaId: z.string().optional(),
  }),
  component: guarded(["finance.view"], FinancePage),
});

interface Totals {
  reservations: number;
  nights: number;
  grossMinor: number;
  commissionMinor: number;
  ownerShareMinor: number;
  collectedMinor: number;
  outstandingMinor: number;
  overpaidMinor: number;
  cancelledRetainedMinor: number;
  depositHeldMinor: number;
}
interface Report {
  from: string;
  to: string;
  totals: Totals;
  byMonth: (Totals & { month: string })[];
  byVilla: (Totals & { villaId: string; villaTitle?: string | null; ownerName?: string | null })[];
  reservations: {
    id: string;
    code: string;
    villaTitle: string | null;
    status: string;
    checkIn: string;
    checkOut: string;
    nights: number;
    totalMinor: number;
    paidMinor: number;
    commissionMinor: number | null;
    commissionRateBp: number | null;
  }[];
}

function yearStart() {
  return `${new Date().getFullYear()}-01-01`;
}
function yearEnd() {
  return `${new Date().getFullYear()}-12-31`;
}

/** Finans ve komisyon raporu. Tüm hesap domain'de (`financeReport`); ekran yalnız gösterir. Misafir kişisel verisi içermez. */
function FinancePage() {
  const navigate = Route.useNavigate();
  const search = Route.useSearch();
  const from = search.from ?? yearStart();
  const to = search.to ?? yearEnd();
  const [draft, setDraft] = useState({ from, to, villaId: search.villaId ?? "" });
  const villas = useVillaOptions();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const params = { from, to, villaId: search.villaId };
  const q = useQuery({
    queryKey: ["reports", "finance", params],
    queryFn: () => get<Report>(`/reports/finance${qs(params)}`),
  });
  const apply = () =>
    void navigate({
      search: {
        from: draft.from,
        to: draft.to,
        ...(draft.villaId ? { villaId: draft.villaId } : {}),
      },
    });
  const csv = async () => {
    setBusy(true);
    try {
      await download(`/reports/finance.csv${qs(params)}`, `finans-${from}-${to}.csv`);
    } catch (e) {
      toast("error", errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <RequirePermission perms={["finance.view"]}>
      <PageHeader
        title="Finans ve komisyon"
        subtitle="Giriş tarihi aralığa düşen onaylı, iptal ve reddedilmiş rezervasyonlar. Tutarlar TL."
        actions={
          <Button onClick={() => void csv()} busy={busy}>
            CSV indir
          </Button>
        }
      />
      <Card>
        <form className="grid grid-4" onSubmit={(e) => (e.preventDefault(), apply())}>
          <TextField
            label="Başlangıç"
            type="date"
            value={draft.from}
            onChange={(e) => setDraft({ ...draft, from: e.target.value })}
          />
          <TextField
            label="Bitiş"
            type="date"
            value={draft.to}
            onChange={(e) => setDraft({ ...draft, to: e.target.value })}
          />
          <SelectField
            label="Villa"
            value={draft.villaId}
            onChange={(e) => setDraft({ ...draft, villaId: e.target.value })}
            options={[
              { value: "", label: "Tümü" },
              ...(villas.data ?? []).map((v) => ({ value: v.id, label: villaLabel(v) })),
            ]}
          />
          <div className="form-actions" style={{ alignSelf: "end" }}>
            <Button type="submit" variant="primary">
              Uygula
            </Button>
          </div>
        </form>
      </Card>
      <QueryView
        query={q}
        isEmpty={(d) => d.reservations.length === 0}
        empty={
          <EmptyState title="Bu aralıkta finansal kayıt yok">
            Tarih aralığını genişletmeyi deneyin.
          </EmptyState>
        }
      >
        {(d) => (
          <div className="stack">
            <div className="grid grid-4">
              <Stat
                label="Brüt ciro"
                value={formatMoney(d.totals.grossMinor)}
                hint={`${d.totals.reservations} rezervasyon · ${d.totals.nights} gece`}
              />
              <Stat label="Komisyon" value={formatMoney(d.totals.commissionMinor)} />
              <Stat label="Mülk sahibi payı" value={formatMoney(d.totals.ownerShareMinor)} />
              <Stat label="Tahsil edilen" value={formatMoney(d.totals.collectedMinor)} />
              <Stat
                label="Açık bakiye"
                value={formatMoney(d.totals.outstandingMinor)}
                tone={d.totals.outstandingMinor > 0 ? "warning" : undefined}
              />
              <Stat
                label="Fazla ödeme (iade bekleyen)"
                value={formatMoney(d.totals.overpaidMinor)}
                tone={d.totals.overpaidMinor > 0 ? "danger" : undefined}
              />
              <Stat label="İptalde kalan" value={formatMoney(d.totals.cancelledRetainedMinor)} />
              <Stat label="Elde tutulan depozito" value={formatMoney(d.totals.depositHeldMinor)} />
            </div>
            <Card title="Aylık">
              <DataTable
                rows={d.byMonth}
                rowKey={(m) => m.month}
                columns={[
                  { key: "m", header: "Ay", render: (m) => m.month },
                  { key: "n", header: "Rez.", align: "right", render: (m) => m.reservations },
                  {
                    key: "g",
                    header: "Brüt",
                    align: "right",
                    render: (m) => formatMoney(m.grossMinor),
                  },
                  {
                    key: "c",
                    header: "Komisyon",
                    align: "right",
                    render: (m) => formatMoney(m.commissionMinor),
                  },
                  {
                    key: "o",
                    header: "Sahip payı",
                    align: "right",
                    render: (m) => formatMoney(m.ownerShareMinor),
                    hideOnMobile: true,
                  },
                  {
                    key: "p",
                    header: "Tahsilat",
                    align: "right",
                    render: (m) => formatMoney(m.collectedMinor),
                  },
                  {
                    key: "b",
                    header: "Açık",
                    align: "right",
                    render: (m) => formatMoney(m.outstandingMinor),
                  },
                ]}
              />
            </Card>
            <Card title="Villa bazında">
              <DataTable
                rows={[...d.byVilla].sort((a, b) => b.grossMinor - a.grossMinor)}
                rowKey={(v) => v.villaId}
                columns={[
                  { key: "v", header: "Villa", render: (v) => v.villaTitle ?? "—" },
                  {
                    key: "s",
                    header: "Mülk sahibi",
                    render: (v) => v.ownerName ?? "—",
                    hideOnMobile: true,
                  },
                  { key: "n", header: "Rez.", align: "right", render: (v) => v.reservations },
                  {
                    key: "g",
                    header: "Brüt",
                    align: "right",
                    render: (v) => formatMoney(v.grossMinor),
                  },
                  {
                    key: "c",
                    header: "Komisyon",
                    align: "right",
                    render: (v) => formatMoney(v.commissionMinor),
                  },
                  {
                    key: "o",
                    header: "Sahip payı",
                    align: "right",
                    render: (v) => formatMoney(v.ownerShareMinor),
                  },
                ]}
              />
            </Card>
            <Card title="Rezervasyonlar">
              <DataTable
                rows={d.reservations}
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
                  { key: "v", header: "Villa", render: (r) => r.villaTitle ?? "—" },
                  {
                    key: "d",
                    header: "Tarih",
                    render: (r) => `${formatDate(r.checkIn)} – ${formatDate(r.checkOut)}`,
                  },
                  {
                    key: "s",
                    header: "Durum",
                    render: (r) => (
                      <Badge tone={RESERVATION_STATUS[r.status]?.tone}>
                        {RESERVATION_STATUS[r.status]?.label ?? r.status}
                      </Badge>
                    ),
                  },
                  {
                    key: "t",
                    header: "Toplam",
                    align: "right",
                    render: (r) => formatMoney(r.totalMinor),
                  },
                  {
                    key: "p",
                    header: "Ödenen",
                    align: "right",
                    render: (r) => formatMoney(r.paidMinor),
                    hideOnMobile: true,
                  },
                  {
                    key: "c",
                    header: "Komisyon",
                    align: "right",
                    render: (r) =>
                      `${formatMoney(r.commissionMinor)}${r.commissionRateBp !== null ? ` (%${(r.commissionRateBp / 100).toLocaleString("tr-TR")})` : ""}`,
                  },
                ]}
              />
            </Card>
          </div>
        )}
      </QueryView>
    </RequirePermission>
  );
}

function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string | undefined;
  tone?: "warning" | "danger" | undefined;
}) {
  return (
    <div className="card stat">
      <div className="card-body">
        <div className="stat-value" style={tone ? { color: `var(--${tone})` } : undefined}>
          {value}
        </div>
        <div className="stat-label">{label}</div>
        {hint ? <div className="muted">{hint}</div> : null}
      </div>
    </div>
  );
}
