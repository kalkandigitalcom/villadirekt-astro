import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { DateField } from "../components/date-picker.tsx";
import { Drawer } from "../components/drawer.tsx";
import { SearchBox } from "../components/filters.tsx";
import { Icon } from "../components/icon.tsx";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, ErrorState, LoadingState } from "../components/states.tsx";
import { Button, SelectField } from "../components/ui.tsx";
import { entityHref, entityName, readDiff, readPeriods } from "../features/audit/fields.ts";
import { activity } from "../features/dashboard/data.ts";
import { get, qs } from "../lib/api.ts";
import { addDaysIso, formatDateTime, todayIso } from "../lib/format.ts";
import "../catalog.css";
import "../system.css";

/** Süzgeç düğmeleri: işlem önekleri (API virgülle birden çok kabul eder). */
const GROUPS = {
  rezervasyon: ["Rezervasyon", "reservation."],
  villa: ["Villa", "villa.,homepage_,owner."],
  fiyat: ["Fiyat", "price.,discount.,exchange_rate."],
  takvim: ["Takvim", "calendar."],
  icerik: [
    "İçerik",
    "page.,blog.,faq.,menu.,review.,region.,asset.,villa_type.,feature.,house_rule.,price_inclusion.,distance_place.",
  ],
  talep: ["Talep ve mesaj", "inquiry.,shared_list."],
  kullanici: ["Kullanıcı ve yetki", "user.,authz."],
  giris: ["Girişler", "auth."],
  ayar: [
    "Ayarlar",
    "settings.,payment_method.,bank_account.,western_union.,integration.,job.,mail.,cli.",
  ],
} as const;
type Group = keyof typeof GROUPS;
const LIMIT = 50;

export const Route = createFileRoute("/_app/denetim")({
  validateSearch: z.object({
    grup: z
      .enum(Object.keys(GROUPS) as [Group, ...Group[]])
      .optional()
      .catch(undefined),
    silinen: z.literal(true).optional().catch(undefined),
    kisi: z.string().optional(),
    ara: z.string().optional(),
    /** Bu günün sonundan geriye doğru gösterilir. */
    gun: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .catch(undefined),
  }),
  component: guarded(["audit.view"], AuditPage),
});

interface AuditEvent {
  id: string;
  createdAt: string;
  actorEmail: string | null;
  actorName?: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  entityTitle: string | null;
  changedFields: string[] | null;
  before: unknown;
  after: unknown;
  ip: string | null;
}
const who = (e: AuditEvent) => e.actorName ?? e.actorEmail ?? "Sistem";

