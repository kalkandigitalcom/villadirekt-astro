import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { QueryView } from "../components/states.tsx";
import { Icons, Kpi } from "../features/dashboard/widgets.tsx";
import {
  FINANCE_RANGES,
  rangeLabel,
  type FinanceKpis,
  type FinanceRange,
} from "../features/finance/kpis.ts";
import { get, qs } from "../lib/api.ts";
import { formatMoney } from "../lib/format.ts";

export const Route = createFileRoute("/_app/finans")({
  validateSearch: z.object({ range: z.enum(["7d", "30d", "1y", "all"]).optional() }),
  component: guarded(["finance.view"], FinancePage),
});

/**
 * Finans (eski sistemle aynı): bekleyen + onaylı rezervasyonlar, OLUŞTURULMA tarihine göre aralık
 * (7 gün / 30 gün / 1 yıl / tümü). Satış ve komisyon yalnız onaylılardan; hesap domain'de (`financeKpis`).
 */
function FinancePage() {
  const navigate = Route.useNavigate();
  const range: FinanceRange = Route.useSearch().range ?? "30d";
  const q = useQuery({
    queryKey: ["reports", "finance", range],
    queryFn: () => get<FinanceKpis>(`/reports/finance${qs({ range })}`),
  });
  return (
    <RequirePermission perms={["finance.view"]}>
      <PageHeader
        title="Finans ve komisyon"
        subtitle="Bekleyen ve onaylı rezervasyonlar, oluşturulma tarihine göre. Satış ve komisyon yalnız onaylılardan. Tutarlar TL."
      />
      <section className="card fin-filter" aria-label="Rapor aralığı">
        <div className="fin-presets" role="group" aria-label="Aralık">
          {FINANCE_RANGES.map((r) => (
            <button
              key={r.value}
              type="button"
              aria-pressed={r.value === range}
              onClick={() => void navigate({ search: { range: r.value } })}
            >
              {r.label}
            </button>
          ))}
        </div>
      </section>
      <QueryView query={q}>
        {(d) => (
          <div className="stack fin">
            <p className="muted fin-range">{rangeLabel(d.range)}</p>
            <div className="kpi-row" data-count="4">
              <Kpi
                label="Onaylı satış"
                value={d.totalSalesMinor}
                format={formatMoney}
                accent="blue"
                icon={Icons.money}
                sub="Onaylı rezervasyonların toplam tutarı"
              />
              <Kpi
                label="Onaylı komisyon"
                value={d.totalCommissionMinor}
                format={formatMoney}
                accent="orange"
                icon={Icons.chart}
                sub="Toplam × villanın komisyon oranı"
                delay={60}
              />
              <Kpi
                label="Onaylı rezervasyon"
                value={d.confirmedCount}
                accent="teal"
                icon={Icons.calendar}
                to="/rezervasyonlar"
                search={{ status: "confirmed" }}
                sub="Adet"
                delay={120}
              />
              <Kpi
                label="Bekleyen rezervasyon"
                value={d.pendingCount}
                accent="violet"
                icon={Icons.clock}
                to="/rezervasyonlar"
                search={{ status: "pending" }}
                sub="Onay bekleyen talepler"
                delay={180}
              />
            </div>
          </div>
        )}
      </QueryView>
    </RequirePermission>
  );
}
