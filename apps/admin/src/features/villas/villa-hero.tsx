import { Link } from "@tanstack/react-router";
import { sitePath } from "@villa/domain";
import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { Icon } from "../../components/icon.tsx";
import { useCan, useMe } from "../../lib/auth.ts";
import { flattenRegions, nameOf, useLocales, useRegions, type RegionNode } from "./hooks.ts";
import { READINESS_LABEL, type VillaDetail } from "./types.ts";
import { VillaScene } from "./villa-scene.tsx";

/** Bölge ve bir üstü: "Üzümlü, Kaş". */
export function regionLine(tree: RegionNode[], id: string | null): string | null {
  const nodes = new Map(flattenRegions(tree).map((r) => [r.id, r.node]));
  const node = id ? nodes.get(id) : undefined;
  if (!node) return null;
  const parent = node.parentId ? nodes.get(node.parentId) : undefined;
  return [node, parent].flatMap((n) => (n ? [nameOf(n.translations)] : [])).join(", ");
}

export const villaName = (v: VillaDetail) =>
  v.realTitle ??
  v.translations.find((t) => t.locale === "tr")?.title ??
  v.translations[0]?.title ??
  "Villa";

const HERO_PHOTOS = 6;

/**
 * Villa sayfasının açılışı: fotoğraf tam boy, ad üstünde. Listedeki satırdan bu alana dönüşerek açılır ve oradaki
 * gibi fotoğrafın üstünde gezinen fare villanın fotoğraflarını gösterir. Fotoğraf yoksa villanın çizimi.
 */
export function VillaHero({ v }: { v: VillaDetail }) {
  const can = useCan();
  const me = useMe();
  const regions = useRegions(can("regions.view"));
  const locales = useLocales();
  const box = useRef<HTMLElement>(null);
  const [at, setAt] = useState(0);
  const [awake, setAwake] = useState(false);
  const photos = v.images
    .filter((i) => i.status === "ready" && i.variants.length)
    .sort((a, b) => Number(b.isCover) - Number(a.isCover) || a.sortOrder - b.sortOrder)
    .slice(0, HERO_PHOTOS)
    .flatMap((i) => {
      const best = i.variants.filter((x) => x.width <= 1920).sort((a, b) => b.width - a.width)[0];
      const url = (best ?? i.variants[0])?.url;
      return url ? [url] : [];
    });
  const skim = (e: PointerEvent) => {
    const r = box.current?.getBoundingClientRect();
    if (e.pointerType !== "mouse" || !r || photos.length < 2) return;
    setAwake(true);
    const t = (e.clientX - r.left) / r.width;
    setAt(Math.max(0, Math.min(photos.length - 1, Math.floor(t * photos.length))));
  };
  const publicTitle =
    v.translations.find((t) => t.locale === "tr")?.title ?? v.translations[0]?.title;
  const main = v.translations.find((t) => t.locale === locales.data?.defaultLocale);
  const place = regionLine(regions.data ?? [], v.regionId);
  const site =
    v.isActive && !v.deletedAt && main?.slug && me.data?.siteUrl
      ? me.data.siteUrl.replace(/\/$/, "") + sitePath(main.locale, "villa", main.slug)
      : null;
  return (
    <section ref={box} className="vd-hero" onPointerMove={skim} onPointerLeave={() => setAt(0)}>
      <div className="vd-photo">
        {photos.length ? (
          (awake ? photos : photos.slice(0, 1)).map((src, i) => (
            <img key={src} src={src} alt="" className={i === at ? "is-on" : ""} />
          ))
        ) : (
          <VillaScene id={v.id} bedrooms={v.bedrooms} />
        )}
      </div>
      <div className="vd-top">
        <Link to="/villalar" className="vd-glass">
          <Icon name="chevron-left" size={15} /> Villalar
        </Link>
        <span className="vd-top-end">
          {site ? (
            <a className="vd-glass" href={site} target="_blank" rel="noopener">
              Sitede gör
            </a>
          ) : null}
          {can("availability.view") ? (
            <Link to="/takvim" search={{ villaId: v.id }} className="vd-glass">
              Takvim
            </Link>
          ) : null}
        </span>
      </div>
      <div className="vd-title">
        <p className="vd-place">
          <span
            className={`vd-state ${v.deletedAt ? "is-deleted" : v.isActive ? "is-live" : "is-draft"}`}
          >
            {v.deletedAt ? "Silinmiş" : v.isActive ? "Yayında" : "Taslak"}
          </span>
          {place ? <span>{place}</span> : null}
        </p>
        <h1>{villaName(v)}</h1>
        {v.realTitle && publicTitle && publicTitle !== v.realTitle ? (
          <p className="vd-public">Sitede: {publicTitle}</p>
        ) : null}
        <ul className="vd-facts">
          <li>{v.maxGuests ? `${v.maxGuests} kişi` : "Kapasite girilmemiş"}</li>
          {v.bedrooms === null ? null : <li>{v.bedrooms} yatak odası</li>}
          {v.bathrooms === null ? null : <li>{v.bathrooms} banyo</li>}
          {v.owner ? (
            <li>Sahibi {[v.owner.firstName, v.owner.lastName].filter(Boolean).join(" ")}</li>
          ) : null}
        </ul>
      </div>
      {photos.length > 1 ? (
        <span className="vd-dots" aria-hidden>
          {photos.map((src, i) => (
            <span key={src} className={i === at ? "is-on" : ""} />
          ))}
        </span>
      ) : null}
    </section>
  );
}

