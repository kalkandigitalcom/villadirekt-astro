import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { StatusTabs, StayDates } from "../components/filters.tsx";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Badge, Button, Card, Pagination, SelectField } from "../components/ui.tsx";
import { useVillaOptions } from "../features/reservations/hooks.ts";
import { VillaSearch } from "../features/reservations/villa-search.tsx";
import { get, post, qs } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDateTime } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";

/**
 * iCal kayıtları: Airbnb, Booking vb. kanallardan iCal ile gelen dolu tarihlerin tüm villalar için tek listesi.
 * Üstte kanal bağlantılarının senkron durumu (son başarılı alma, hata, yaklaşan kayıt) ve "Şimdi senkronize et";
 * altta kayıtlar. Bu kayıtlar rezervasyon değildir, yalnız takvimi kapatır. Kanalda iptal edilmiş ama henüz
 * yansımamış bir kayıt elle kapatılabilir (senkron bu kararı ezmez) ve yeniden açılabilir.
 */
export const Route = createFileRoute("/_app/ical-kayitlari")({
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

const host = (url: string | null) => {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, "") : null;
  } catch {
    return null;
  }
};

function IcalPage() {
  const can = useCan();
  const [villaId, setVillaId] = useState("");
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
  const toggle = useAction(
    (v: { id: string; on: boolean }) =>
      post(`/calendar/events/${v.id}/${v.on ? "activate" : "deactivate"}`),
    { success: "Kayıt güncellendi.", ...inv },
  );
  const reset = () => setOffset(0);
  const counts = events.data?.counts;
  const visibleSources = (sources.data?.items ?? []).filter(
    (s) => !villaId || s.villaId === villaId,
  );
  return (
    <>
      <PageHeader
        title="iCal kayıtları"
        subtitle="Airbnb, Booking vb. kanallardan iCal ile gelen dolu tarihler. Rezervasyon değildir; yalnız takvimi kapatır."
      />
      <div className="stack">
        <Card title="Kanal bağlantıları">
          <QueryView
            query={sources}
            isEmpty={(d) => d.items.length === 0}
            empty={
              <EmptyState title="iCal bağlantısı yok">
                Villa takviminde (Uygunluk Takvimi) “iCal takvimi ekle” ile kanal bağlantısı
                eklediğinizde burada görünür.
              </EmptyState>
            }
          >
            {() => (
              <ul className="ical-sources">
                {visibleSources.map((s) => (
                  <li key={s.id} className={s.lastError ? "is-err" : ""}>
                    <div className="ical-src-head">
                      <span
                        className={`src-dot ${s.lastError ? "is-err" : s.isActive ? "is-on" : ""}`}
                        aria-hidden
                      />
                      <strong>{s.name}</strong>
                      <span className="muted">· {s.villaTitle ?? "—"}</span>
                      {!s.isActive ? <Badge>Kapalı</Badge> : null}
                    </div>
                    <dl className="ical-src-meta">
                      <div>
                        <dt>Adres</dt>
                        <dd>{host(s.icalUrl) ?? "—"}</dd>
                      </div>
                      <div>
                        <dt>Son başarılı alma</dt>
                        <dd>{s.lastSuccessAt ? formatDateTime(s.lastSuccessAt) : "Henüz yok"}</dd>
                      </div>
                      <div>
                        <dt>Yaklaşan kayıt</dt>
                        <dd>{s.upcomingCount}</dd>
                      </div>
                    </dl>
                    {s.lastError ? (
                      <p className="ical-src-err" role="note">
                        Son denemede hata: <code>{s.lastError}</code>. Mevcut kayıtlar korunur.
                      </p>
                    ) : null}
                    <div className="ical-src-actions">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setSourceId(sourceId === s.id ? "" : s.id);
                          reset();
                        }}
                        aria-pressed={sourceId === s.id}
                      >
                        {sourceId === s.id ? "Süzgeci kaldır" : "Kayıtlarını göster"}
                      </Button>
                      {can("availability.update") && s.isActive ? (
                        <Button
                          size="sm"
                          busy={sync.isPending && sync.variables === s.id}
                          disabled={sync.isPending}
                          onClick={() => sync.mutate(s.id)}
                        >
                          Şimdi senkronize et
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </QueryView>
        </Card>

        <div className="list-toolbar ical-toolbar">
          <StatusTabs<Status>
            label="Durum"
            value={status}
            onChange={(v) => {
              setStatus(v ?? "all");
              reset();
            }}
            options={[
              { value: "active", label: "Takvimi kapatan", count: counts?.active, tone: "info" },
              { value: "manual", label: "Elle kapatılan", count: counts?.manual, tone: "warning" },
              { value: "inactive", label: "Kanalda artık yok", count: counts?.inactive },
              { value: "all", label: "Tümü" },
            ]}
          />
          <div className="ical-filters">
            <SelectField
              label="Zaman"
              value={when}
              onChange={(e) => {
                setWhen(e.target.value as When);
                reset();
              }}
              options={[
                { value: "upcoming", label: "Yaklaşan" },
                { value: "past", label: "Geçmiş" },
                { value: "all", label: "Tümü" },
              ]}
            />
            <div className="ical-villa">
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
            </div>
          </div>
        </div>
        {sourceId ? (
          <p className="muted">
            Yalnız <strong>{sources.data?.items.find((s) => s.id === sourceId)?.name}</strong>{" "}
            kanalının kayıtları gösteriliyor.{" "}
            <Button size="sm" variant="ghost" onClick={() => setSourceId("")}>
              Tümünü göster
            </Button>
          </p>
        ) : null}

        <QueryView
          query={events}
          isEmpty={(d) => d.items.length === 0}
          empty={
            <EmptyState title="Kayıt yok">Seçili ölçütlere uyan iCal kaydı bulunamadı.</EmptyState>
          }
        >
          {(d) => (
            <>
              <DataTable
                caption="iCal kayıtları"
                rows={d.items}
                rowKey={(r) => r.id}
                columns={[
                  {
                    key: "villa",
                    header: "Villa",
                    render: (r) => <span className="cell-villa">{r.villaTitle ?? "—"}</span>,
                  },
                  {
                    key: "dates",
                    header: "Dolu tarihler",
                    render: (r) => (
                      <StayDates checkIn={r.firstNight} checkOut={r.checkOut} nights={r.nights} />
                    ),
                  },
                  {
                    key: "source",
                    header: "Kanal",
                    render: (r) => (
                      <span className="cell-sub">
                        {r.sourceName}
                        <small>{r.summary ?? "iCal kaydı"}</small>
                      </span>
                    ),
                  },
                  {
                    key: "state",
                    header: "Durum",
                    render: (r) =>
                      r.isActive ? (
                        <Badge tone="info">Takvimi kapatıyor</Badge>
                      ) : r.manuallyDeactivated ? (
                        <Badge tone="warning">Elle kapatıldı</Badge>
                      ) : (
                        <Badge>Kanalda yok</Badge>
                      ),
                  },
                  {
                    key: "seen",
                    header: "Son görülme",
                    hideOnMobile: true,
                    render: (r) => <span className="muted">{formatDateTime(r.lastSeenAt)}</span>,
                  },
                  {
                    key: "actions",
                    header: "İşlem",
                    align: "right",
                    render: (r) => (
                      <span className="cell-actions">
                        {can("availability.update") && r.isActive ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={toggle.isPending}
                            onClick={() =>
                              confirm(
                                `${r.villaTitle ?? "Villa"} — ${r.sourceName} kaydı elle kapatılsın mı? Tarihler takvimde açılır; sonraki senkron bu kararı değiştirmez.`,
                              ) && toggle.mutate({ id: r.id, on: false })
                            }
                          >
                            Elle kapat
                          </Button>
                        ) : null}
                        {can("availability.update") && r.manuallyDeactivated ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={toggle.isPending}
                            onClick={() => toggle.mutate({ id: r.id, on: true })}
                          >
                            Yeniden aç
                          </Button>
                        ) : null}
                        <Link
                          to="/takvim"
                          search={{ villaId: r.villaId, month: r.firstNight.slice(0, 7) }}
                          className="btn btn-ghost btn-sm"
                        >
                          Takvimde gör
                        </Link>
                      </span>
                    ),
                  },
                ]}
              />
              <Pagination offset={offset} limit={LIMIT} total={d.total} onChange={setOffset} />
            </>
          )}
        </QueryView>
      </div>
    </>
  );
}
