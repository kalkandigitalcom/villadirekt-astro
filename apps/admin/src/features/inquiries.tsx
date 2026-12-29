import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { QueryView } from "../components/states.tsx";
import { Badge, Button, KeyValue } from "../components/ui.tsx";
import { del, get, patch } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDateTime, type Tone } from "../lib/format.ts";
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
  /** Faz 8.5: formun gönderildiği site dili; öncesindeki kayıtlarda null. */
  locale?: string | null;
  /** Faz 8.5: KVKK aydınlatma metninin okunduğu an; öncesindeki kayıtlarda null. */
  privacyAcknowledgedAt?: string | null;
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
  locale?: string | null;
  privacyAcknowledgedAt?: string | null;
  isRead: boolean;
  archivedAt: string | null;
  createdAt: string;
}

export const OFFER_STATUS: Record<Offer["status"], { label: string; tone: Tone }> = {
  pending: { label: "Bekliyor", tone: "warning" },
  contacted: { label: "İletişime geçildi", tone: "info" },
  closed: { label: "Kapandı", tone: "neutral" },
};

const LOCALE_LABEL: Record<string, string> = { tr: "Türkçe", en: "İngilizce", de: "Almanca" };
/** Form dili (misafire giden otomatik mail bu dilde). */
export const formLocale = (l: string | null | undefined) =>
  l ? (LOCALE_LABEL[l] ?? l.toUpperCase()) : "—";
/** KVKK aydınlatma onayı: Faz 8.5 öncesi kayıtlarda onay kaydı tutulmuyordu. */
export const privacyAck = (at: string | null | undefined) =>
  at ? `Onaylandı (${formatDateTime(at)})` : "Kayıt yok (eski form)";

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
        <article className="inq">
          <header className="inq-head">
            <span className="inq-avatar" aria-hidden>
              {initials(m.fullName)}
            </span>
            <div className="inq-who">
              <h2>{m.fullName}</h2>
              <div className="row">
                {m.archivedAt ? <Badge>Arşivde</Badge> : null}
                {!m.isRead ? <Badge tone="warning">Yeni</Badge> : null}
                <span className="muted inq-time">{formatDateTime(m.createdAt)}</span>
              </div>
            </div>
          </header>
          <ContactLinks phone={m.phone} email={m.email} />
          {can("inquiries.update") || can("inquiries.delete") ? (
            <div className="inq-actions" aria-label="Mesaj işlemleri">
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
            </div>
          ) : null}
          <section className="inq-block">
            <h3 className="pv-title">Mesaj</h3>
            <p className="inq-message">{m.message}</p>
          </section>
          <section className="inq-block">
            <h3 className="pv-title">Kayıt bilgisi</h3>
            <KeyValue
              items={[
                ["Sayfa", m.sourcePage ?? "—"],
                ["Form dili", formLocale(m.locale)],
                ["KVKK aydınlatma", privacyAck(m.privacyAcknowledgedAt)],
                ["Gönderim", formatDateTime(m.createdAt)],
              ]}
            />
          </section>
        </article>
      )}
    </QueryView>
  );
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toLocaleUpperCase("tr"))
    .join("");

/** Telefon ve e-posta: maskeli değerlerde bağlantı verilmez (yalnız metin). */
function ContactLinks({ phone, email }: { phone: string | null; email: string | null }) {
  if (!phone && !email) return null;
  const masked = (v: string) => v.includes("*");
  return (
    <div className="inq-contact">
      {phone ? (
        masked(phone) ? (
          <span className="inq-chip">{phone}</span>
        ) : (
          <a className="inq-chip" href={`tel:${phone.replace(/\s+/g, "")}`}>
            {phone}
          </a>
        )
      ) : null}
      {email ? (
        masked(email) ? (
          <span className="inq-chip">{email}</span>
        ) : (
          <a className="inq-chip" href={`mailto:${email}`}>
            {email}
          </a>
        )
      ) : null}
    </div>
  );
}
