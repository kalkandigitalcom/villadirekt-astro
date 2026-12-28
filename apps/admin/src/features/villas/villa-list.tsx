import { Link } from "@tanstack/react-router";
import { useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { useCan } from "../../lib/auth.ts";
import { addDaysIso, formatMoneyShort } from "../../lib/format.ts";
import { useMorphOpen } from "../../lib/morph.ts";
import { Icon } from "../../components/icon.tsx";
import { PositionDialog } from "./position-dialog.tsx";
import { VillaScene } from "./villa-scene.tsx";
import "../../villas.css";

export interface VillaRow {
  id: string;
  realTitle: string | null;
  title: string | null;
  isActive: boolean;
  deletedAt: string | null;
  updatedAt: string;
  regionName: string | null;
  maxGuests: number | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  imageCount: number;
  /** Sitedeki sırası (1'den başlar); silinmiş villada null. */
  position?: number | null;
  coverUrl: string | null;
  /** Kapak önce, en çok 6 geniş fotoğraf. */
  photos?: string[];
  /** Bugünden 60 gece: "0" boş, "1" dolu. Takvim izni yoksa gelmez. */
  nights?: string;
  /** Geçerli veya sıradaki gecelik fiyat; fiyat izni yoksa gelmez, fiyat girilmemişse null. */
  price?: { nightlyMinor: number; currency: string } | null;
}

const MONTHS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const shortDate = (iso: string) =>
  `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ""}`;

/** Dolu gecelerin ardışık aralıkları: [başlangıç, uzunluk]. */
export function litSpans(nights: string): [number, number][] {
  return [...nights.matchAll(/1+/g)].map((m) => [m.index, m[0].length]);
}

/**
 * Villalar, alt alta geniş satırlar. Satır ekrana girerken kalkar, çıkarken geri çekilir (kaydırmaya bağlı CSS;
 * desteklemeyen tarayıcıda durağan). Fotoğrafın üstünde gezinen fare villanın fotoğraflarını akıtır. Tıklanınca
 * görsel, detay sayfasının başlığına dönüşür (View Transitions; yoksa normal geçiş).
 */
export function VillaList({
  rows,
  from,
  positions,
}: {
  rows: VillaRow[];
  from: string | undefined;
  /** En büyük sıra numarası. */
  positions?: number | undefined;
}) {
  const [moving, setMoving] = useState<VillaRow | null>(null);
  const { openingId, open } = useMorphOpen("/villalar/$id", "villa", "/villas");
  return (
    <>
      <ul className="vl-list">
        {rows.map((v, i) => (
          <li
            key={v.id}
            className={i < 6 ? "vl-row is-first" : "vl-row"}
            style={{ ["--i" as string]: i }}
          >
            <VillaCard
              v={v}
              from={from}
              opening={openingId === v.id}
              onOpen={open}
              onMove={positions ? setMoving : undefined}
            />
          </li>
        ))}
      </ul>
      {moving ? (
        <PositionDialog
          villa={moving}
          from={from}
          positions={positions ?? 0}
          onClose={() => setMoving(null)}
        />
      ) : null}
    </>
  );
}

function VillaCard({
  v,
  from,
  opening,
  onOpen,
  onMove,
}: {
  v: VillaRow;
  from: string | undefined;
  opening: boolean;
  onOpen: (e: MouseEvent, id: string) => void;
  onMove: ((v: VillaRow) => void) | undefined;
}) {
  const can = useCan();
  const name = v.realTitle ?? v.title ?? "Adsız villa";
  const facts = [
    v.maxGuests ? `${v.maxGuests} kişi` : null,
    v.bedrooms ? `${v.bedrooms} yatak odası` : null,
    v.bathrooms ? `${v.bathrooms} banyo` : null,
  ].filter((x) => x !== null);
  return (
    <article className={`vl-card ${v.deletedAt ? "is-deleted" : ""}`}>
      <Link
        to="/villalar/$id"
        params={{ id: v.id }}
        className="vl-link"
        onClick={(e) => onOpen(e, v.id)}
      >
        <VillaMedia
          id={v.id}
          photos={v.photos?.length ? v.photos : v.coverUrl ? [v.coverUrl] : []}
          bedrooms={v.bedrooms ?? null}
          transitionName={opening ? "villa-cover" : undefined}
        />
        <span className="vl-info">
          <span className="vl-region">{v.regionName ?? "Bölge seçilmemiş"}</span>
          <strong className="vl-name">{name}</strong>
          {v.realTitle && v.title && v.title !== v.realTitle ? (
            <span className="vl-public">Sitede: {v.title}</span>
          ) : null}
          <span className="vl-facts">
            {facts.length ? (
              facts.map((f) => <span key={f}>{f}</span>)
            ) : (
              <span>Kapasite girilmemiş</span>
            )}
          </span>
        </span>
        <span className="vl-side">
          <span className="vl-top">
            <span
              className={`vl-state ${v.deletedAt ? "is-deleted" : v.isActive ? "is-live" : "is-draft"}`}
            >
              {v.deletedAt ? "Silinmiş" : v.isActive ? "Yayında" : "Taslak"}
            </span>
            {v.price === undefined ? null : v.price ? (
              <span className="vl-price">
                <b>{formatMoneyShort(v.price.nightlyMinor, v.price.currency)}</b> gecelik
              </span>
            ) : (
              <span className="vl-price is-missing">Fiyat girilmemiş</span>
            )}
          </span>
          {v.nights && from ? <Nights nights={v.nights} from={from} /> : null}
        </span>
      </Link>
      {!v.position ? null : onMove && can("villas.update") ? (
        <button
          type="button"
          className="vl-pos"
          aria-label={`${name}: ${v.position}. sırada, değiştir`}
          title="Sırasını değiştir"
          onClick={() => onMove(v)}
        >
          <b>{v.position}</b>
          <Icon name="swap" size={15} />
        </button>
      ) : (
        <span className="vl-pos" title="Sitedeki sırası">
          <b>{v.position}</b>
        </span>
      )}
      <nav className="vl-actions vl-quick" aria-label={`${name} kısayolları`}>
        {can("availability.view") ? (
          <Link to="/takvim" search={{ villaId: v.id }} className="is-cal">
            <Icon name="calendar" />
            Takvim
          </Link>
        ) : null}
        {can("prices.view") ? (
          <Link
            to="/villalar/$id"
            params={{ id: v.id }}
            search={{ tab: "fiyatlar" }}
            className="is-price"
          >
            <Icon name="tag" />
            Fiyatlar
          </Link>
        ) : null}
        <Link
          to="/villalar/$id"
          params={{ id: v.id }}
          search={{ tab: "gorseller" }}
          className="is-photo"
        >
          <Icon name="image" />
          {v.imageCount ? `${v.imageCount} görsel` : "Görsel ekle"}
        </Link>
      </nav>
    </article>
  );
}

/** Kapak ya da villanın çizimi. Fare yatayda gezdikçe sıradaki fotoğraf görünür; ayrılınca kapağa döner. */
export function VillaMedia({
  id,
  photos,
  bedrooms,
  transitionName,
  dark = false,
}: {
  id: string;
  photos: string[];
  bedrooms: number | null;
  transitionName?: string | undefined;
  /** Çizimde pencereler sönük (ör. onaylanmamış rezervasyon). */
  dark?: boolean;
}) {
  const [at, setAt] = useState(0);
  const [awake, setAwake] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const skim = (e: PointerEvent) => {
    const r = box.current?.getBoundingClientRect();
    if (e.pointerType !== "mouse" || !r || photos.length < 2) return;
    setAwake(true);
    const t = (e.clientX - r.left) / r.width;
    setAt(Math.max(0, Math.min(photos.length - 1, Math.floor(t * photos.length))));
  };
  return (
    <span
      className="vl-media"
      ref={box}
      onPointerMove={skim}
      onPointerLeave={() => setAt(0)}
      style={transitionName ? { viewTransitionName: transitionName } : undefined}
    >
      {photos.length ? (
        (awake ? photos : photos.slice(0, 1)).map((src, i) => (
          <img
            key={src}
            src={src}
            alt=""
            loading={i ? "eager" : "lazy"}
            className={i === at ? "is-on" : ""}
          />
        ))
      ) : (
        <VillaScene id={id} bedrooms={bedrooms} className={dark ? "is-dark" : ""} />
      )}
      {photos.length > 1 ? (
        <span className="vl-dots" aria-hidden>
          {photos.map((src, i) => (
            <span key={src} className={i === at ? "is-on" : ""} />
          ))}
        </span>
      ) : null}
    </span>
  );
}

/** Önümüzdeki 60 gece, 60 küçük pencere: dolu geceler ışıklı. */
export function Nights({ nights, from }: { nights: string; from: string }) {
  const n = nights.length;
  const full = nights.replaceAll("0", "").length;
  return (
    <span className="vl-nights">
      <span className="vl-nights-head">
        <span>Önümüzdeki {n} gece</span>
        <b>{full ? `${full} dolu` : "Hepsi boş"}</b>
      </span>
      <span className="vl-windows" style={{ ["--n" as string]: n }} aria-hidden>
        {litSpans(nights).map(([start, len]) => (
          <span
            key={start}
            style={{ left: `${(start / n) * 100}%`, width: `${(len / n) * 100}%` }}
          />
        ))}
      </span>
      <span className="vl-nights-foot" aria-hidden>
        <span>Bugün</span>
        <span>{shortDate(addDaysIso(from, n - 1))}</span>
      </span>
    </span>
  );
}
