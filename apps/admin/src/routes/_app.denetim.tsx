import { useInfiniteQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, ErrorState, LoadingState } from "../components/states.tsx";
import { Drawer } from "../components/drawer.tsx";
import { FilterChips, SearchBox } from "../components/filters.tsx";
import { Button } from "../components/ui.tsx";
import { activity } from "../features/dashboard/data.ts";
import { get, qs } from "../lib/api.ts";
import { formatDateTime } from "../lib/format.ts";

const Search = z.object({
  action: z.string().optional(),
  entityType: z.string().optional(),
  entityId: z.string().optional(),
});
export const Route = createFileRoute("/_app/denetim")({
  validateSearch: Search,
  component: guarded(["audit.view"], AuditPage),
});

interface AuditEvent {
  id: string;
  createdAt: string;
  actorEmail: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  entityTitle: string | null;
  changedFields: string[] | null;
  before: unknown;
  after: unknown;
  ip: string | null;
}

/** Ekleme-yalnız denetim kaydı. Sayfalama zaman imleciyle (`before`). */
function AuditPage() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const [detail, setDetail] = useState<AuditEvent | null>(null);
  const q = useInfiniteQuery({
    queryKey: ["audit", s],
    queryFn: ({ pageParam }) =>
      get<AuditEvent[]>(`/audit-events${qs({ ...s, before: pageParam, limit: 50 })}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.length === 50 ? last.at(-1)?.createdAt : undefined),
  });
  const rows = q.data?.pages.flat() ?? [];
  return (
    <RequirePermission perms={["audit.view"]}>
      <PageHeader
        title="Denetim kaydı"
        subtitle="Kim, ne zaman, neyi değiştirdi. Kayıtlar değiştirilemez."
      />
      <div className="list-toolbar" role="search">
        <div className="audit-quick" role="group" aria-label="Hızlı filtre">
          {QUICK.map(([prefix, label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={(s.action ?? "") === prefix}
              onClick={() => void navigate({ search: { ...s, action: prefix || undefined } })}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="filters list-filters audit-filters">
          <SearchBox
            label="İşlem"
            placeholder="İşlem, ör. reservation."
            value={s.action ?? ""}
            onCommit={(action) => void navigate({ search: { ...s, action } })}
          />
          <SearchBox
            label="Kayıt türü"
            placeholder="Kayıt türü, ör. reservations"
            value={s.entityType ?? ""}
            onCommit={(entityType) => void navigate({ search: { ...s, entityType } })}
          />
          <SearchBox
            label="Kayıt kimliği"
            placeholder="Kayıt kimliği"
            value={s.entityId ?? ""}
            onCommit={(entityId) => void navigate({ search: { ...s, entityId } })}
          />
        </div>
        <FilterChips
          chips={[
            s.action
              ? {
                  key: "a",
                  label: `İşlem: ${s.action}`,
                  onRemove: () => void navigate({ search: { ...s, action: undefined } }),
                }
              : null,
            s.entityType
              ? {
                  key: "t",
                  label: `Tür: ${s.entityType}`,
                  onRemove: () => void navigate({ search: { ...s, entityType: undefined } }),
                }
              : null,
            s.entityId
              ? {
                  key: "i",
                  label: `Kimlik: ${s.entityId.slice(0, 8)}`,
                  onRemove: () => void navigate({ search: { ...s, entityId: undefined } }),
                }
              : null,
          ].filter((c) => c !== null)}
          onClearAll={() => void navigate({ search: {} })}
        />
      </div>
      {q.isPending ? (
        <LoadingState />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title="Kayıt yok">
          {s.action || s.entityType || s.entityId ? "Filtreleri değiştirmeyi deneyin." : null}
        </EmptyState>
      ) : (
        <>
          <p className="muted list-count">
            {rows.length} kayıt{q.hasNextPage ? " (daha fazlası var)" : ""}
          </p>
          <ol className="audit-days">
            {byDay(rows).map(([day, list]) => (
              <li key={day}>
                <h2 className="audit-day">{dayTitle(day)}</h2>
                <ol className="audit-list">
                  {list.map((e) => {
                    const a = activity(e);
                    return (
                      <li key={e.id}>
                        <button type="button" className="audit-row" onClick={() => setDetail(e)}>
                          <span className={`audit-dot tone-${a.tone}`} aria-hidden />
                          <span className="audit-main">
                            <span className="audit-label">{a.label}</span>
                            <span className="audit-meta">
                              <span className="code">{e.action}</span>
                              <span>{entityOf(e)}</span>
                              {e.changedFields?.length ? (
                                <span>{e.changedFields.length} alan</span>
                              ) : null}
                            </span>
                          </span>
                          <span className="audit-side">
                            <span className="audit-who">{e.actorEmail ?? "sistem"}</span>
                            <time dateTime={e.createdAt}>{timeOf(e.createdAt)}</time>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </li>
            ))}
          </ol>
          {q.hasNextPage ? (
            <div className="pagination">
              <Button busy={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
                Daha fazla
              </Button>
            </div>
          ) : null}
        </>
      )}
      <Drawer
        open={detail !== null}
        wide
        title={detail ? activity(detail).label : ""}
        subtitle={detail ? <span className="code">{detail.action}</span> : undefined}
        onClose={() => setDetail(null)}
        footer={<Button onClick={() => setDetail(null)}>Kapat</Button>}
      >
        {detail ? <AuditDetail e={detail} /> : null}
      </Drawer>
    </RequirePermission>
  );
}

const QUICK: [string, string][] = [
  ["", "Tümü"],
  ["reservation.", "Rezervasyon"],
  ["villa.", "Villa"],
  ["price.", "Fiyat"],
  ["auth.", "Giriş"],
  ["user.", "Kullanıcı"],
  ["settings.", "Ayarlar"],
  ["integration.", "Entegrasyon"],
];

function entityOf(e: AuditEvent) {
  return e.entityTitle ?? (e.entityType ? `${e.entityType} ${e.entityId?.slice(0, 8) ?? ""}` : "—");
}
const dayKey = (iso: string) =>
  new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
function byDay(rows: AuditEvent[]) {
  const m = new Map<string, AuditEvent[]>();
  for (const r of rows) m.set(dayKey(r.createdAt), [...(m.get(dayKey(r.createdAt)) ?? []), r]);
  return [...m.entries()];
}
function dayTitle(day: string) {
  const today = dayKey(new Date().toISOString());
  const yest = dayKey(new Date(Date.now() - 864e5).toISOString());
  const d = new Date(`${day}T12:00:00Z`).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    weekday: "long",
  });
  return day === today ? `Bugün · ${d}` : day === yest ? `Dün · ${d}` : d;
}
const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "Europe/Istanbul",
  });

const show = (v: unknown) =>
  v === undefined ? "—" : typeof v === "string" ? v : (JSON.stringify(v) ?? "—");

/** Önce/sonra: değişen alanlar karşılaştırmalı; ham JSON aşağıda olduğu gibi. */
function AuditDetail({ e }: { e: AuditEvent }) {
  const before = (e.before && typeof e.before === "object" ? e.before : {}) as Record<
    string,
    unknown
  >;
  const after = (e.after && typeof e.after === "object" ? e.after : {}) as Record<string, unknown>;
  const fields = e.changedFields?.length
    ? e.changedFields
    : [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
        (k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]),
      );
  return (
    <div className="stack">
      <dl className="audit-facts">
        <div>
          <dt>Zaman</dt>
          <dd>{formatDateTime(e.createdAt)}</dd>
        </div>
        <div>
          <dt>Kim</dt>
          <dd>{e.actorEmail ?? "sistem"}</dd>
        </div>
        <div>
          <dt>Kayıt</dt>
          <dd>{entityOf(e)}</dd>
        </div>
        <div>
          <dt>IP</dt>
          <dd>{e.ip ?? "—"}</dd>
        </div>
      </dl>
      {fields.length ? (
        <section>
          <h3 className="audit-h">Değişen alanlar ({fields.length})</h3>
          <table className="table audit-diff">
            <thead>
              <tr>
                <th>Alan</th>
                <th>Önce</th>
                <th>Sonra</th>
              </tr>
            </thead>
            <tbody>
              {fields.map((k) => (
                <tr key={k}>
                  <td className="code">{k}</td>
                  <td className="diff-old">{show(before[k])}</td>
                  <td className="diff-new">{show(after[k])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      <div className="grid grid-2 audit-raw">
        <div>
          <h2>Önce</h2>
          <pre className="code">{JSON.stringify(e.before, null, 2) ?? "—"}</pre>
        </div>
        <div>
          <h2>Sonra</h2>
          <pre className="code">{JSON.stringify(e.after, null, 2) ?? "—"}</pre>
        </div>
      </div>
    </div>
  );
}
