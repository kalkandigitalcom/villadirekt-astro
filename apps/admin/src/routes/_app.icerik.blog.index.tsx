import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { sitePath } from "@villa/domain";
import { z } from "zod";
import { SearchBox, StatusTabs } from "../components/filters.tsx";
import { Icon } from "../components/icon.tsx";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { Pagination } from "../components/ui.tsx";
import { useBlogCategories } from "../features/content/hooks.ts";
import { useEnabledLocales } from "../features/content/locale-editor.tsx";
import { LocaleState } from "../features/content/locale-state.tsx";
import { get, qs } from "../lib/api.ts";
import { useCan, useMe } from "../lib/auth.ts";
import { formatDateTime } from "../lib/format.ts";
import "../villas.css";
import "../catalog.css";
import "../content.css";

const LIMIT = 24;
const SORTS = [
  ["updated_desc", "Son değişen"],
  ["published_desc", "Yayın tarihi"],
  ["title_asc", "Ada göre"],
] as const;
const Search = z.object({
  search: z.string().optional(),
  status: z.enum(["all", "active", "draft"]).optional(),
  categoryId: z.string().optional(),
  sort: z.enum(["updated_desc", "title_asc", "published_desc"]).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
export const Route = createFileRoute("/_app/icerik/blog/")({
  validateSearch: Search,
  component: guarded(["content.view"], PostsPage),
});

interface Row {
  id: string;
  title: string | null;
  titleTr?: string | null;
  /** Sitenin ana dilindeki adres. */
  slug?: string | null;
  coverUrl?: string | null;
  isActive: boolean;
  publishedAt: string | null;
  updatedAt: string;
  categoryName: string | null;
  author: string | null;
  locales: string[];
}

const TABS = [
  { value: "all", label: "Tümü" },
  { value: "active", label: "Yayında ve planlı", tone: "ok" },
  { value: "draft", label: "Taslak", tone: "neutral" },
] as const;

function PostsPage() {
  const s = Route.useSearch();
  const navigate = Route.useNavigate();
  const can = useCan();
  const cats = useBlogCategories();
  const params = { ...s, limit: LIMIT, offset: s.offset ?? 0 };
  const set = (p: Partial<z.infer<typeof Search>>) =>
    void navigate({ search: { ...s, ...p, offset: 0 } });
  const counts = useQueries({
    queries: TABS.map((t) => ({
      queryKey: ["posts", "count", s.search, s.categoryId, t.value],
      queryFn: () =>
        get<{ total: number }>(
          `/blog/posts${qs({ search: s.search, categoryId: s.categoryId, status: t.value, limit: 1 })}`,
        ),
      staleTime: 30_000,
    })),
  });
  const q = useQuery({
    queryKey: ["posts", params],
    queryFn: () => get<{ items: Row[]; total: number }>(`/blog/posts${qs(params)}`),
    placeholderData: keepPreviousData,
  });
  const filled = (cats.data ?? []).filter((c) => c.postCount > 0 || c.id === s.categoryId);
  return (
    <>
      <PageHeader
        title="Blog yazıları"
        subtitle="İleri tarihli yazılar, günü gelince kendiliğinden yayına girer."
        actions={
          can("content.create") ? (
            <Link className="btn btn-primary btn-md" to="/icerik/blog/$id" params={{ id: "yeni" }}>
              <Icon name="plus" size={16} /> Yeni yazı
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
          placeholder="Yazı adı veya adresi ara"
          value={s.search ?? ""}
          onCommit={(search) => set({ search })}
        />
        <div className="bl-cats">
          {filled.length ? (
            <div className="bl-chips" role="group" aria-label="Kategori">
              <button
                type="button"
                className="ct-chip"
                aria-pressed={!s.categoryId}
                onClick={() => set({ categoryId: undefined })}
              >
                Bütün kategoriler
              </button>
              {filled.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="ct-chip"
                  aria-pressed={s.categoryId === c.id}
                  onClick={() => set({ categoryId: s.categoryId === c.id ? undefined : c.id })}
                >
                  {c.name ?? "(adsız)"} <b>{c.postCount}</b>
                </button>
              ))}
            </div>
          ) : null}
          <select
            className="bl-sort"
            aria-label="Sıralama"
            value={s.sort ?? "updated_desc"}
            onChange={(e) => set({ sort: e.target.value as (typeof SORTS)[number][0] })}
          >
            {SORTS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <QueryView
        query={q}
        isEmpty={(d) => d.items.length === 0}
        empty={
          <EmptyState title="Yazı bulunamadı">
            {s.search || s.categoryId ? "Aramayı veya kategoriyi değiştirin." : undefined}
          </EmptyState>
        }
      >
        {(d) => (
          <div className={q.isPlaceholderData ? "is-refreshing" : undefined}>
            <ul className="pg-grid bl-grid">
              {d.items.map((r) => (
                <PostCard key={r.id} r={r} />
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

function PostCard({ r }: { r: Row }) {
  const can = useCan();
  const me = useMe();
  const { defaultLocale } = useEnabledLocales();
  const planned = r.isActive && !!r.publishedAt && Date.parse(r.publishedAt) > Date.now();
  const state = !r.isActive ? "draft" : planned ? "planned" : "live";
  const site = me.data?.siteUrl?.replace(/\/$/, "");
  const href =
    state === "live" && site && r.slug ? site + sitePath(defaultLocale, "blog_post", r.slug) : null;
  return (
    <li className="pg-card bl-card">
      <div className={`bl-photo ${r.coverUrl ? "" : "is-empty"}`}>
        {r.coverUrl ? (
          <img src={r.coverUrl} alt="" loading="lazy" />
        ) : (
          <span>
            <Icon name="image" size={26} /> Kapak görseli yok
          </span>
        )}
        <span className={`bl-state is-${state}`}>
          {state === "draft" ? "Taslak" : state === "planned" ? "Planlı" : "Yayında"}
        </span>
      </div>
      <div className="bl-body">
        {r.categoryName ? <p className="bl-cat">{r.categoryName}</p> : null}
        <h3>
          <Link to="/icerik/blog/$id" params={{ id: r.id }}>
            {r.titleTr ?? r.title ?? "(başlıksız)"}
          </Link>
        </h3>
        <p className="bl-when">
          {state === "draft"
            ? `Son değişiklik: ${formatDateTime(r.updatedAt)}`
            : planned
              ? `Yayınlanacak: ${formatDateTime(r.publishedAt)}`
              : `Yayınlandı: ${formatDateTime(r.publishedAt ?? r.updatedAt)}`}
        </p>
        {r.author ? <p className="bl-when">{r.author}</p> : null}
        <div className="pg-foot">
          <LocaleState written={r.locales} />
          <div className="vl-actions vl-quick pg-quick">
            <Link to="/icerik/blog/$id" params={{ id: r.id }} className="is-edit">
              <Icon name="edit" /> {can("content.update") ? "Düzenle" : "Aç"}
            </Link>
            {href ? (
              <a href={href} target="_blank" rel="noopener" className="is-cal">
                <Icon name="external" /> Sitede gör
              </a>
            ) : null}
          </div>
        </div>
      </div>
    </li>
  );
}