/** İşlem geçmişi (ekleme-yalnız denetim kaydı). Sayfalama zaman imleciyle (`before`). */
function AuditPage() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const [detail, setDetail] = useState<AuditEvent | null>(null);
  const set = (p: Partial<typeof s>) => void navigate({ search: { ...s, ...p } });
  const actors = useQuery({
    queryKey: ["audit", "actors"],
    queryFn: () => get<{ id: string; name: string }[]>("/audit-events/actors"),
    staleTime: 60_000,
  });
  const q = useInfiniteQuery({
    queryKey: ["audit", s],
    queryFn: ({ pageParam }) =>
      get<AuditEvent[]>(
        `/audit-events${qs({
          action: s.grup ? GROUPS[s.grup][1] : undefined,
          deleted: s.silinen ? "1" : undefined,
          actorId: s.kisi,
          search: s.ara,
          before: pageParam,
          limit: LIMIT,
        })}`,
      ),
    initialPageParam: (s.gun
      ? new Date(`${addDaysIso(s.gun, 1)}T00:00:00+03:00`).toISOString()
      : undefined) as string | undefined,
    getNextPageParam: (last) => (last.length === LIMIT ? last.at(-1)?.createdAt : undefined),
  });
  const rows = q.data?.pages.flat() ?? [];
  const filtered = Object.values(s).some(Boolean);
  return (
    <RequirePermission perms={["audit.view"]}>
      <PageHeader
        title="İşlem geçmişi"
        subtitle="Panelde kim, ne zaman, ne yaptı. Bu kayıtlar değiştirilemez."
      />
      <div className="au">
        <div className="au-tools" role="search">
          <SearchBox
            label="Ara"
            placeholder="Villa, rezervasyon kodu veya kişi ara"
            value={s.ara ?? ""}
            onCommit={(ara) => set({ ara })}
          />
          <SelectField
            label="Kim yaptı"
            value={s.kisi ?? ""}
            onChange={(e) => set({ kisi: e.target.value || undefined })}
            options={[
              { value: "", label: "Herkes" },
              ...(actors.data ?? []).map((a) => ({ value: a.id, label: a.name })),
            ]}
          />
          <DateField
            label="Tarihe git"
            value={s.gun ?? ""}
            max={todayIso()}
            onChange={(gun) => set({ gun: gun || undefined })}
          />
        </div>
        <div className="au-chips" role="group" aria-label="İşlem türü">
          {(Object.keys(GROUPS) as Group[]).map((g) => (
            <button
              key={g}
              type="button"
              className="ct-chip"
              aria-pressed={s.grup === g}
              onClick={() => set({ grup: s.grup === g ? undefined : g })}
            >
              {GROUPS[g][0]}
            </button>
          ))}
          <button
            type="button"
            className="ct-chip au-del"
            aria-pressed={!!s.silinen}
            onClick={() => set({ silinen: s.silinen ? undefined : true })}
          >
            Yalnız silinenler
          </button>
          {filtered ? (
            <button
              type="button"
              className="au-clear"
              onClick={() => void navigate({ search: {} })}
            >
              Temizle
            </button>
          ) : null}
        </div>
        {q.isPending ? (
          <LoadingState />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title="Kayıt yok">
            {filtered ? "Aramayı veya seçimi değiştirin." : null}
          </EmptyState>
        ) : (
          <>
            {byDay(rows).map(([day, list]) => (
              <section key={day} className="au-day" aria-label={dayTitle(day)}>
                <h2>{dayTitle(day)}</h2>
                <ol>
                  {list.map((group) => (
                    <EventRow key={group[0]?.id} group={group} onOpen={setDetail} />
                  ))}
                </ol>
              </section>
            ))}
            {q.hasNextPage ? (
              <div className="au-more">
                <Button busy={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
                  Daha eskileri göster
                </Button>
              </div>
            ) : null}
          </>
        )}
      </div>
      <Drawer
        open={detail !== null}
        wide
        title={detail ? activity(detail).label : ""}
        subtitle={detail ? (subject(detail) ?? undefined) : undefined}
        onClose={() => setDetail(null)}
        footer={<Button onClick={() => setDetail(null)}>Kapat</Button>}
      >
        {detail ? <AuditDetail e={detail} /> : null}
      </Drawer>
    </RequirePermission>
  );
}

const subject = (e: AuditEvent) => e.entityTitle ?? entityName(e.entityType);

/** Peş peşe aynı işlem (ör. 30 fotoğraf ekleme) tek satırdır; basınca açılır. */
function EventRow({ group, onOpen }: { group: AuditEvent[]; onOpen: (e: AuditEvent) => void }) {
  const [open, setOpen] = useState(false);
  const e = group[0];
  if (!e) return null;
  const a = activity(e);
  const many = group.length > 1;
  return (
    <li>
      <button
        type="button"
        className="au-row"
        aria-expanded={many ? open : undefined}
        onClick={() => (many ? setOpen(!open) : onOpen(e))}
      >
        <time dateTime={e.createdAt}>{timeOf(e.createdAt)}</time>
        <i className={`is-${a.tone}`} aria-hidden />
        <span className="au-what">
          <b>{a.label}</b>
          {many ? <em>{group.length} kez</em> : null}
          <span>{subject(e)}</span>
        </span>
        <span className="au-who">{who(e)}</span>
        <Icon name={many ? "chevron-down" : "chevron-right"} size={17} />
      </button>
      {open ? (
        <ol className="au-sub">
          {group.map((x) => (
            <li key={x.id}>
              <button type="button" onClick={() => onOpen(x)}>
                {timeOf(x.createdAt, true)}
                <Icon name="chevron-right" size={15} />
              </button>
            </li>
          ))}
        </ol>
      ) : null}
    </li>
  );
}

