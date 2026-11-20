import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { z } from "zod";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Badge, Button, Card, Checkbox, Modal, SelectField, TextField } from "../components/ui.tsx";
import { useVillaOptions, villaLabel } from "../features/reservations/hooks.ts";
import { del, get, post, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { addDaysIso, formatDate, formatDateTime, todayIso } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";

export const Route = createFileRoute("/_app/takvim")({
  validateSearch: z.object({
    villaId: z.string().optional(),
    month: z
      .string()
      .regex(/^\d{4}-\d{2}$/)
      .optional(),
  }),
  component: guarded(["availability.view"], CalendarPage),
});

interface Block {
  id: string;
  kind: "reservation" | "owner" | "external";
  checkIn: string;
  checkOut: string;
  firstNight: string;
  lastNight: string;
  nights: number;
  reservationId?: string;
  code?: string;
  status?: string;
  guestName?: string;
  note?: string | null;
  source?: string | null;
  sourceName?: string | null;
  summary?: string | null;
  externalEventId?: string;
}
interface CalendarView {
  blocks: Block[];
  conflicts: { externalBlockId: string; blockId: string }[];
}
interface Source {
  id: string;
  name: string;
  kind: "ical" | "kiraligim";
  icalUrl: string | null;
  isActive: boolean;
  lastSyncedAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  lastEventCount: number | null;
}

const WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

function monthGrid(month: string) {
  const first = `${month}-01`;
  const dow = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7; // Pazartesi = 0
  const start = addDaysIso(first, -dow);
  return Array.from({ length: 42 }, (_, i) => addDaysIso(start, i));
}

function shiftMonth(month: string, delta: number) {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

function CalendarPage() {
  const s = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const can = useCan();
  const villas = useVillaOptions(can("villas.view"));
  const villaId = s.villaId ?? "";
  const month = s.month ?? todayIso().slice(0, 7);
  const days = useMemo(() => monthGrid(month), [month]);
  const from = days[0] as string;
  const to = addDaysIso(days[41] as string, 1);
  const cal = useQuery({
    queryKey: ["calendar", villaId, from, to],
    queryFn: () => get<CalendarView>(`/villas/${villaId}/calendar?from=${from}&to=${to}`),
    enabled: Boolean(villaId),
  });
  const [blockDialog, setBlockDialog] = useState<Block | "new" | null>(null);
  const set = (p: { villaId?: string | undefined; month?: string | undefined }) =>
    void navigate({ search: (prev) => ({ ...prev, ...p }) });

  return (
    <RequirePermission perms={["availability.view"]}>
      <PageHeader
        title="Doluluk takvimi"
        actions={
          villaId && can("availability.create") ? (
            <Button variant="primary" onClick={() => setBlockDialog("new")}>
              Takvimi kapat
            </Button>
          ) : null
        }
      />
      <div className="filters">
        <SelectField
          label="Villa"
          value={villaId}
          onChange={(e) => set({ villaId: e.target.value || undefined })}
          options={[
            { value: "", label: villas.isPending ? "Yükleniyor…" : "Villa seçin" },
            ...(villas.data ?? [])
              .filter((v) => !v.deletedAt)
              .map((v) => ({ value: v.id, label: villaLabel(v) })),
          ]}
        />
        <div className="row">
          <Button onClick={() => set({ month: shiftMonth(month, -1) })} aria-label="Önceki ay">
            ‹
          </Button>
          <strong style={{ minWidth: 90, textAlign: "center" }}>
            {new Date(`${month}-01T00:00:00Z`).toLocaleDateString("tr-TR", {
              month: "long",
              year: "numeric",
              timeZone: "UTC",
            })}
          </strong>
          <Button onClick={() => set({ month: shiftMonth(month, 1) })} aria-label="Sonraki ay">
            ›
          </Button>
        </div>
      </div>
      {!villaId ? (
        <EmptyState title="Villa seçin">Takvimi görmek için bir villa seçin.</EmptyState>
      ) : (
        <div className="stack">
          <QueryView query={cal}>
            {(c) => {
              const conflictIds = new Set(
                c.conflicts.flatMap((x) => [x.blockId, x.externalBlockId]),
              );
              return (
                <Card>
                  {c.conflicts.length ? (
                    <div className="alert alert-warning" style={{ marginBottom: 12 }}>
                      {c.conflicts.length} harici takvim çakışması var (kırmızı çerçeveli). Kanal
                      kaydını kontrol edin.
                    </div>
                  ) : null}
                  <div className="legend" style={{ marginBottom: 8 }}>
                    <span style={{ color: "var(--primary)" }}>Onaylı</span>
                    <span style={{ color: "var(--warning)" }}>Bekleyen</span>
                    <span style={{ color: "#6b4fa1" }}>Kapatılmış</span>
                    <span style={{ color: "#5d6b78" }}>Harici</span>
                  </div>
                  <div className="cal" role="grid" aria-label="Takvim">
                    {WEEKDAYS.map((w) => (
                      <div key={w} className="cal-head">
                        {w}
                      </div>
                    ))}
                    {days.map((day) => {
                      const items = c.blocks.filter((b) => b.checkIn <= day && day < b.checkOut);
                      return (
                        <div
                          key={day}
                          className={`cal-day ${day.slice(0, 7) !== month ? "out" : ""}`}
                          role="gridcell"
                          aria-label={formatDate(day)}
                        >
                          <span className="d">{Number(day.slice(8))}</span>
                          {items.map((b) => (
                            <button
                              key={b.id}
                              type="button"
                              className={`cal-chip chip-${b.kind} ${b.status === "pending" ? "pending" : ""} ${conflictIds.has(b.id) ? "chip-conflict" : ""}`}
                              title={
                                b.kind === "reservation"
                                  ? `${b.code} · ${b.guestName}`
                                  : b.kind === "owner"
                                    ? (b.note ?? "Kapatılmış")
                                    : `${b.sourceName ?? "Harici"} ${b.summary ?? ""}`
                              }
                              onClick={() => {
                                if (b.kind === "reservation" && b.reservationId)
                                  void navigate({
                                    to: "/rezervasyonlar/$id",
                                    params: { id: b.reservationId },
                                  });
                                else if (b.kind === "owner") setBlockDialog(b);
                              }}
                            >
                              {b.kind === "reservation"
                                ? b.code
                                : b.kind === "owner"
                                  ? (b.note ?? "Kapalı")
                                  : (b.sourceName ?? "Harici")}
                            </button>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                </Card>
              );
            }}
          </QueryView>
          <SourcesCard villaId={villaId} />
        </div>
      )}
      {blockDialog ? (
        <BlockDialog
          villaId={villaId}
          block={blockDialog === "new" ? null : blockDialog}
          onClose={() => setBlockDialog(null)}
        />
      ) : null}
    </RequirePermission>
  );
}

function BlockDialog({
  villaId,
  block,
  onClose,
}: {
  villaId: string;
  block: Block | null;
  onClose: () => void;
}) {
  const can = useCan();
  const [f, setF] = useState({
    firstNight: block?.firstNight ?? todayIso(),
    lastNight: block?.lastNight ?? todayIso(),
    note: block?.note ?? "",
    source: block?.source ?? "",
  });
  const body = () => ({
    firstNight: f.firstNight,
    lastNight: f.lastNight,
    note: f.note || null,
    source: f.source || null,
  });
  const opts = { invalidate: [["calendar"], ["dashboard"]], onSuccess: onClose };
  const save = useAction(
    () =>
      block
        ? put(`/calendar/blocks/${block.id}`, body())
        : post(`/villas/${villaId}/blocks`, body()),
    { success: "Takvim güncellendi.", ...opts },
  );
  const remove = useAction(() => del(`/calendar/blocks/${block?.id}`), {
    success: "Blok kaldırıldı.",
    ...opts,
  });
  const editable = block ? can("availability.update") : can("availability.create");
  return (
    <Modal
      open
      title={block ? "Kapatılmış dönem" : "Takvimi kapat"}
      onClose={onClose}
      footer={
        <>
          {block && can("availability.delete") ? (
            <Button
              variant="danger"
              busy={remove.isPending}
              onClick={() => remove.mutate(undefined)}
            >
              Kaldır
            </Button>
          ) : null}
          <Button onClick={onClose}>Vazgeç</Button>
          {editable ? (
            <Button variant="primary" busy={save.isPending} onClick={() => save.mutate(undefined)}>
              Kaydet
            </Button>
          ) : null}
        </>
      }
    >
      <div className="grid grid-2">
        <TextField
          label="İlk gece"
          type="date"
          value={f.firstNight}
          error={save.fieldErrors["firstNight"]}
          onChange={(e) => setF({ ...f, firstNight: e.target.value })}
        />
        <TextField
          label="Son gece"
          type="date"
          value={f.lastNight}
          error={save.fieldErrors["lastNight"]}
          onChange={(e) => setF({ ...f, lastNight: e.target.value })}
        />
        <TextField
          label="Açıklama"
          placeholder="Sahip kullanımı, bakım…"
          value={f.note}
          onChange={(e) => setF({ ...f, note: e.target.value })}
        />
        <TextField
          label="Kaynak"
          value={f.source}
          onChange={(e) => setF({ ...f, source: e.target.value })}
        />
      </div>
      <p className="muted">
        Son gece dahildir; çıkış günü bir sonraki gündür. Rezervasyon veya harici takvimle çakışan
        dönem kapatılamaz.
      </p>
    </Modal>
  );
}

function SourcesCard({ villaId }: { villaId: string }) {
  const can = useCan();
  const q = useQuery({
    queryKey: ["calendar", "sources", villaId],
    queryFn: async () =>
      (await get<{ items: Source[] }>(`/villas/${villaId}/calendar-sources`)).items,
  });
  const [adding, setAdding] = useState(false);
  const [events, setEvents] = useState<Source | null>(null);
  const inv = [["calendar"]];
  const toggle = useAction(
    (s: Source) => put(`/calendar/sources/${s.id}`, { isActive: !s.isActive }),
    { success: "Kaynak güncellendi.", invalidate: inv },
  );
  const remove = useAction((s: Source) => del(`/calendar/sources/${s.id}`), {
    success: "Kaynak silindi.",
    invalidate: inv,
  });
  const sync = useAction(
    (s: Source) => post<{ upserted: number }>(`/calendar/sources/${s.id}/sync`),
    { success: (r) => `Senkronize edildi (${r.upserted} olay).`, invalidate: inv },
  );
  return (
    <Card
      title="Harici takvimler (iCal)"
      actions={
        can("availability.create") ? (
          <Button size="sm" onClick={() => setAdding(true)}>
            Takvim ekle
          </Button>
        ) : null
      }
    >
      <QueryView
        query={q}
        isEmpty={(d) => d.length === 0}
        empty={<EmptyState title="Harici takvim yok" />}
      >
        {(rows) => (
          <DataTable
            rows={rows}
            rowKey={(s) => s.id}
            columns={[
              {
                key: "name",
                header: "Ad",
                render: (s) => (
                  <span className="row">
                    {s.name} {s.kind === "kiraligim" ? <Badge tone="info">Kiraligim</Badge> : null}
                  </span>
                ),
              },
              {
                key: "state",
                header: "Durum",
                render: (s) =>
                  s.isActive ? <Badge tone="success">Açık</Badge> : <Badge>Kapalı</Badge>,
              },
              {
                key: "sync",
                header: "Son senkron",
                render: (s) =>
                  s.lastError ? (
                    <Badge tone="danger">{s.lastError}</Badge>
                  ) : (
                    formatDateTime(s.lastSuccessAt)
                  ),
              },
              {
                key: "count",
                header: "Olay",
                align: "right",
                render: (s) => s.lastEventCount ?? "—",
                hideOnMobile: true,
              },
              {
                key: "actions",
                header: "İşlem",
                render: (s) => (
                  <span className="row">
                    <Button size="sm" variant="ghost" onClick={() => setEvents(s)}>
                      Olaylar
                    </Button>
                    {s.kind === "ical" && can("availability.update") ? (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          busy={sync.isPending}
                          disabled={!s.isActive}
                          onClick={() => sync.mutate(s)}
                        >
                          Şimdi senkronize et
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => toggle.mutate(s)}>
                          {s.isActive ? "Kapat" : "Aç"}
                        </Button>
                      </>
                    ) : null}
                    {s.kind === "ical" && can("availability.delete") ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          confirm(`"${s.name}" silinsin mi? Olayları takvimden kalkar.`) &&
                          remove.mutate(s)
                        }
                      >
                        Sil
                      </Button>
                    ) : null}
                  </span>
                ),
              },
            ]}
          />
        )}
      </QueryView>
      {adding ? <AddSourceDialog villaId={villaId} onClose={() => setAdding(false)} /> : null}
      {events ? <EventsDialog source={events} onClose={() => setEvents(null)} /> : null}
    </Card>
  );
}

function AddSourceDialog({ villaId, onClose }: { villaId: string; onClose: () => void }) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const m = useAction(() => post(`/villas/${villaId}/calendar-sources`, { name, icalUrl: url }), {
    success: "Takvim eklendi.",
    invalidate: [["calendar"]],
    onSuccess: onClose,
  });
  return (
    <Modal
      open
      title="Harici takvim ekle"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" busy={m.isPending} onClick={() => m.mutate(undefined)}>
            Ekle
          </Button>
        </>
      }
    >
      <div className="stack">
        <TextField
          label="Ad"
          placeholder="Airbnb, Booking…"
          value={name}
          error={m.fieldErrors["name"]}
          onChange={(e) => setName(e.target.value)}
        />
        <TextField
          label="iCal adresi (https)"
          type="url"
          value={url}
          error={m.fieldErrors["icalUrl"]}
          onChange={(e) => setUrl(e.target.value)}
        />
        <p className="muted">
          Takvim 2 saatte bir otomatik alınır. Kanal hata verirse mevcut kayıtlar değişmez.
        </p>
      </div>
    </Modal>
  );
}

function EventsDialog({ source, onClose }: { source: Source; onClose: () => void }) {
  const can = useCan();
  const q = useQuery({
    queryKey: ["calendar", "events", source.id],
    queryFn: async () =>
      (
        await get<{
          items: {
            id: string;
            externalUid: string;
            checkIn: string;
            checkOut: string;
            summary: string | null;
            isActive: boolean;
            manuallyDeactivated: boolean;
          }[];
        }>(`/calendar/sources/${source.id}/events`)
      ).items,
  });
  const act = useAction(
    ({ id, action }: { id: string; action: "activate" | "deactivate" }) =>
      post(`/calendar/events/${id}/${action}`),
    { success: "Olay güncellendi.", invalidate: [["calendar"]] },
  );
  return (
    <Modal
      open
      wide
      title={`${source.name} — olaylar`}
      onClose={onClose}
      footer={<Button onClick={onClose}>Kapat</Button>}
    >
      <QueryView query={q} isEmpty={(d) => d.length === 0} empty={<EmptyState title="Olay yok" />}>
        {(rows) => (
          <DataTable
            rows={rows}
            rowKey={(e) => e.id}
            columns={[
              {
                key: "dates",
                header: "Tarih",
                render: (e) => `${formatDate(e.checkIn)} – ${formatDate(e.checkOut)}`,
              },
              { key: "summary", header: "Açıklama", render: (e) => e.summary ?? "—" },
              {
                key: "state",
                header: "Durum",
                render: (e) =>
                  e.isActive ? (
                    <Badge tone="success">Takvimi kapatıyor</Badge>
                  ) : (
                    <Badge>{e.manuallyDeactivated ? "Elle kapatıldı" : "Pasif"}</Badge>
                  ),
              },
              {
                key: "act",
                header: "İşlem",
                render: (e) =>
                  source.kind === "ical" && can("availability.update") ? (
                    <Checkbox
                      label="Aktif"
                      checked={e.isActive}
                      onChange={(v) =>
                        act.mutate({ id: e.id, action: v ? "activate" : "deactivate" })
                      }
                    />
                  ) : null,
              },
            ]}
          />
        )}
      </QueryView>
    </Modal>
  );
}
