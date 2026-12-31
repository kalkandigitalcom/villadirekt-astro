import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { Icon } from "../../components/icon.tsx";
import { QueryView } from "../../components/states.tsx";
import { Button, Modal } from "../../components/ui.tsx";
import { get } from "../../lib/api.ts";
import { useMe } from "../../lib/auth.ts";
import type { Reservation } from "./types.ts";

interface Voucher {
  code: string;
  status: Reservation["status"];
  locale: "tr" | "de" | "en";
  villaTitle: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  guestName: string;
  guests: number | null;
  showPayment: boolean;
  totalMinor: number;
  paidMinor: number;
  balanceMinor: number;
  depositMinor: number | null;
}

/** Belge misafirin dilindedir; panelin dili değil. */
const TEXT = {
  tr: {
    title: "Rezervasyon belgesi",
    code: "Rezervasyon numarası",
    guest: "Misafir",
    guests: "Kişi sayısı",
    checkIn: "Giriş",
    checkOut: "Çıkış",
    nights: (n: number) => `${n} gece`,
    total: "Toplam tutar",
    paid: "Ödenen",
    balance: "Kalan",
    deposit: "Hasar depozitosu (toplama dahil değil)",
    status: {
      pending: "Onay bekliyor",
      confirmed: "Onaylandı",
      cancelled: "İptal edildi",
      rejected: "Onaylanmadı",
    },
  },
  de: {
    title: "Buchungsübersicht",
    code: "Buchungsnummer",
    guest: "Gast",
    guests: "Personen",
    checkIn: "Anreise",
    checkOut: "Abreise",
    nights: (n: number) => (n === 1 ? "1 Nacht" : `${n} Nächte`),
    total: "Gesamtbetrag",
    paid: "Bezahlt",
    balance: "Restbetrag",
    deposit: "Kaution (nicht im Gesamtbetrag enthalten)",
    status: {
      pending: "Bestätigung ausstehend",
      confirmed: "Bestätigt",
      cancelled: "Storniert",
      rejected: "Nicht bestätigt",
    },
  },
  en: {
    title: "Booking summary",
    code: "Booking number",
    guest: "Guest",
    guests: "Guests",
    checkIn: "Check-in",
    checkOut: "Check-out",
    nights: (n: number) => (n === 1 ? "1 night" : `${n} nights`),
    total: "Total",
    paid: "Paid",
    balance: "Balance due",
    deposit: "Damage deposit (not included in the total)",
    status: {
      pending: "Awaiting confirmation",
      confirmed: "Confirmed",
      cancelled: "Cancelled",
      rejected: "Not confirmed",
    },
  },
} as const;
const REGION = { tr: "tr-TR", de: "de-DE", en: "en-GB" } as const;

/** Yalnız belgeyi yazdırır: kopyası gövdeye eklenir, sayfanın gerisi baskıda gizlenir (reservation-detail.css). */
function printOnly(el: HTMLElement | null) {
  if (!el) return;
  const copy = el.cloneNode(true) as HTMLElement;
  copy.classList.add("is-print");
  document.body.append(copy);
  document.body.classList.add("printing-doc");
  try {
    window.print();
  } finally {
    document.body.classList.remove("printing-doc");
    copy.remove();
  }
}

export function DocumentDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const paper = useRef<HTMLElement>(null);
  const site = useMe()
    .data?.siteUrl?.replace(/^https?:\/\//, "")
    .replace(/\/$/, "");
  const q = useQuery({
    queryKey: ["voucher", id],
    queryFn: () => get<Voucher>(`/reservations/${id}/voucher`),
  });
  return (
    <Modal
      open
      wide
      title="Rezervasyon belgesi"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Kapat</Button>
          <Button variant="primary" disabled={!q.data} onClick={() => printOnly(paper.current)}>
            Yazdır veya PDF kaydet
          </Button>
        </>
      }
    >
      <QueryView query={q}>
        {(v) => {
          const t = TEXT[v.locale] ?? TEXT.tr;
          const region = REGION[v.locale] ?? REGION.tr;
          const day = (iso: string, o: Intl.DateTimeFormatOptions) =>
            new Date(`${iso}T00:00:00Z`).toLocaleDateString(region, { ...o, timeZone: "UTC" });
          const money = (minor: number) =>
            new Intl.NumberFormat(region, { style: "currency", currency: "TRY" }).format(
              minor / 100,
            );
          const date = (label: string, iso: string) => (
            <p>
              <small>{label}</small>
              <b>{day(iso, { day: "numeric", month: "long", year: "numeric" })}</b>
              <span>{day(iso, { weekday: "long" })}</span>
            </p>
          );
          return (
            <article className="rdoc" lang={v.locale} ref={paper}>
              <header>
                <strong>{site}</strong>
                <span className={`is-${v.status}`}>
                  {v.status === "confirmed" ? <Icon name="check" size={16} /> : null}
                  {t.status[v.status]}
                </span>
              </header>
              <h3>{t.title}</h3>
              <p className="rdoc-villa">{v.villaTitle}</p>
              <div className="rdoc-dates">
                {date(t.checkIn, v.checkIn)}
                <em>{t.nights(v.nights)}</em>
                {date(t.checkOut, v.checkOut)}
              </div>
              <dl>
                <div>
                  <dt>{t.code}</dt>
                  <dd>{v.code}</dd>
                </div>
                <div>
                  <dt>{t.guest}</dt>
                  <dd>{v.guestName}</dd>
                </div>
                {v.guests ? (
                  <div>
                    <dt>{t.guests}</dt>
                    <dd>{v.guests}</dd>
                  </div>
                ) : null}
              </dl>
              {v.showPayment ? (
                <dl className="rdoc-money">
                  <div>
                    <dt>{t.total}</dt>
                    <dd>{money(v.totalMinor)}</dd>
                  </div>
                  <div>
                    <dt>{t.paid}</dt>
                    <dd>{money(v.paidMinor)}</dd>
                  </div>
                  <div className="is-balance">
                    <dt>{t.balance}</dt>
                    <dd>{money(v.balanceMinor)}</dd>
                  </div>
                  {v.depositMinor ? (
                    <div>
                      <dt>{t.deposit}</dt>
                      <dd>{money(v.depositMinor)}</dd>
                    </div>
                  ) : null}
                </dl>
              ) : null}
            </article>
          );
        }}
      </QueryView>
    </Modal>
  );
}
