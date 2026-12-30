import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/icon.tsx";
import { QueryView } from "../../components/states.tsx";
import { Button, Modal } from "../../components/ui.tsx";
import { del, get, patch } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { formatDateTime, waited } from "../../lib/format.ts";
import { useAction } from "../../lib/mutation.ts";
import { isMasked, telHref, waNumber } from "../../lib/phone.ts";
import { formLocale, initials, privacyAck, type Message } from "../inquiries.tsx";
import "../../content.css";
import "../../offers.css";
import "../../messages.css";

const STALE = [["inquiries"], ["dashboard"], ["notifications"]];

/** Yanıtın konusu ve selamı misafirin yazdığı dilde başlar. */
const REPLY: Record<string, { subject: string; hello: string }> = {
  de: { subject: "Ihre Nachricht an uns", hello: "Guten Tag" },
  en: { subject: "Your message to us", hello: "Hello" },
  tr: { subject: "Bize yazdığınız mesaj", hello: "Merhaba" },
};
export function replyLinks(m: Pick<Message, "fullName" | "phone" | "email" | "locale">) {
  const r = REPLY[m.locale ?? "tr"] ?? { subject: "Your message to us", hello: "Hello" };
  const hello = encodeURIComponent(`${r.hello} ${m.fullName},\n\n`);
  const phone = m.phone && !isMasked(m.phone) ? m.phone : null;
  const wa = phone ? waNumber(phone) : "";
  return {
    call: phone ? telHref(phone) : null,
    whatsapp: wa ? `https://wa.me/${wa}?text=${hello}` : null,
    mail:
      m.email && !isMasked(m.email)
        ? `mailto:${m.email}?subject=${encodeURIComponent(r.subject)}&body=${hello}`
        : null,
  };
}

/** Mesajın tamamı ve yanıt düğmeleri. `onGone`: arşivlenince ya da silinince listeye dönülür. */
export function MessageView({ id, onGone }: { id: string; onGone: () => void }) {
  const can = useCan();
  const [asking, setAsking] = useState(false);
  const q = useQuery({
    queryKey: ["inquiries", "message", id],
    queryFn: () => get<Message>(`/inquiries/messages/${id}`),
  });
  const read = useAction((isRead: boolean) => patch(`/inquiries/messages/${id}`, { isRead }), {
    invalidate: STALE,
  });
  const archive = useAction(
    (archived: boolean) => patch<Message>(`/inquiries/messages/${id}`, { archived }),
    {
      success: (r) => (r.archivedAt ? "Mesaj arşive taşındı." : "Mesaj gelen kutusuna taşındı."),
      invalidate: STALE,
      onSuccess: onGone,
    },
  );
  const remove = useAction(() => del(`/inquiries/messages/${id}`), {
    success: "Mesaj silindi.",
    invalidate: [["inquiries", "messages"], ["dashboard"], ["notifications"]],
    onSuccess: onGone,
  });
  // Açılan okunmamış mesaj bir kez okundu işaretlenir (yetki varsa).
  const marked = useRef(false);
  const unread = q.data && !q.data.isRead;
  useEffect(() => {
    if (unread && can("inquiries.update") && !marked.current) {
      marked.current = true;
      read.mutate(true);
    }
  }, [unread, can, read]);
  return (
    <QueryView query={q}>
      {(m) => {
        const to = replyLinks(m);
        return (
          <article className="ms-view">
            <header className="of-head">
              <span className="inq-avatar" aria-hidden>
                {initials(m.fullName)}
              </span>
              <div>
                <h2>{m.fullName}</h2>
                <p title={formatDateTime(m.createdAt)}>
                  {waited(m.createdAt)} önce
                  {m.locale && m.locale !== "tr" ? `, ${formLocale(m.locale)} yazdı` : ""}
                  {m.archivedAt ? ", arşivde" : ""}
                </p>
              </div>
            </header>
            <p className="ms-text">{m.message}</p>
            {to.call || to.mail ? (
              <nav
                className="vl-actions vl-quick of-quick ms-reply"
                aria-label={`${m.fullName} yanıtla`}
              >
                {to.whatsapp ? (
                  <a href={to.whatsapp} target="_blank" rel="noopener" className="is-wa">
                    <Icon name="chat" /> WhatsApp’tan yanıtla
                  </a>
                ) : null}
                {to.mail ? (
                  <a href={to.mail} className="is-cal">
                    <Icon name="mail" /> E-postayla yanıtla
                  </a>
                ) : null}
                {to.call ? (
                  <a href={to.call} className="is-call">
                    <Icon name="phone" /> Ara
                  </a>
                ) : null}
              </nav>
            ) : null}
            <dl className="of-record">
              {m.phone ? (
                <div>
                  <dt>Telefon</dt>
                  <dd>{m.phone}</dd>
                </div>
              ) : null}
              {m.email ? (
                <div>
                  <dt>E-posta</dt>
                  <dd>{m.email}</dd>
                </div>
              ) : null}
              <div>
                <dt>Gönderim</dt>
                <dd>{formatDateTime(m.createdAt)}</dd>
              </div>
              <div>
                <dt>Yazdığı dil</dt>
                <dd>{m.locale ? formLocale(m.locale) : "Bilinmiyor"}</dd>
              </div>
              <div>
                <dt>KVKK aydınlatma</dt>
                <dd>{privacyAck(m.privacyAcknowledgedAt)}</dd>
              </div>
            </dl>
            {can("inquiries.update") || can("inquiries.delete") ? (
              <div className="fq-actions" role="group" aria-label="Mesaj işlemleri">
                {can("inquiries.update") ? (
                  <>
                    <button
                      type="button"
                      className="is-edit"
                      disabled={archive.isPending}
                      onClick={() => archive.mutate(!m.archivedAt)}
                    >
                      <Icon name={m.archivedAt ? "arrow-up" : "check"} size={17} />
                      {m.archivedAt ? "Arşivden çıkar" : "Arşivle"}
                    </button>
                    <button
                      type="button"
                      disabled={read.isPending}
                      onClick={() => read.mutate(!m.isRead)}
                    >
                      <Icon name="mail" size={17} />
                      {m.isRead ? "Okunmadı yap" : "Okundu yap"}
                    </button>
                  </>
                ) : null}
                {can("inquiries.delete") ? (
                  <button
                    type="button"
                    className="is-del"
                    aria-label={`${m.fullName}: mesajı sil`}
                    title="Sil"
                    onClick={() => setAsking(true)}
                  >
                    <Icon name="trash" size={17} />
                  </button>
                ) : null}
              </div>
            ) : null}
            {asking ? (
              <Modal
                open
                title="Mesaj silinsin mi?"
                onClose={() => setAsking(false)}
                footer={
                  <>
                    <Button onClick={() => setAsking(false)}>Vazgeç</Button>
                    <Button
                      variant="danger"
                      busy={remove.isPending}
                      onClick={() => remove.mutate(undefined)}
                    >
                      Mesajı sil
                    </Button>
                  </>
                }
              >
                <p>
                  {m.fullName} adlı kişinin mesajı ve iletişim bilgileri kalıcı olarak silinir.
                  İşiniz bittiyse silmeden arşivleyebilirsiniz.
                </p>
              </Modal>
            ) : null}
          </article>
        );
      }}
    </QueryView>
  );
}
