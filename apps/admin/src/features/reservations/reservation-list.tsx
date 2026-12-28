import { Link } from "@tanstack/react-router";
import type { MouseEvent } from "react";
import { dayMonth } from "../../components/filters.tsx";
import { Icon } from "../../components/icon.tsx";
import { useCan } from "../../lib/auth.ts";
import { formatMoneyShort, RESERVATION_STATUS, todayIso } from "../../lib/format.ts";
import { useMorphOpen } from "../../lib/morph.ts";
import { VillaMedia } from "../villas/villa-list.tsx";
import type { Reservation } from "./types.ts";
import "../../reservations.css";

const DAY = 86_400_000;
const days = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
const weekday = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("tr-TR", { weekday: "long", timeZone: "UTC" });

/** Konaklamanın bugüne göre yeri. Onaylanmamış ya da kapanmış kayıtta "konaklıyor" denmez. */
export function stayMoment(
  r: Pick<Reservation, "status" | "checkIn" | "checkOut">,
  today: string,
): string {
  const until = days(today, r.checkIn);
  if (until > 1) return `Girişe ${until} gün`;
  if (until === 1) return "Giriş yarın";
  if (r.checkOut < today) return "Tarihi geçti";
  if (r.status !== "confirmed") return until === 0 ? "Giriş tarihi bugün" : "Giriş tarihi geçti";
  if (until === 0) return "Bugün giriş";
  return r.checkOut === today ? "Bugün çıkış" : "Şu an konaklıyor";
}

/**
 * Rezervasyonlar, Villalar listesiyle aynı dilde alt alta satırlar. Işık kuralı ortaktır: onaylı rezervasyonun
 * geceleri (ve fotoğrafsız villanın çizimindeki pencereler) yanar; bekleyen talep takvimi kapatmadığı için sönüktür.
 */
export function ReservationList({
  rows,
  villaName,
}: {
  rows: Reservation[];
  villaName: (id: string) => string;
}) {
  const { openingId, open } = useMorphOpen("/rezervasyonlar/$id", "reservation", "/reservations");
  const today = todayIso();
  return (
    <ul className="vl-list rl-list">
      {rows.map((r, i) => (
        <li
          key={r.id}
          className={i < 6 ? "vl-row is-first" : "vl-row"}
          style={{ ["--i" as string]: i }}
        >
          <ReservationCard
            r={r}
            villa={villaName(r.villaId)}
            today={today}
            opening={openingId === r.id}
            onOpen={open}
          />
        </li>
      ))}
    </ul>
  );
}

function ReservationCard({
  r,
  villa,
  today,
  opening,
  onOpen,
}: {
  r: Reservation;
  villa: string;
  today: string;
  opening: boolean;
  onOpen: (e: MouseEvent, id: string) => void;
}) {
  const can = useCan();
  const a = dayMonth(r.checkIn);
  const b = dayMonth(r.checkOut);
  const paid = r.totalTryMinor > 0 ? Math.min(1, r.paidTryMinor / r.totalTryMinor) : 0;
  const balance = Math.max(0, r.totalTryMinor - r.paidTryMinor);
  const facts = [
    r.guests ? `${r.guests} kişi` : null,
    r.children ? `${r.children} çocuk` : null,
    r.poolHeatingRequested ? "Havuz ısıtma" : null,
  ].filter((x) => x !== null);
  const callable = !r.piiMasked && r.phone;
  // WhatsApp yalnız ülke kodlu numarada (kodsuz numara yanlış kişiye gidebilir).
  const wa = callable && /^(\+|00)/.test(r.phone.trim()) ? r.phone.replace(/^\s*00|\D/g, "") : "";
  return (
    <article
      className={`vl-card rl-card rl-${r.status}`}
      style={opening ? { viewTransitionName: "rez-hero" } : undefined}
    >
      <Link
        to="/rezervasyonlar/$id"
        params={{ id: r.id }}
        className="vl-link rl-link"
        onClick={(e) => onOpen(e, r.id)}
      >
        <VillaMedia
          id={r.villaId}
          photos={r.villaPhotoUrl ? [r.villaPhotoUrl] : r.villaCoverUrl ? [r.villaCoverUrl] : []}
          bedrooms={r.villaBedrooms ?? null}
          dark={r.status !== "confirmed"}
        />
        <span className="vl-info rl-info">
          <span className="vl-region">{villa}</span>
          <strong className="vl-name">{r.guestName}</strong>
          {facts.length ? (
            <span className="vl-facts">
              {facts.map((f) => (
                <span key={f}>{f}</span>
              ))}
            </span>
          ) : null}
          <span className="rl-code">
            {r.code}
            <span>{r.source === "public" ? "Siteden geldi" : "Panelden girildi"}</span>
          </span>
        </span>
        <span className="rl-stay">
          <span className="rl-ends">
            <span>
              <b>
                {a.day} {a.month}
              </b>
              {weekday(r.checkIn)}
            </span>
            <span className="sr-only">–</span>
            <span>
              <b>
                {b.day} {b.month}
              </b>
              {weekday(r.checkOut)}
            </span>
          </span>
          <span
            className="vl-windows rl-windows"
            style={{ ["--n" as string]: Math.max(1, r.nights) }}
            aria-hidden
          >
            <span style={{ left: 0, width: "100%" }} />
          </span>
          <span className="rl-when">
            <span>
              {r.nights} gece, {b.year}
            </span>
            {r.status === "cancelled" || r.status === "rejected" ? null : (
              <b>{stayMoment(r, today)}</b>
            )}
          </span>
        </span>
        <span className="rl-money">
          <span className="rl-state">{RESERVATION_STATUS[r.status]?.label ?? r.status}</span>
          <span className="rl-total">{formatMoneyShort(r.totalTryMinor)}</span>
          <span className="rl-bar" aria-hidden>
            <span style={{ transform: `scaleX(${paid})` }} />
          </span>
          <span className="rl-paid">
            {r.paidTryMinor <= 0
              ? "Ödeme alınmadı"
              : balance === 0
                ? "Tamamı ödendi"
                : `${formatMoneyShort(r.paidTryMinor)} ödendi, ${formatMoneyShort(balance)} bakiye`}
          </span>
        </span>
      </Link>
      <nav className="vl-actions vl-quick" aria-label={`${r.code} kısayolları`}>
        {callable ? (
          <a href={`tel:${r.phone.replace(/[^\d+]/g, "")}`} className="is-call">
            <Icon name="phone" />
            Ara
          </a>
        ) : null}
        {wa ? (
          <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener" className="is-wa">
            <Icon name="chat" />
            WhatsApp
          </a>
        ) : null}
        {can("reservations.update") && !r.piiMasked ? (
          <Link to="/rezervasyonlar/$id/duzenle" params={{ id: r.id }} className="is-edit">
            <Icon name="edit" />
            Düzenle
          </Link>
        ) : null}
        {can("availability.view") ? (
          <Link to="/takvim" search={{ villaId: r.villaId }} className="is-cal">
            <Icon name="calendar" />
            Takvim
          </Link>
        ) : null}
      </nav>
    </article>
  );
}
