import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { z } from "zod";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { StatusTabs } from "../components/filters.tsx";
import { Icon } from "../components/icon.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { Pagination } from "../components/ui.tsx";
import { useVillaOptions, villaLabel } from "../features/reservations/hooks.ts";
import { VillaSearch } from "../features/reservations/villa-search.tsx";
import { del, get, post, qs } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { rangeTr } from "../lib/dates.ts";
import { formatDate, todayIso } from "../lib/format.ts";
import { channelNote, moment, ReopenDialog } from "../features/closures.tsx";
import "../content.css";
import "../settings.css";
import "../closures.css";

/**
 * TAKVİM KAPATMA LİSTESİ — tüm villalarda kapalı dönemler: Uygunluk Takviminde elle kapatılanlar (sahip
 * kullanımı, bakım vb.) ve iCal ile gelen kanal kayıtları; her satırda renkli kaynak etiketi. Rezervasyonlar
 * burada yok; düzenleme takvimden yapılır.
 */
const Search = z.object({
  when: z.enum(["upcoming", "past", "all"]).optional(),
  kind: z.enum(["owner", "external"]).optional(),
  sort: z.enum(["created", "date"]).optional(),
  villaId: z.string().optional(),
  offset: z.number().int().min(0).optional(),
});
type SearchParams = z.infer<typeof Search>;

export const Route = createFileRoute("/_app/takvim-kapatma")({
  validateSearch: Search,
  component: guarded(["availability.view"], ClosuresPage),
});

interface Closure {
  id: string;
  kind: "owner" | "external";
  villaId: string;
  firstNight: string;
  lastNight: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  note: string | null;
  source: string | null;
  createdAt: string;
  createdByName: string | null;
  villaCoverUrl: string | null;
  /** Yalnız iCal (external): olay kimliği, kanal adı ve olay başlığı. */
  externalEventId: string | null;
  sourceName: string | null;
  summary: string | null;
}

const WHEN = [
  { value: "upcoming", label: "Yaklaşan ve süren" },
  { value: "past", label: "Geçmiş" },
  { value: "all", label: "Hepsi" },
] as const;
const KINDS = [
  { value: undefined, label: "Hepsi" },
  { value: "owner", label: "Elle kapatılan" },
  { value: "external", label: "iCal ile gelen" },
] as const;
const PAGE = 50;

