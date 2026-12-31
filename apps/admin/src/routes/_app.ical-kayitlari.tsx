import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { Icon } from "../components/icon.tsx";
import { StatusTabs } from "../components/filters.tsx";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { Pagination } from "../components/ui.tsx";
import { useVillaOptions } from "../features/reservations/hooks.ts";
import { VillaSearch } from "../features/reservations/villa-search.tsx";
import { get, post, qs } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { rangeTr } from "../lib/dates.ts";
import { formatDateTime, todayIso, waited } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";
import { channelNote, icalProblem, moment, ReopenDialog } from "../features/closures.tsx";
import "../content.css";
import "../settings.css";
import "../closures.css";

/**
 * iCal kayıtları: Airbnb, Booking vb. kanallardan iCal ile gelen dolu tarihlerin tüm villalar için tek listesi.
 * Üstte kanal bağlantılarının senkron durumu (son başarılı alma, hata, yaklaşan kayıt) ve "Şimdi senkronize et";
 * altta kayıtlar. Bu kayıtlar rezervasyon değildir, yalnız takvimi kapatır. Kanalda iptal edilmiş ama henüz
 * yansımamış bir kayıt elle kapatılabilir (senkron bu kararı ezmez) ve yeniden açılabilir.
 */
export const Route = createFileRoute("/_app/ical-kayitlari")({
  validateSearch: z.object({ villaId: z.string().optional() }),
  component: guarded(["availability.view"], IcalPage),
});

interface Source {
  id: string;
  villaId: string;
  villaTitle: string | null;
  name: string;
  icalUrl: string | null;
  isActive: boolean;
  lastSyncedAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  lastEventCount: number | null;
  upcomingCount: number;
}
interface EventRow {
  id: string;
  villaId: string;
  villaTitle: string | null;
  sourceId: string;
  sourceName: string;
  sourceActive: boolean;
  externalUid: string;
  checkIn: string;
  checkOut: string;
  firstNight: string;
  nights: number;
  summary: string | null;
  isActive: boolean;
  manuallyDeactivated: boolean;
  lastSeenAt: string;
}
interface EventList {
  items: EventRow[];
  total: number;
  counts: { active: number; inactive: number; manual: number };
}
type Status = "active" | "inactive" | "manual" | "all";
type When = "upcoming" | "past" | "all";
const LIMIT = 50;

/** İlk açılışta gösterilen bağlantı sayısı (sorunlular her zaman görünür). */
const SHOWN = 6;

