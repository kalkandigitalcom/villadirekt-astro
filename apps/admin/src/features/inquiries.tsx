import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { QueryView } from "../components/states.tsx";
import { Badge, Button, KeyValue } from "../components/ui.tsx";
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
        <article className="inq">
          <header className="inq-head">
            <span className="inq-avatar" aria-hidden>
              {initials(o.fullName)}
            </span>
            <div className="inq-who">
              <h2>{o.fullName}</h2>
              <div className="row">
                <Badge tone={OFFER_STATUS[o.status].tone}>{OFFER_STATUS[o.status].label}</Badge>
                <span className="muted inq-time">{formatDateTime(o.createdAt)}</span>
              </div>
            </div>
          </header>
          <ContactLinks phone={o.phone} email={o.email} />
          {can("inquiries.update") || can("inquiries.delete") ? (
            <div className="inq-actions" aria-label="Talep işlemleri">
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
            </div>
          ) : null}
          <section className="inq-block">
            <h3 className="pv-title">Konaklama isteği</h3>
            <dl className="inq-facts">
              <div>
                <dt>Tarih</dt>
                <dd>
                  {o.startDate
                    ? `${formatDate(o.startDate)} – ${o.endDate ? formatDate(o.endDate) : "…"}`
                    : "Esnek"}
                </dd>
              </div>
              <div>
                <dt>Kişi</dt>
                <dd>
                  {`${o.adults} yetişkin${o.children ? `, ${o.children} çocuk` : ""}${o.travelGroup ? ` (${o.travelGroup})` : ""}`}
                </dd>
              </div>
              <div>
                <dt>Bütçe</dt>
                <dd>{budget(o)}</dd>
              </div>
            </dl>
          </section>
          <section className="inq-block">
            <h3 className="pv-title">Tercihler</h3>
            <TokenRow label="Bölge" tokens={o.regionTokens} />
            <TokenRow label="Villa tipi" tokens={o.villaTypeTokens} />
            <TokenRow label="Özellikler" tokens={o.featureTokens} />
          </section>
          <section className="inq-block">
            <h3 className="pv-title">Not</h3>
            {o.note ? <p className="pv-note">{o.note}</p> : <p className="muted inq-none">—</p>}
          </section>
          <section className="inq-block">
            <h3 className="pv-title">Kayıt bilgisi</h3>
            <KeyValue
              items={[
                ["Form dili", formLocale(o.locale)],
                ["KVKK aydınlatma", privacyAck(o.privacyAcknowledgedAt)],
                ["Gönderim", formatDateTime(o.createdAt)],
              ]}
            />
          </section>
        </article>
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

function TokenRow({ label, tokens }: { label: string; tokens: string[] }) {
  return (
    <div className="token-row">
      <span className="token-label">{label}</span>
      {tokens.length ? (
        <span className="token-list">
          {tokens.map((t) => (
            <span key={t} className="token">
              {t}
            </span>
          ))}
        </span>
      ) : (
        <span className="muted">—</span>
      )}
    </div>
  );
}
