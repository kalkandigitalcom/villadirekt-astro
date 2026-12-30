import { useQueries, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { StatusTabs } from "../components/filters.tsx";
import { Icon } from "../components/icon.tsx";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { Pagination } from "../components/ui.tsx";
import { formLocale, initials, type Message } from "../features/inquiries.tsx";
import { MessageView } from "../features/messages/message-view.tsx";
import { get, qs } from "../lib/api.ts";
import { formatDateTime, waited } from "../lib/format.ts";

const LIMIT = 50;
type View = "gelen" | "okunmamis" | "arsiv";
const VIEWS: { value: View; label: string }[] = [
  { value: "gelen", label: "Gelen kutusu" },
  { value: "okunmamis", label: "Okunmamış" },
  { value: "arsiv", label: "Arşiv" },
];
const EMPTY: Record<View, string> = {
  gelen: "Sitedeki iletişim formundan yazılanlar burada görünür.",
  okunmamis: "Bütün mesajları okudunuz.",
  arsiv: "Arşivlediğiniz mesajlar burada durur.",
};
const filterOf = (v: View) => ({
  archived: v === "arsiv" ? "true" : "false",
  unread: v === "okunmamis" ? "true" : undefined,
});

export const Route = createFileRoute("/_app/mesajlar/")({
  validateSearch: z.object({
    view: z.enum(["gelen", "okunmamis", "arsiv"]).optional(),
    offset: z.coerce.number().int().min(0).optional(),
    /** Sağda açık olan mesaj. */
    m: z.uuid().optional(),
  }),
  component: guarded(["inquiries.view"], MessagesPage),
});

/** Solda liste, sağda açık mesaj; dar ekranda mesaj listenin yerine açılır. */
function MessagesPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const view: View = search.view ?? "gelen";
  const params = { ...filterOf(view), limit: LIMIT, offset: search.offset ?? 0 };
  const q = useQuery({
    queryKey: ["inquiries", "messages", params],
    queryFn: () => get<{ items: Message[]; total: number }>(`/inquiries/messages${qs(params)}`),
  });
  const counts = useQueries({
    queries: VIEWS.map((v) => ({
      queryKey: ["inquiries", "messages", "count", v.value],
      queryFn: () =>
        get<{ total: number }>(`/inquiries/messages${qs({ ...filterOf(v.value), limit: 1 })}`),
      staleTime: 30_000,
    })),
  });
  const close = () => void navigate({ search: { ...search, m: undefined } });
  return (
    <RequirePermission perms={["inquiries.view"]}>
      <PageHeader title="Mesajlar" subtitle="Sitedeki iletişim formundan yazanlar." />
      <div className={`ms ${search.m ? "is-open" : ""}`}>
        <div className="ms-side">
          <StatusTabs<View>
            label="Klasör"
            value={view}
            onChange={(v) => void navigate({ search: v && v !== "gelen" ? { view: v } : {} })}
            options={VIEWS.map((v, i) => ({
              value: v.value,
              label: v.label,
              count: counts[i]?.data?.total,
              ...(v.value === "okunmamis" ? { tone: "warn" } : {}),
            }))}
          />
          <QueryView
            query={q}
            isEmpty={(d) => d.items.length === 0}
            empty={<EmptyState title="Mesaj yok">{EMPTY[view]}</EmptyState>}
          >
            {(d) => (
              <>
                <ul className="ms-list">
                  {d.items.map((m) => (
                    <li key={m.id}>
                      <Link
                        to="/mesajlar"
                        search={{ ...search, m: m.id }}
                        className={m.isRead ? "" : "is-unread"}
                        aria-current={search.m === m.id ? "true" : undefined}
                      >
                        <span className="inq-avatar" aria-hidden>
                          {initials(m.fullName)}
                        </span>
                        <span className="ms-row">
                          <b>{m.fullName}</b>
                          <time dateTime={m.createdAt} title={formatDateTime(m.createdAt)}>
                            {waited(m.createdAt)}
                          </time>
                          <span className="ms-cut">{m.message}</span>
                          {m.isRead && (!m.locale || m.locale === "tr") ? null : (
                            <span className="ms-tags">
                              {m.isRead ? null : <i className="is-new">Yeni</i>}
                              {m.locale && m.locale !== "tr" ? <i>{formLocale(m.locale)}</i> : null}
                            </span>
                          )}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
                <Pagination
                  offset={params.offset}
                  limit={LIMIT}
                  total={d.total}
                  onChange={(offset) =>
                    void navigate({ search: { ...search, m: undefined, offset } })
                  }
                />
              </>
            )}
          </QueryView>
        </div>
        <section className="ms-pane" aria-label="Açık mesaj">
          {search.m ? (
            <>
              <button type="button" className="ms-back" onClick={close}>
                <Icon name="arrow-left" size={18} /> Mesajlara dön
              </button>
              <MessageView key={search.m} id={search.m} onGone={close} />
            </>
          ) : (
            <div className="ms-none">
              <Icon name="mail" size={40} />
              <p>Okumak için listeden bir mesaj seçin.</p>
            </div>
          )}
        </section>
      </div>
    </RequirePermission>
  );
}
