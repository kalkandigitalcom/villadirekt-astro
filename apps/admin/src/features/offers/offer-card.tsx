import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Icon } from "../../components/icon.tsx";
import { Button, Modal } from "../../components/ui.tsx";
import { del, patch } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { formatDateTime, formatMoneyShort, todayIso } from "../../lib/format.ts";
import { useAction } from "../../lib/mutation.ts";
import { isMasked, telHref, waNumber } from "../../lib/phone.ts";
import { formLocale, initials, OFFER_STATUS, privacyAck, type Offer } from "../inquiries.tsx";

const HOUR = 3_600_000;
/** "5 dakika", "3 saat", "2 gün" */
export function waited(from: string, now = Date.now()): string {
  const ms = Math.max(0, now - Date.parse(from));
  if (ms < HOUR) return `${Math.max(1, Math.round(ms / 60_000))} dakika`;
  if (ms < 24 * HOUR) return `${Math.floor(ms / HOUR)} saat`;
  return `${Math.floor(ms / (24 * HOUR))} gün`;
}

/** "5 dakikadır", "3 saattir", "2 gündür" */
export const waitingSince = (from: string, now?: number) =>
  waited(from, now)
    .replace(/dakika$/, "dakikadır")
    .replace(/saat$/, "saattir")
    .replace(/gün$/, "gündür");

const DAY = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "UTC" });
const WEEKDAY = new Intl.DateTimeFormat("tr-TR", { weekday: "long", timeZone: "UTC" });
const utc = (d: string) => new Date(`${d}T00:00:00Z`);

/** Bütçe tam para birimi olarak tutulur (kuruş değil). */
export function budgetText(o: Offer): string | null {
  const m = (v: number) => formatMoneyShort(v * 100, o.budgetCurrency);
  if (o.budgetMin !== null && o.budgetMax !== null) return `${m(o.budgetMin)} – ${m(o.budgetMax)}`;
  if (o.budgetMax !== null) return `En çok ${m(o.budgetMax)}`;
  if (o.budgetMin !== null) return `En az ${m(o.budgetMin)}`;
  return null;
}
export const peopleText = (o: Offer) =>
  `${o.adults} yetişkin${o.children ? `, ${o.children} çocuk` : ""}`;

