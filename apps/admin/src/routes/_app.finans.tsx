import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { Icon } from "../components/icon.tsx";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { QueryView } from "../components/states.tsx";
import { CountUp } from "../features/dashboard/widgets.tsx";
import {
  chartBars,
  FINANCE_RANGES,
  niceMax,
  rangeLabel,
  type FinanceRange,
  type FinanceReport,
} from "../features/finance/kpis.ts";
import { useVillaCovers } from "../features/reservations/villa-search.tsx";
import { get, qs } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatMoney, formatMoneyShort } from "../lib/format.ts";
import "../settings.css";
import "../finance.css";

export const Route = createFileRoute("/_app/finans")({
  validateSearch: z.object({
    range: z.enum(["7d", "30d", "1y", "all"]).optional().catch(undefined),
  }),
  component: guarded(["finance.view"], FinancePage),
});

/** Büyük tutarlar tam liraya yuvarlanır; kuruşlusu üzerine gelince ve listede okunur. */
const lira = (minor: number) => formatMoneyShort(Math.round(minor / 100) * 100);

/**
 * Finans: bekleyen + onaylı rezervasyonlar, OLUŞTURULMA tarihine göre aralık (7 gün / 30 gün / 1 yıl / tümü).
 * Satış ve komisyon yalnız onaylılardan; hesap domain'de (`financeKpis`, `financeTimeline`, `financeByVilla`).
 */
function FinancePage() {
  const navigate = Route.useNavigate();
  const range: FinanceRange = Route.useSearch().range ?? "30d";
  const q = useQuery({
    queryKey: ["reports", "finance", range],
    queryFn: () => get<FinanceReport>(`/reports/finance${qs({ range })}`),
    placeholderData: keepPreviousData,
  });
  return (
    <RequirePermission perms={["finance.view"]}>
      <PageHeader
        title="Finans ve komisyon"
        subtitle="Onayladığınız rezervasyonların satışı ve size kalan komisyon."
      />
      <div className="fn">
        <div className="st-seg fn-range" role="group" aria-label="Aralık">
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
        <QueryView query={q}>
          {(d) => (
            <div className={`fn-body ${q.isPlaceholderData ? "is-refreshing" : ""}`}>
              <Summary d={d} />
              <Counts d={d} />
              <Villas d={d} />
            </div>
          )}
        </QueryView>
      </div>
    </RequirePermission>
  );
}

function Summary({ d }: { d: FinanceReport }) {
  return (
    <section className="fn-main" aria-label={rangeLabel(d.range)}>
      <h2>{rangeLabel(d.range)}</h2>
      <dl className="fn-totals">
        <div className="is-commission">
          <dt>
            <i aria-hidden /> Komisyonunuz
          </dt>
          <dd>
            <CountUp value={d.totalCommissionMinor} format={lira} />
          </dd>
          <Change now={d.totalCommissionMinor} before={d.previous?.totalCommissionMinor} d={d} />
        </div>
        <div>
          <dt>
            <i aria-hidden /> Toplam satış
          </dt>
          <dd>
            <CountUp value={d.totalSalesMinor} format={lira} />
          </dd>
          <Change now={d.totalSalesMinor} before={d.previous?.totalSalesMinor} d={d} />
        </div>
      </dl>
      {d.confirmedCount ? (
        <Chart d={d} />
      ) : (
        <p className="fn-none">
          Bu dönemde onaylanan rezervasyon yok. Rezervasyon onayladıkça satış ve komisyon burada
          görünür.
        </p>
      )}
    </section>
  );
}

/** Bir önceki eşit döneme göre fark (karşılaştıracak kayıt yoksa yazılmaz). */
function Change({ now, before, d }: { now: number; before: number | undefined; d: FinanceReport }) {
  if (!before) return null;
  const pct = Math.round(((now - before) / before) * 100);
  const prev = { "7d": "önceki 7 güne", "30d": "önceki 30 güne", "1y": "önceki yıla", all: "" }[
    d.range
  ];
  return (
    <p className={pct > 0 ? "is-up" : pct < 0 ? "is-down" : ""}>
      {pct ? <Icon name={pct > 0 ? "arrow-up" : "arrow-down"} size={16} /> : null}
      {pct ? `${prev} göre %${Math.abs(pct)} ${pct > 0 ? "fazla" : "az"}` : `${prev} göre aynı`}
    </p>
  );
}

const DATE = (key: string, long: boolean) => {
  if (key.length === 4) return key;
  const d = new Date(`${key.length === 7 ? `${key}-01` : key}T00:00:00Z`);
  return d.toLocaleDateString("tr-TR", {
    timeZone: "UTC",
    month: long ? "long" : "short",
    ...(key.length === 10 ? { day: "numeric" } : long ? { year: "numeric" } : {}),
  });
};
const axis = (minor: number) => {
  const tl = minor / 100;
  if (tl >= 1_000_000) return `${(tl / 1_000_000).toLocaleString("tr-TR")} milyon`;
  if (tl >= 1000) return `${(tl / 1000).toLocaleString("tr-TR")} bin`;
  return tl.toLocaleString("tr-TR");
};