/**
 * Yapışkan sayfa çubuğu: başlık ekrandan çıkınca villanın adı burada belirir, sekmeler ve yayın durumu hep elde
 * kalır. Yayın durumundaki pencerelerin her biri bir yayın şartıdır; tamam olan yanar.
 */
export function VillaBar<T extends string>({
  v,
  value,
  onChange,
  tabs,
  onReady,
}: {
  v: VillaDetail;
  value: T;
  onChange: (t: T) => void;
  tabs: { value: T; label: ReactNode; hidden?: boolean }[];
  onReady: () => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLDivElement>(null);
  /** Çubuk yapışmışken sekme değişirse yeni sekme başından açılır; fotoğrafa geri dönülmez. */
  const pick = (go: () => void) => {
    if ((anchor.current?.getBoundingClientRect().top ?? 0) < 0)
      anchor.current?.scrollIntoView?.({ block: "start" });
    go();
  };
  // Seçili sekmenin zemini yeni sekmeye kayar.
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const place = () => {
      const on = el.querySelector<HTMLElement>("[aria-selected='true']");
      if (!on) return;
      el.style.setProperty("--x", `${on.offsetLeft}px`);
      el.style.setProperty("--w", `${on.offsetWidth}px`);
    };
    place();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  });
  const codes = Object.keys(READINESS_LABEL);
  const { blocking, warnings } = v.readiness;
  const missing = new Set(blocking.map((b) => b.code));
  const warned = new Set(warnings.map((w) => w.code));
  return (
    <>
      <div ref={anchor} className="vd-anchor" />
      <div className="vd-bar">
        <strong className="vd-bar-name" aria-hidden>
          {villaName(v)}
        </strong>
        <div className="vd-tabs" role="tablist" ref={list}>
          {tabs
            .filter((t) => !t.hidden)
            .map((t) => (
              <button
                key={t.value}
                type="button"
                role="tab"
                aria-selected={value === t.value}
                onClick={() => pick(() => onChange(t.value))}
              >
                {t.label}
              </button>
            ))}
        </div>
        <button type="button" className="vd-ready" onClick={() => pick(onReady)}>
          <span className="vd-panes" aria-hidden>
            {codes.map((c) => (
              <i
                key={c}
                className={missing.has(c) ? "is-missing" : warned.has(c) ? "" : "is-lit"}
              />
            ))}
          </span>
          {blocking.length
            ? `Yayın için ${blocking.length} eksik`
            : warnings.length
              ? `${warnings.length} uyarı`
              : v.isActive
                ? "Eksik yok"
                : "Yayına hazır"}
        </button>
      </div>
    </>
  );
}
