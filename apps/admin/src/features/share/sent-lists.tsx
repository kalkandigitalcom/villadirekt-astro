import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { StatusTabs } from "../../components/filters.tsx";
import { Icon } from "../../components/icon.tsx";
import { EmptyState, QueryView } from "../../components/states.tsx";
import { Button, Modal } from "../../components/ui.tsx";
import { get, post } from "../../lib/api.ts";
import { formatDateTime } from "../../lib/format.ts";
import { useAction } from "../../lib/mutation.ts";
import { useVillaOptions, villaLabel } from "../reservations/hooks.ts";
import { stayText } from "./finder.tsx";

export interface SentList {
  id: string;
  title: string | null;
  note: string | null;
  villaIds: string[];
  /** Eski listelerde null. */
  stay?: { checkIn: string | null; checkOut: string | null; guests: number | null } | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}
type Tab = "all" | "active" | "expired" | "revoked";
const LABEL = { active: "Açık", expired: "Süresi doldu", revoked: "İptal edildi" } as const;
const SHOWN = 5;
export const listState = (r: SentList, now: number): Exclude<Tab, "all"> =>
  r.revokedAt ? "revoked" : r.expiresAt && Date.parse(r.expiresAt) <= now ? "expired" : "active";

export const useSentLists = () =>
  useQuery({
    queryKey: ["shared-lists"],
    queryFn: async () => (await get<{ items: SentList[] }>("/shared-lists")).items,
  });

/** Gönderilen listeler: kime, hangi tarihler, hangi villalar; açık bağlantı iptal edilebilir. */
export function SentLists({ canCancel, onNew }: { canCancel: boolean; onNew: () => void }) {
  const q = useSentLists();
  const villas = useVillaOptions();
  const names = useMemo(
    () => new Map((villas.data ?? []).map((v) => [v.id, villaLabel(v)])),
    [villas.data],
  );
  const [tab, setTab] = useState<Tab>("all");
  const [cancelling, setCancelling] = useState<SentList | null>(null);
  const revoke = useAction((id: string) => post(`/shared-lists/${id}/revoke`), {
    success: "Bağlantı iptal edildi.",
    invalidate: [["shared-lists"]],
    onSuccess: () => setCancelling(null),
  });
  const now = Date.now();
  return (
    <>
      <QueryView
        query={q}
        isEmpty={(d) => d.length === 0}
        empty={
          <EmptyState title="Henüz liste göndermediniz">
            <Button variant="primary" onClick={onNew}>
              Villa seçmeye başla
            </Button>
          </EmptyState>
        }
      >
        {(rows) => {
          const count = (t: Tab) => rows.filter((r) => listState(r, now) === t).length;
          const shown = rows.filter((r) => tab === "all" || listState(r, now) === tab);
          return (
            <div className="stack">
              <StatusTabs<Tab>
                label="Liste durumu"
                value={tab}
                onChange={(v) => setTab(v ?? "all")}
                options={[
                  { value: "all", label: "Tümü", count: rows.length },
                  { value: "active", label: LABEL.active, count: count("active") },
                  { value: "expired", label: LABEL.expired, count: count("expired") },
                  { value: "revoked", label: LABEL.revoked, count: count("revoked") },
                ]}
              />
              {shown.length === 0 ? (
                <EmptyState title="Bu durumda liste yok" />
              ) : (
                <ul className="sl-grid">
                  {shown.map((r) => {
                    const state = listState(r, now);
                    const s = r.stay;
                    return (
                      <li key={r.id} className={`sl-card is-${state}`}>
                        <div className="sl-head">
                          <strong>{r.title ?? "Başlıksız liste"}</strong>
                          <span className="sl-state">{LABEL[state]}</span>
                        </div>
                        <p className="sl-stay">
                          <Icon name="calendar" size={16} />
                          {s?.checkIn && s.checkOut
                            ? stayText({ checkIn: s.checkIn, checkOut: s.checkOut })
                            : "Tarihsiz"}
                          {s?.guests ? `, ${s.guests} kişi` : ""}
                        </p>
                        {r.note ? <p className="sl-note">{r.note}</p> : null}
                        <ul className="sl-villas" aria-label={`${r.villaIds.length} villa`}>
                          {r.villaIds.slice(0, SHOWN).map((id) => (
                            <li key={id}>{names.get(id) ?? "Silinmiş villa"}</li>
                          ))}
                          {r.villaIds.length > SHOWN ? (
                            <li>+{r.villaIds.length - SHOWN} villa</li>
                          ) : null}
                        </ul>
                        <div className="sl-foot">
                          <span>
                            {formatDateTime(r.createdAt)} gönderildi
                            {state === "active" ? (
                              <>
                                <br />
                                {r.expiresAt
                                  ? `${formatDateTime(r.expiresAt)} kapanacak`
                                  : "Süresiz açık"}
                              </>
                            ) : null}
                          </span>
                          {canCancel && state === "active" ? (
                            <Button size="sm" onClick={() => setCancelling(r)}>
                              İptal et
                            </Button>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        }}
      </QueryView>
      {cancelling ? (
        <Modal
          open
          title="Bağlantı iptal edilsin mi?"
          onClose={() => setCancelling(null)}
          footer={
            <>
              <Button onClick={() => setCancelling(null)}>Vazgeç</Button>
              <Button
                variant="danger"
                busy={revoke.isPending}
                onClick={() => revoke.mutate(cancelling.id)}
              >
                Bağlantıyı iptal et
              </Button>
            </>
          }
        >
          <p>
            {cancelling.title ? `“${cancelling.title}” listesini` : "Bu listeyi"} müşteri artık
            açamaz. Geri alınamaz, gerekirse yeni liste gönderirsiniz.
          </p>
        </Modal>
      ) : null}
    </>
  );
}