/** Satış sütunları; alt koyu bölüm satışın içindeki komisyon. Üzerine gelince ya da odaklanınca değerler okunur. */
function Chart({ d }: { d: FinanceReport }) {
  const bars = chartBars(d.timeline);
  const [at, setAt] = useState<number | null>(null);
  const top = niceMax(Math.max(...bars.map((b) => b.salesMinor)));
  const h = (v: number) => (top ? `${(v / top) * 100}%` : "0%");
  const step = Math.ceil(bars.length / 8);
  const on = at === null ? null : bars[at];
  return (
    <div className="fn-chart">
      <div className="fn-plot" onMouseLeave={() => setAt(null)}>
        <div className="fn-grid" aria-hidden>
          {[1, 0.5, 0].map((k) => (
            <span key={k} style={{ bottom: `${k * 100}%` }}>
              <em>{axis(top * k)}</em>
            </span>
          ))}
        </div>
        <ul className="fn-bars" aria-label="Dönemlere göre satış ve komisyon">
          {bars.map((b, i) => (
            <li
              key={b.key}
              tabIndex={0}
              className={at === i ? "is-on" : ""}
              aria-label={`${DATE(b.key, true)}: satış ${formatMoney(b.salesMinor)}, komisyon ${formatMoney(b.commissionMinor)}, ${b.count} rezervasyon`}
              onMouseEnter={() => setAt(i)}
              onClick={() => setAt(i)}
              onFocus={() => setAt(i)}
              onBlur={() => setAt(null)}
            >
              <span className="fn-bar" style={{ height: h(b.salesMinor) }}>
                <b
                  style={{
                    height: b.salesMinor ? `${(b.commissionMinor / b.salesMinor) * 100}%` : 0,
                  }}
                />
              </span>
              {i % step === 0 ? (
                <small aria-hidden className={(i / step) % 2 ? "is-alt" : ""}>
                  {DATE(b.key, false)}
                </small>
              ) : null}
            </li>
          ))}
        </ul>
        {on && at !== null ? (
          <div
            className="fn-tip"
            aria-hidden
            style={
              at < bars.length / 2
                ? { left: `calc(${((at + 1) / bars.length) * 100}% + 6px)` }
                : { right: `calc(${(1 - at / bars.length) * 100}% + 6px)` }
            }
          >
            <strong>{DATE(on.key, true)}</strong>
            {on.count ? (
              <>
                <span>
                  Satış <b>{formatMoneyShort(on.salesMinor)}</b>
                </span>
                <span>
                  Komisyon <b>{formatMoneyShort(on.commissionMinor)}</b>
                </span>
                <span>
                  Rezervasyon <b>{on.count}</b>
                </span>
              </>
            ) : (
              <span>Onaylanan rezervasyon yok</span>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Counts({ d }: { d: FinanceReport }) {
  const can = useCan()("reservations.view");
  const items = [
    {
      status: "confirmed",
      icon: "check",
      n: d.confirmedCount,
      text: "onaylı rezervasyon",
      note: d.confirmedCount
        ? `Ortalama ${lira(d.totalSalesMinor / d.confirmedCount)}`
        : "Bu dönemde yok",
    },
    {
      status: "pending",
      icon: "clock",
      n: d.pendingCount,
      text: "onay bekleyen talep",
      note: d.pendingCount
        ? `Hepsi onaylanırsa ${lira(d.pendingSalesMinor)} satış`
        : "Bekleyen yok",
    },
  ] as const;
  return (
    <div className="fn-counts">
      {items.map((x) => {
        const body = (
          <>
            <span className="fn-ico" aria-hidden>
              <Icon name={x.icon} size={22} />
            </span>
            <span>
              <strong>
                {x.n} {x.text}
              </strong>
              <small>{x.note}</small>
            </span>
            {can ? <Icon name="chevron-right" size={20} /> : null}
          </>
        );
        return can ? (
          <Link
            key={x.status}
            to="/rezervasyonlar"
            search={{ status: x.status }}
            className={`is-${x.status}`}
          >
            {body}
          </Link>
        ) : (
          <div key={x.status} className={`is-${x.status}`}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

const SHOWN = 8;
/** Hangi villa ne kazandırdı: komisyona göre sıralı. */
function Villas({ d }: { d: FinanceReport }) {
  const can = useCan();
  const covers = useVillaCovers(can("villas.view") && d.villas.length > 0);
  const [all, setAll] = useState(false);
  if (!d.villas.length) return null;
  const top = Math.max(...d.villas.map((v) => v.commissionMinor), 1);
  return (
    <section className="fn-villas" aria-labelledby="fn-villas-h">
      <h2 id="fn-villas-h">Villalara göre kazanç</h2>
      <ol>
        {(all ? d.villas : d.villas.slice(0, SHOWN)).map((v) => {
          const url = covers.get(v.villaId);
          const name = v.title ?? "Villa";
          return (
            <li key={v.villaId}>
              {url ? (
                <img src={url} alt="" loading="lazy" />
              ) : (
                <span className="fn-noimg" aria-hidden>
                  <Icon name="home" size={22} />
                </span>
              )}
              <div className="fn-v">
                <h3>
                  {can("reservations.view") ? (
                    <Link
                      to="/rezervasyonlar"
                      search={{ villaId: v.villaId, status: "confirmed" }}
                      title={`${name} rezervasyonları`}
                    >
                      {name}
                    </Link>
                  ) : (
                    name
                  )}
                </h3>
                <p>{v.count} rezervasyon</p>
                <i aria-hidden>
                  <b style={{ width: `${(v.commissionMinor / top) * 100}%` }} />
                </i>
              </div>
              <dl>
                <div>
                  <dt>Komisyon</dt>
                  <dd>{formatMoneyShort(v.commissionMinor)}</dd>
                </div>
                <div>
                  <dt>Satış</dt>
                  <dd>{formatMoneyShort(v.salesMinor)}</dd>
                </div>
              </dl>
            </li>
          );
        })}
      </ol>
      {d.villas.length > SHOWN ? (
        <button type="button" className="fn-more" onClick={() => setAll(!all)}>
          {all ? "Daha az göster" : `Bütün villaları göster (${d.villas.length})`}
        </button>
      ) : null}
    </section>
  );
}
