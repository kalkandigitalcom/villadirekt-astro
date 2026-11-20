import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { QueryView } from "../components/states.tsx";
import { Badge, Button, Card, KeyValue } from "../components/ui.tsx";
import { del, get, patch } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDate, formatDateTime, formatMoney, type Tone } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";

export interface Offer {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  startDate: string | null;
  endDate: string | null;
  adults: number;
  children: number;
  travelGroup: string | null;
  budgetMin: number | null;
  budgetMax: number | null;
  budgetCurrency: string;
  regionTokens: string[];
  villaTypeTokens: string[];
  featureTokens: string[];
  note: string | null;
  status: "pending" | "contacted" | "closed";
  createdAt: string;
}
export interface Message {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  message: string;
  sourcePage: string | null;
  isRead: boolean;
  archivedAt: string | null;
  createdAt: string;
}

export const OFFER_STATUS: Record<Offer["status"], { label: string; tone: Tone }> = {
  pending: { label: "Bekliyor", tone: "warning" },
  contacted: { label: "İletişime geçildi", tone: "info" },
  closed: { label: "Kapandı", tone: "neutral" },
};

/** Bütçe tam TL/döviz birimi olarak tutulur (kuruş değil). */
const budget = (o: Offer) =>
  o.budgetMin === null && o.budgetMax === null
    ? "—"
    : `${o.budgetMin !== null ? formatMoney(o.budgetMin * 100, o.budgetCurrency) : "…"} – ${o.budgetMax !== null ? formatMoney(o.budgetMax * 100, o.budgetCurrency) : "…"}`;

export function OfferDetail({ id }: { id: string }) {
  const can = useCan();
  const navigate = useNavigate();
  const q = useQuery({
    queryKey: ["inquiries", "offer", id],
    queryFn: () => get<Offer>(`/inquiries/offers/${id}`),
  });
  const status = useAction(
    (s: Offer["status"]) => patch(`/inquiries/offers/${id}`, { status: s }),
    { success: "Durum güncellendi.", invalidate: [["inquiries"], ["dashboard"]] },
  );
  const remove = useAction(() => del(`/inquiries/offers/${id}`), {
    success: "Talep silindi.",
    invalidate: [["inquiries"], ["dashboard"]],
    onSuccess: () => void navigate({ to: "/teklif-talepleri" }),
  });
  return (
    <QueryView query={q}>
      {(o) => (
        <Card
          title={
            <span>
              {o.fullName}{" "}
              <Badge tone={OFFER_STATUS[o.status].tone}>{OFFER_STATUS[o.status].label}</Badge>
            </span>
          }
          actions={
            <>
              {can("inquiries.update")
                ? (Object.keys(OFFER_STATUS) as Offer["status"][])
                    .filter((s) => s !== o.status)
                    .map((s) => (
                      <Button
                        key={s}
                        size="sm"
                        busy={status.isPending && status.variables === s}
                        onClick={() => status.mutate(s)}
                      >
                        {OFFER_STATUS[s].label}
                      </Button>
                    ))
                : null}
              {can("inquiries.delete") ? (
                <Button
                  size="sm"
                  variant="danger"
                  busy={remove.isPending}
                  onClick={() =>
                    confirm("Talep kalıcı olarak silinsin mi?") && remove.mutate(undefined)
                  }
                >
                  Sil
                </Button>
              ) : null}
            </>
          }
        >
          <div className="card-body">
            <KeyValue
              items={[
                ["Telefon", o.phone ?? "—"],
                ["E-posta", o.email ?? "—"],
                [
                  "Tarih",
                  o.startDate
                    ? `${formatDate(o.startDate)} – ${o.endDate ? formatDate(o.endDate) : "…"}`
                    : "Esnek",
                ],
                [
                  "Kişi",
                  `${o.adults} yetişkin${o.children ? `, ${o.children} çocuk` : ""}${o.travelGroup ? ` (${o.travelGroup})` : ""}`,
                ],
                ["Bütçe", budget(o)],
                ["Bölge", o.regionTokens.join(", ") || "—"],
                ["Villa tipi", o.villaTypeTokens.join(", ") || "—"],
                ["Özellikler", o.featureTokens.join(", ") || "—"],
                ["Not", o.note ? <span style={{ whiteSpace: "pre-wrap" }}>{o.note}</span> : "—"],
                ["Gönderim", formatDateTime(o.createdAt)],
              ]}
            />
          </div>
        </Card>
      )}
    </QueryView>
  );
}

export function MessageDetail({ id }: { id: string }) {
  const can = useCan();
  const navigate = useNavigate();
  const q = useQuery({
    queryKey: ["inquiries", "message", id],
    queryFn: () => get<Message>(`/inquiries/messages/${id}`),
  });
  const update = useAction(
    (body: { isRead?: boolean; archived?: boolean }) => patch(`/inquiries/messages/${id}`, body),
    { invalidate: [["inquiries"], ["dashboard"]] },
  );
  const remove = useAction(() => del(`/inquiries/messages/${id}`), {
    success: "Mesaj silindi.",
    invalidate: [["inquiries"], ["dashboard"]],
    onSuccess: () => void navigate({ to: "/mesajlar" }),
  });
  // Açılan okunmamış mesaj bir kez okundu işaretlenir (yetki varsa). İşlem idempotent ve denetlenir.
  const marked = useRef(false);
  const unread = q.data && !q.data.isRead;
  useEffect(() => {
    if (unread && can("inquiries.update") && !marked.current) {
      marked.current = true;
      update.mutate({ isRead: true });
    }
  }, [unread, can, update]);
  return (
    <QueryView query={q}>
      {(m) => (
        <Card
          title={
            <span>
              {m.fullName} {m.archivedAt ? <Badge>Arşivde</Badge> : null}
            </span>
          }
          actions={
            <>
              {can("inquiries.update") ? (
                <>
                  <Button size="sm" onClick={() => update.mutate({ isRead: !m.isRead })}>
                    {m.isRead ? "Okunmadı yap" : "Okundu yap"}
                  </Button>
                  <Button size="sm" onClick={() => update.mutate({ archived: !m.archivedAt })}>
                    {m.archivedAt ? "Arşivden çıkar" : "Arşivle"}
                  </Button>
                </>
              ) : null}
              {can("inquiries.delete") ? (
                <Button
                  size="sm"
                  variant="danger"
                  busy={remove.isPending}
                  onClick={() =>
                    confirm("Mesaj kalıcı olarak silinsin mi?") && remove.mutate(undefined)
                  }
                >
                  Sil
                </Button>
              ) : null}
            </>
          }
        >
          <div className="card-body stack">
            <KeyValue
              items={[
                ["E-posta", m.email ?? "—"],
                ["Telefon", m.phone ?? "—"],
                ["Sayfa", m.sourcePage ?? "—"],
                ["Gönderim", formatDateTime(m.createdAt)],
              ]}
            />
            <p style={{ whiteSpace: "pre-wrap" }}>{m.message}</p>
          </div>
        </Card>
      )}
    </QueryView>
  );
}
