import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { sitePath } from "@villa/domain";
import { z } from "zod";
import { SearchBox, StatusTabs } from "../components/filters.tsx";
import { Icon } from "../components/icon.tsx";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { Pagination } from "../components/ui.tsx";
import type { PageUse } from "../features/content/editor.tsx";
import { useEnabledLocales } from "../features/content/locale-editor.tsx";
import { formLocale } from "../features/inquiries.tsx";
import { get, qs } from "../lib/api.ts";
import { useCan, useMe } from "../lib/auth.ts";
import { formatDate, formatDateTime, waited } from "../lib/format.ts";
import "../villas.css";
import "../content.css";

const LIMIT = 25;
const Search = z.object({
  search: z.string().optional(),
  status: z.enum(["all", "active", "draft"]).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
export const Route = createFileRoute("/_app/icerik/sayfalar/")({
  validateSearch: Search,
  component: guarded(["content.view"], PagesPage),
});

interface Row {
  id: string;
  title: string | null;
  titleTr?: string | null;
  /** Sitenin ana dilindeki adres. */
  slug: string | null;
  isActive: boolean;
  noindex: boolean;
  updatedAt: string;
  locales: string[];
  uses?: PageUse[];
}

const TABS = [
  { value: "all", label: "Tümü" },
  { value: "active", label: "Yayında", tone: "ok" },
  { value: "draft", label: "Taslak", tone: "neutral" },
] as const;

const USE: Record<PageUse, string> = {
  menu: "Menüde",
  privacy: "Rezervasyon formunda",
  terms: "Rezervasyon formunda",
  cookies: "Çerez bandında",
};
const MONTH = 30 * 86_400_000;

function PagesPage() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const can = useCan();
  const params = { ...s, limit: LIMIT, offset: s.offset ?? 0 };
  const set = (p: Partial<z.infer<typeof Search>>) =>
    void navigate({ search: { ...s, ...p, offset: 0 } });
  const counts = useQueries({
    queries: TABS.map((t) => ({
      queryKey: ["pages", "count", s.search, t.value],
      queryFn: () =>
        get<{ total: number }>(`/pages${qs({ search: s.search, status: t.value, limit: 1 })}`),
      staleTime: 30_000,
    })),
  });
  const q = useQuery({
    queryKey: ["pages", params],
    queryFn: () => get<{ items: Row[]; total: number }>(`/pages${qs(params)}`),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHeader
        title="Sayfalar"
        subtitle="Hakkımızda, kiralama koşulları gibi yazı sayfaları."
        actions={
          can("content.create") ? (
            <Link
              className="btn btn-primary btn-md"
              to="/icerik/sayfalar/$id"
              params={{ id: "yeni" }}
            >
              <Icon name="plus" size={16} /> Yeni sayfa
            </Link>
          ) : null
        }
      />
      <div className="pg-tools" role="search">
        <StatusTabs<"all" | "active" | "draft">
          label="Durum"
          value={s.status ?? "all"}
          onChange={(v) => set({ status: v ?? "all" })}
          options={TABS.map((t, i) => ({ ...t, count: counts[i]?.data?.total }))}
        />
        <SearchBox
          live
          label="Ara"
          placeholder="Sayfa adı veya adresi ara"
          value={s.search ?? ""}
          onCommit={(search) => set({ search })}
        />
      </div>
      <QueryView
        query={q}
        isEmpty={(d) => d.items.length === 0}
        empty={
          <EmptyState title="Sayfa bulunamadı">
            {s.search ? "Başka bir kelimeyle arayın." : undefined}
          </EmptyState>
        }
      >
        {(d) => (
          <div className={q.isPlaceholderData ? "is-refreshing" : undefined}>
            <ul className="pg-grid">
              {d.items.map((r) => (
                <PageCard key={r.id} r={r} />
              ))}
            </ul>
            <Pagination
              offset={params.offset}
              limit={LIMIT}
              total={d.total}
              onChange={(offset) => void navigate({ search: { ...s, offset } })}
            />
          </div>
        )}
      </QueryView>
    </>
  );
}

function PageCard({ r }: { r: Row }) {
  const can = useCan();
  const me = useMe();
  const { locales, defaultLocale } = useEnabledLocales();
  const path = r.slug ? sitePath(defaultLocale, "page", r.slug) : null;
  const site = r.isActive && path ? me.data?.siteUrl?.replace(/\/$/, "") : undefined;
  const missing = locales.filter((l) => !r.locales.includes(l));
  const uses = [...new Set((r.uses ?? []).map((u) => USE[u]))];
  const old = Date.now() - Date.parse(r.updatedAt) > MONTH;
  return (
    <li className={`pg-card ${r.isActive ? "is-live" : ""}`}>
      <div className="pg-top">
        <span className="pg-state">{r.isActive ? "Yayında" : "Taslak"}</span>
        <span className="pg-when" title={formatDateTime(r.updatedAt)}>
          {old
            ? `${formatDate(r.updatedAt.slice(0, 10))} tarihinde değişti`
            : `${waited(r.updatedAt)} önce değişti`}
        </span>
      </div>
      <h3>
        <Link to="/icerik/sayfalar/$id" params={{ id: r.id }}>
          {r.titleTr ?? r.title ?? "(başlıksız)"}
        </Link>
      </h3>
      <p className="pg-path">{path ?? "Adres yok"}</p>
      {uses.length || r.noindex ? (
        <ul className="pg-uses" aria-label="Nerede kullanılıyor">
          {uses.map((u) => (
            <li key={u}>{u}</li>
          ))}
          {r.noindex ? <li className="is-off">Google’da çıkmıyor</li> : null}
        </ul>
      ) : null}
      <div className="pg-foot">
        <ul className="pg-langs" aria-label="Diller">
          {locales
            .filter((l) => r.locales.includes(l))
            .map((l) => (
              <li key={l}>
                <Icon name="check" size={14} /> {formLocale(l)}
              </li>
            ))}
          {missing.map((l) => (
            <li key={l} className="is-missing">
              {formLocale(l)} yok
            </li>
          ))}
        </ul>
        <div className="vl-actions vl-quick pg-quick">
          <Link to="/icerik/sayfalar/$id" params={{ id: r.id }} className="is-edit">
            <Icon name="edit" /> {can("content.update") ? "Düzenle" : "Aç"}
          </Link>
          {site ? (
            <a href={site + path} target="_blank" rel="noopener" className="is-cal">
              <Icon name="external" /> Sitede gör
            </a>
          ) : null}
        </div>
      </div>
    </li>
  );
}