function IcalPage() {
  const can = useCan();
  const [villaId, setVillaId] = useState(Route.useSearch().villaId ?? "");
  const [sourceId, setSourceId] = useState("");
  const [status, setStatus] = useState<Status>("active");
  const [when, setWhen] = useState<When>("upcoming");
  const [offset, setOffset] = useState(0);
  const villas = useVillaOptions();
  const sources = useQuery({
    queryKey: ["calendar", "sources", "all"],
    queryFn: () => get<{ items: Source[] }>("/calendar/sources"),
  });
  const events = useQuery({
    queryKey: ["calendar", "events", villaId, sourceId, status, when, offset],
    queryFn: () =>
      get<EventList>(
        `/calendar/events${qs({ villaId: villaId || undefined, sourceId: sourceId || undefined, status, when, limit: LIMIT, offset })}`,
      ),
    placeholderData: keepPreviousData,
  });
  const inv = { invalidate: [["calendar"]] };
  const sync = useAction((id: string) => post(`/calendar/sources/${id}/sync`), {
    success: "Takvim alındı.",
    ...inv,
  });
  const block = useAction((id: string) => post(`/calendar/events/${id}/activate`), {
    success: "Tarihler yeniden kapatıldı.",
    ...inv,
  });
  const [opening, setOpening] = useState<EventRow | null>(null);
  const [all, setAll] = useState(false);
  const today = todayIso();
  const reset = () => setOffset(0);
  const counts = events.data?.counts;
  // Sorunlu bağlantılar üstte; kalabalıksa gerisi "Hepsini göster" ile açılır.
  const links = (sources.data?.items ?? [])
    .filter((s) => !villaId || s.villaId === villaId)
    .sort((a, b) => Number(Boolean(b.lastError)) - Number(Boolean(a.lastError)));
  const bad = links.filter((s) => s.lastError && s.isActive).length;
  const shown = all ? links : links.slice(0, Math.max(SHOWN, bad));
  const picked = sources.data?.items.find((s) => s.id === sourceId);
  return (
    <>
      <PageHeader
        title="iCal kayıtları"
        subtitle="Airbnb, Booking gibi sitelerde dolan tarihler buraya kendiliğinden gelir ve takviminizi kapatır."
      />
      <div className="tk">
        <section className="ic" aria-labelledby="ic-h">
          <header>
            <h2 id="ic-h">Bağlı takvimler</h2>
            {links.length ? (
              <p className={bad ? "is-bad" : "is-ok"} role="status">
                <Icon name={bad ? "alert" : "check"} size={17} />
                {bad
                  ? `${links.length} takvimin ${bad} tanesi alınamıyor`
                  : `${links.length} takvimin hepsi çalışıyor`}
              </p>
            ) : null}
          </header>
          <QueryView
            query={sources}
            isEmpty={(d) => d.items.length === 0}
            empty={
              <EmptyState title="Bağlı takvim yok">
                Uygunluk Takvimi’nde bir villa seçip “iCal takvimi ekle” ile Airbnb veya Booking
                takvimini bağlayın.
              </EmptyState>
            }
          >
            {() => (
              <ul className="ic-links">
                {shown.map((s) => (
                  <li key={s.id} className={s.lastError ? "is-err" : s.isActive ? "" : "is-off"}>
                    <div className="ic-who">
                      <span aria-hidden>{s.name.trim().slice(0, 1).toLocaleUpperCase("tr")}</span>
                      <div>
                        <strong>{s.name}</strong>
                        <p>{s.villaTitle ?? "Villa"}</p>
                      </div>
                    </div>
                    <p className="ic-state">
                      {!s.isActive
                        ? "Bağlantı kapalı"
                        : s.lastSuccessAt
                          ? `${waited(s.lastSuccessAt)} önce alındı`
                          : "Henüz alınmadı"}
                      <span>
                        {s.upcomingCount
                          ? `${s.upcomingCount} yaklaşan kayıt`
                          : "Yaklaşan kayıt yok"}
                      </span>
                    </p>
                    {s.lastError ? (
                      <p className="ic-err" role="note">
                        {icalProblem(s.lastError, s.name)} Eski kayıtlar duruyor.
                      </p>
                    ) : null}
                    <div className="fq-actions">
                      {can("availability.update") && s.isActive ? (
                        <button
                          type="button"
                          className="is-live"
                          disabled={sync.isPending}
                          onClick={() => sync.mutate(s.id)}
                        >
                          <Icon name="swap" size={17} />
                          {sync.isPending && sync.variables === s.id ? "Alınıyor…" : "Şimdi al"}
                        </button>
                      ) : null}
                      {s.lastError ? (
                        <Link to="/takvim" search={{ villaId: s.villaId }}>
                          <Icon name="calendar" size={17} /> Villanın takvimi
                        </Link>
                      ) : (
                        <button
                          type="button"
                          aria-pressed={sourceId === s.id}
                          onClick={() => {
                            setSourceId(sourceId === s.id ? "" : s.id);
                            reset();
                          }}
                        >
                          <Icon name="page" size={17} />
                          {sourceId === s.id ? "Hepsini göster" : "Kayıtları göster"}
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </QueryView>
          {links.length > shown.length || all ? (
            <button type="button" className="tk-sort" onClick={() => setAll(!all)}>
              {all ? "Daha az göster" : `Bütün takvimleri göster (${links.length})`}
            </button>
          ) : null}
        </section>

        <div className="tk-tools ic-tools" role="search">
          <StatusTabs<Status>
            label="Durum"
            value={status}
            onChange={(v) => {
              setStatus(v ?? "all");
              reset();
            }}
            options={[
              { value: "active", label: "Takvimi kapatan", count: counts?.active },
              { value: "manual", label: "Sizin açtıklarınız", count: counts?.manual },
              { value: "inactive", label: "Sitede artık yok", count: counts?.inactive },
              { value: "all", label: "Hepsi" },
            ]}
          />
          <VillaSearch
            villas={(villas.data ?? []).filter((v) => !v.deletedAt)}
            loading={villas.isPending}
            value={villaId}
            withCovers={can("villas.view")}
            compact
            emptyLabel="Tüm villalar"
            onSelect={(id) => {
              setVillaId(id);
              setSourceId("");
              reset();
            }}
          />
          <div className="st-seg" role="group" aria-label="Zaman">
            {(
              [
                ["upcoming", "Yaklaşan"],
                ["past", "Geçmiş"],
                ["all", "Hepsi"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={when === k}
                onClick={() => {
                  setWhen(k);
                  reset();
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {picked ? (
          <p className="ic-picked">
            Yalnız{" "}
            <strong>
              {picked.villaTitle ?? "villa"}, {picked.name}
            </strong>{" "}
            kayıtları görünüyor.
            <button type="button" className="tk-sort" onClick={() => setSourceId("")}>
              Hepsini göster
            </button>
          </p>
        ) : null}

        <QueryView
          query={events}
          isEmpty={(d) => d.items.length === 0}
          empty={
            <EmptyState title="Kayıt yok">
              {when === "past" ? "Geçmişte böyle bir kayıt yok." : "Şu an böyle bir kayıt yok."}
            </EmptyState>
          }
        >
          {(d) => (
            <div className={events.isPlaceholderData ? "is-refreshing" : undefined}>
              <ul className="tk-list ic-list" aria-label="iCal kayıtları">
                {d.items.map((r) => {
                  const m = moment(r, today);
                  const name = r.villaTitle ?? "Villa";
                  return (
                    <li key={r.id} className={r.isActive ? "is-external" : "is-open"}>
                      <div className="tk-villa">
                        <h2>{name}</h2>
                        <p>
                          <span className="tk-kind">{r.sourceName}</span>
                        </p>
                      </div>
                      <div className="tk-dates">
                        <strong>{rangeTr(r.firstNight, r.checkOut)}</strong>
                        <p>
                          {r.nights} gece,{" "}
                          <span className={m.now && r.isActive ? "is-now" : ""}>
                            {m.now && !r.isActive ? "şu an" : m.text.toLocaleLowerCase("tr")}
                          </span>
                        </p>
                      </div>
                      <div className="tk-note">
                        <p>
                          {r.isActive
                            ? (channelNote(r.summary) ?? "Takvimi kapatıyor")
                            : r.manuallyDeactivated
                              ? "Siz açtınız, sitede satışta"
                              : `${r.sourceName} bu kaydı kaldırmış`}
                        </p>
                        <small>Son görülme {formatDateTime(r.lastSeenAt)}</small>
                      </div>
                      <div className="fq-actions">
                        <Link
                          to="/takvim"
                          search={{ villaId: r.villaId, month: r.firstNight.slice(0, 7) }}
                        >
                          <Icon name="calendar" size={17} /> Takvim
                          <span className="sr-only">: {name}</span>
                        </Link>
                        {can("availability.update") && r.checkOut > today && r.isActive ? (
                          <button type="button" className="is-live" onClick={() => setOpening(r)}>
                            <Icon name="check" size={17} /> Yeniden aç
                          </button>
                        ) : null}
                        {can("availability.update") && r.manuallyDeactivated ? (
                          <button
                            type="button"
                            className="is-del"
                            disabled={block.isPending}
                            onClick={() => block.mutate(r.id)}
                          >
                            <Icon name="lock" size={17} /> Yeniden kapat
                          </button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <Pagination offset={offset} limit={LIMIT} total={d.total} onChange={setOffset} />
            </div>
          )}
        </QueryView>
      </div>
      {opening ? (
        <ReopenDialog
          villa={opening.villaTitle ?? "Villa"}
          range={rangeTr(opening.firstNight, opening.checkOut)}
          channel={opening.sourceName}
          run={() => post(`/calendar/events/${opening.id}/deactivate`)}
          onClose={() => setOpening(null)}
        />
      ) : null}
    </>
  );
}