function ClosuresPage() {
  const s = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const can = useCan();
  const villas = useVillaOptions();
  const when = s.when ?? "upcoming";
  const sort = s.sort ?? "created";
  const set = (patch: Partial<SearchParams>) =>
    void navigate({ search: (prev) => ({ ...prev, ...patch, offset: patch.offset ?? 0 }) });
  const q = useQuery({
    queryKey: ["calendar", "closures", s],
    queryFn: () =>
      get<{ items: Closure[]; total: number }>(
        `/calendar/blocks${qs({ when, kind: s.kind, sort, villaId: s.villaId, offset: s.offset, limit: PAGE })}`,
      ),
    placeholderData: keepPreviousData,
  });
  // Dönem seçeneklerindeki sayılar (seçili villa ve kaynağa göre).
  const counts = useQueries({
    queries: WHEN.map((w) => ({
      queryKey: ["calendar", "closures", "count", s.villaId ?? "", s.kind ?? "", w.value],
      queryFn: () =>
        get<{ total: number }>(
          `/calendar/blocks${qs({ when: w.value, kind: s.kind, villaId: s.villaId, limit: 1 })}`,
        ),
      staleTime: 30_000,
    })),
  });
  const villaName = useMemo(() => {
    const m = new Map((villas.data ?? []).map((v) => [v.id, villaLabel(v)]));
    return (id: string) => m.get(id) ?? "—";
  }, [villas.data]);
  const [opening, setOpening] = useState<Closure | null>(null);
  const today = todayIso();
  const filtered = Boolean(s.villaId || s.kind);
  return (
    <RequirePermission perms={["availability.view"]}>
      <PageHeader
        title="Takvim Kapatma Listesi"
        subtitle="Rezervasyona kapattığınız tarihler ve Airbnb, Booking gibi kanallardan gelenler."
        actions={
          <Link to="/takvim" search={{}} className="btn btn-primary btn-md">
            Takvimden tarih kapat
          </Link>
        }
      />
      <div className="tk">
        <div className="tk-tools" role="search">
          <StatusTabs<(typeof WHEN)[number]["value"]>
            label="Dönem"
            value={when}
            onChange={(v) => set({ when: v === "upcoming" ? undefined : v })}
            options={WHEN.map((w, i) => ({ ...w, count: counts[i]?.data?.total }))}
          />
          <VillaSearch
            villas={villas.data ?? []}
            loading={villas.isPending}
            value={s.villaId ?? ""}
            withCovers={can("villas.view")}
            onSelect={(id) => set({ villaId: id || undefined })}
            emptyLabel="Tüm villalar"
            compact
          />
          <div className="st-seg" role="group" aria-label="Kaynak">
            {KINDS.map((k) => (
              <button
                key={k.label}
                type="button"
                aria-pressed={s.kind === k.value}
                onClick={() => set({ kind: k.value })}
              >
                {k.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="tk-sort"
            onClick={() => set({ sort: sort === "created" ? "date" : undefined })}
          >
            <Icon name="swap" size={17} />
            {sort === "created" ? "En son kapatılan üstte" : "Yakın tarih üstte"}
          </button>
        </div>

        <QueryView
          query={q}
          isEmpty={(d) => d.items.length === 0}
          empty={
            <EmptyState title={when === "past" ? "Geçmiş kapatma yok" : "Kapalı tarih yok"}>
              {filtered ? (
                <button
                  type="button"
                  className="tk-sort"
                  onClick={() => set({ villaId: undefined, kind: undefined })}
                >
                  Bütün villaları göster
                </button>
              ) : (
                "Takvimden tarih kapattığınızda burada görünür."
              )}
            </EmptyState>
          }
        >
          {(d) => (
            <div className={q.isPlaceholderData ? "is-refreshing" : undefined}>
              <ul className="tk-list" aria-label="Kapalı tarihler">
                {d.items.map((b) => {
                  const m = moment(b, today);
                  const name = villaName(b.villaId);
                  const ical = b.kind === "external";
                  const note = ical ? channelNote(b.summary) : b.note;
                  return (
                    <li key={b.id} className={`is-${b.kind}`}>
                      {b.villaCoverUrl ? (
                        <img src={b.villaCoverUrl} alt="" loading="lazy" />
                      ) : (
                        <span className="tk-nophoto" aria-hidden>
                          <Icon name="home" size={24} />
                        </span>
                      )}
                      <div className="tk-villa">
                        <h2>{name}</h2>
                        <p>
                          <span className="tk-kind">
                            {ical
                              ? `${b.sourceName ?? "iCal"} takvimi`
                              : b.source === "whatsapp"
                                ? "WhatsApp’tan kapatıldı"
                                : "Elle kapatıldı"}
                          </span>
                        </p>
                      </div>
                      <div className="tk-dates">
                        <strong>{rangeTr(b.firstNight, b.checkOut)}</strong>
                        <p>
                          {b.nights} gece,{" "}
                          <span className={m.now ? "is-now" : ""}>
                            {m.text.toLocaleLowerCase("tr")}
                          </span>
                        </p>
                      </div>
                      <div className="tk-note">
                        {note ? <p>{note}</p> : null}
                        {ical ? null : (
                          <small>
                            {[b.createdByName, formatDate(b.createdAt.slice(0, 10))]
                              .filter(Boolean)
                              .join(", ")}
                          </small>
                        )}
                      </div>
                      <div className="fq-actions">
                        <Link
                          to="/takvim"
                          search={{ villaId: b.villaId, month: b.firstNight.slice(0, 7) }}
                        >
                          <Icon name="calendar" size={17} /> Takvim
                          <span className="sr-only">
                            : {name}, {formatDate(b.firstNight)}
                          </span>
                        </Link>
                        {b.checkOut > today &&
                        can(ical ? "availability.update" : "availability.delete") ? (
                          <button type="button" className="is-live" onClick={() => setOpening(b)}>
                            <Icon name="check" size={17} /> Yeniden aç
                            <span className="sr-only">
                              : {name}, {formatDate(b.firstNight)}
                            </span>
                          </button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <Pagination
                offset={s.offset ?? 0}
                limit={PAGE}
                total={d.total}
                onChange={(offset) => set({ offset })}
              />
            </div>
          )}
        </QueryView>
      </div>
      {opening ? (
        <ReopenDialog
          villa={villaName(opening.villaId)}
          range={rangeTr(opening.firstNight, opening.checkOut)}
          channel={opening.kind === "external" ? (opening.sourceName ?? "diğer site") : null}
          run={() =>
            opening.kind === "external" && opening.externalEventId
              ? post(`/calendar/events/${opening.externalEventId}/deactivate`)
              : del(`/calendar/blocks/${opening.id}`)
          }
          onClose={() => setOpening(null)}
        />
      ) : null}
    </RequirePermission>
  );
}