/** Teklif talebi: ne istediği, nasıl ulaşılacağı ve sonraki adım tek kartta. `full`: ayrıntı sayfası. */
export function OfferCard({
  o,
  index = 0,
  full = false,
  onDeleted,
}: {
  o: Offer;
  index?: number;
  full?: boolean;
  onDeleted?: () => void;
}) {
  const can = useCan();
  const [asking, setAsking] = useState(false);
  const status = useAction(
    (s: Offer["status"]) => patch(`/inquiries/offers/${o.id}`, { status: s }),
    {
      success: "Durum güncellendi.",
      invalidate: [["inquiries"], ["dashboard"], ["notifications"]],
    },
  );
  const remove = useAction(() => del(`/inquiries/offers/${o.id}`), {
    success: "Talep silindi.",
    invalidate: [["inquiries"], ["dashboard"], ["notifications"]],
    onSuccess: () => {
      setAsking(false);
      onDeleted?.();
    },
  });
  const nights =
    o.startDate && o.endDate
      ? Math.round((utc(o.endDate).getTime() - utc(o.startDate).getTime()) / (24 * HOUR))
      : null;
  const past = Boolean(o.startDate && o.startDate < todayIso());
  const money = budgetText(o);
  const wishes = [...o.regionTokens, ...o.villaTypeTokens, ...o.featureTokens];
  const phone = o.phone && !isMasked(o.phone) ? o.phone : null;
  const email = o.email && !isMasked(o.email) ? o.email : null;
  const wa = phone ? waNumber(phone) : "";
  const canFind = can("villas.view") && can("villas.update", "reservations.create");
  const Name = full ? "h2" : "h3";
  return (
    <article
      className={`of-card is-${o.status}`}
      style={{ ["--i" as string]: Math.min(index, 10) }}
    >
      <header className="of-head">
        <span className="inq-avatar" aria-hidden>
          {initials(o.fullName)}
        </span>
        <div>
          <Name>
            {full ? (
              o.fullName
            ) : (
              <Link to="/teklif-talepleri/$id" params={{ id: o.id }}>
                {o.fullName}
              </Link>
            )}
          </Name>
          <p title={formatDateTime(o.createdAt)}>
            {o.status === "pending" ? (
              <b>{waitingSince(o.createdAt)} bekliyor</b>
            ) : (
              `${waited(o.createdAt)} önce geldi`
            )}
            {o.locale && o.locale !== "tr" ? `, ${formLocale(o.locale)} yazdı` : ""}
          </p>
        </div>
      </header>

      <div className="of-stay">
        {o.startDate ? (
          <>
            <span>
              <b>{DAY.format(utc(o.startDate))}</b>
              <small>{WEEKDAY.format(utc(o.startDate))}</small>
            </span>
            <span className="of-nights">
              {past ? "Tarihi geçti" : nights ? `${nights} gece` : "Çıkış açık"}
            </span>
            <span>
              <b>{o.endDate ? DAY.format(utc(o.endDate)) : "?"}</b>
              <small>
                {o.endDate ? `${WEEKDAY.format(utc(o.endDate))}, ${o.endDate.slice(0, 4)}` : ""}
              </small>
            </span>
          </>
        ) : (
          <span>
            <b>Tarih esnek</b>
            <small>Gün seçmemiş</small>
          </span>
        )}
      </div>

      <dl className="of-facts">
        <div>
          <dt>Kişi</dt>
          <dd>
            {peopleText(o)}
            {o.travelGroup ? <small> ({o.travelGroup})</small> : null}
          </dd>
        </div>
        <div>
          <dt>Bütçe</dt>
          <dd>{money ?? "Belirtmemiş"}</dd>
        </div>
      </dl>

      {wishes.length ? (
        <ul className="of-wishes" aria-label="İstekleri">
          {o.regionTokens.map((t) => (
            <li key={`r${t}`} className="is-region">
              {t}
            </li>
          ))}
          {[...o.villaTypeTokens, ...o.featureTokens].map((t) => (
            <li key={`f${t}`}>{t}</li>
          ))}
        </ul>
      ) : null}
      {o.note ? (
        <blockquote className={`of-note ${full ? "" : "is-cut"}`}>{o.note}</blockquote>
      ) : null}

      <div className="of-foot">
        {canFind && o.status !== "closed" ? (
          <Link to="/paylasim-listeleri" search={{ talep: o.id }} className="of-find">
            <Icon name="home" size={18} /> Uygun villaları bul
          </Link>
        ) : null}
        {phone || email ? (
          <nav className="vl-actions vl-quick of-quick" aria-label={`${o.fullName} iletişim`}>
            {phone ? (
              <a href={telHref(phone)} className="is-call" title={phone}>
                <Icon name="phone" /> Ara
              </a>
            ) : null}
            {wa ? (
              <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener" className="is-wa">
                <Icon name="chat" /> WhatsApp
              </a>
            ) : null}
            {email ? (
              <a href={`mailto:${email}`} className="is-cal" title={email}>
                <Icon name="mail" /> E-posta
              </a>
            ) : null}
          </nav>
        ) : o.phone || o.email ? (
          <p className="of-masked">{[o.phone, o.email].filter(Boolean).join(", ")}</p>
        ) : null}
        {can("inquiries.update") || can("inquiries.delete") ? (
          <div className="of-status" role="group" aria-label="Talep işlemleri">
            {can("inquiries.update")
              ? (Object.keys(OFFER_STATUS) as Offer["status"][]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={`is-${s}`}
                    aria-pressed={o.status === s}
                    disabled={status.isPending}
                    onClick={() => o.status !== s && status.mutate(s)}
                  >
                    {OFFER_STATUS[s].label}
                  </button>
                ))
              : null}
            {can("inquiries.delete") ? (
              <button
                type="button"
                className="of-del"
                aria-label={`${o.fullName}: talebi sil`}
                title="Sil"
                onClick={() => setAsking(true)}
              >
                <Icon name="trash" size={16} />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {full ? (
        <dl className="of-record">
          {o.phone ? (
            <div>
              <dt>Telefon</dt>
              <dd>{o.phone}</dd>
            </div>
          ) : null}
          {o.email ? (
            <div>
              <dt>E-posta</dt>
              <dd>{o.email}</dd>
            </div>
          ) : null}
          <div>
            <dt>Gönderim</dt>
            <dd>{formatDateTime(o.createdAt)}</dd>
          </div>
          <div>
            <dt>Form dili</dt>
            <dd>{formLocale(o.locale)}</dd>
          </div>
          <div>
            <dt>KVKK aydınlatma</dt>
            <dd>{privacyAck(o.privacyAcknowledgedAt)}</dd>
          </div>
        </dl>
      ) : null}

      {asking ? (
        <Modal
          open
          title="Talep silinsin mi?"
          onClose={() => setAsking(false)}
          footer={
            <>
              <Button onClick={() => setAsking(false)}>Vazgeç</Button>
              <Button
                variant="danger"
                busy={remove.isPending}
                onClick={() => remove.mutate(undefined)}
              >
                Talebi sil
              </Button>
            </>
          }
        >
          <p>
            {o.fullName} adlı kişinin talebi ve iletişim bilgileri kalıcı olarak silinir. İşiniz
            bittiyse silmeden “Kapandı” yapabilirsiniz.
          </p>
        </Modal>
      ) : null}
    </article>
  );
}