const dayKey = (iso: string) =>
  new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
function byDay(rows: AuditEvent[]): [string, AuditEvent[][]][] {
  const days = new Map<string, AuditEvent[][]>();
  for (const r of rows) {
    const day = dayKey(r.createdAt);
    const list = days.get(day) ?? [];
    const last = list.at(-1);
    const p = last?.[0];
    if (
      last &&
      p &&
      p.action === r.action &&
      p.entityType === r.entityType &&
      p.entityId === r.entityId &&
      p.actorEmail === r.actorEmail
    )
      last.push(r);
    else list.push([r]);
    days.set(day, list);
  }
  return [...days];
}
function dayTitle(day: string) {
  const today = todayIso();
  const d = new Date(`${day}T12:00:00Z`).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    weekday: "long",
    ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }),
  });
  return day === today ? `Bugün, ${d}` : day === addDaysIso(today, -1) ? `Dün, ${d}` : d;
}
const timeOf = (iso: string, seconds = false) =>
  new Date(iso).toLocaleTimeString("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    ...(seconds ? { second: "2-digit" } : {}),
    timeZone: "Europe/Istanbul",
  });

function AuditDetail({ e }: { e: AuditEvent }) {
  const { changes, facts, other } = readDiff(e.before, e.after);
  const oldPeriods = readPeriods(e.before);
  const newPeriods = readPeriods(e.after);
  const href = entityHref(e);
  const type = entityName(e.entityType);
  const nothing = !changes.length && !facts.length && !oldPeriods.length && !newPeriods.length;
  return (
    <div className="au-detail">
      <dl>
        <div>
          <dt>Kim</dt>
          <dd>
            {who(e)}
            {e.actorName && e.actorEmail ? <small>{e.actorEmail}</small> : null}
          </dd>
        </div>
        <div>
          <dt>Ne zaman</dt>
          <dd>{formatDateTime(e.createdAt)}</dd>
        </div>
        {subject(e) ? (
          <div>
            <dt>{type ?? "Kayıt"}</dt>
            <dd>{href ? <Link to={href}>{subject(e)}</Link> : subject(e)}</dd>
          </div>
        ) : null}
        {e.ip ? (
          <div>
            <dt>İnternet adresi (IP)</dt>
            <dd>{e.ip}</dd>
          </div>
        ) : null}
      </dl>
      {changes.length ? (
        <section>
          <h3>Neler değişti</h3>
          <ul className="au-diff">
            {changes.map((c) => (
              <li key={c.key}>
                <b>{c.label}</b>
                {c.before === null || c.after === null ? (
                  <span>Değiştirildi</span>
                ) : (
                  <span>
                    <s>{c.before}</s>
                    <Icon name="arrow-right" size={16} label="yeni değer" />
                    <strong>{c.after}</strong>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {facts.length ? (
        <section>
          <h3>{changes.length ? "Diğer bilgiler" : "Bilgiler"}</h3>
          <dl>
            {facts.map((f) => (
              <div key={f.key}>
                <dt>{f.label}</dt>
                <dd>{f.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
      {(
        [
          ["Önceki dönemler", oldPeriods],
          ["Yeni dönemler", newPeriods],
        ] as const
      ).map(([title, list]) =>
        list.length ? (
          <section key={title}>
            <h3>{title}</h3>
            <ul className="au-periods">
              {list.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </section>
        ) : null,
      )}
      {nothing ? <p>Bu işlem için ayrıca kaydedilmiş bilgi yok.</p> : null}
      {other ? <p>Ayrıca {other} teknik alan değişti.</p> : null}
      {e.before || e.after ? (
        <details>
          <summary>Teknik kayıt</summary>
          <p className="code">{e.action}</p>
          {e.before ? (
            <>
              <h4>Önce</h4>
              <pre className="code">{JSON.stringify(e.before, null, 2)}</pre>
            </>
          ) : null}
          {e.after ? (
            <>
              <h4>Sonra</h4>
              <pre className="code">{JSON.stringify(e.after, null, 2)}</pre>
            </>
          ) : null}
        </details>
      ) : null}
    </div>
  );
}
