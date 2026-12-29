import { SHARED_LIST_MAX } from "@villa/contracts";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { DateRangeField } from "../../components/date-picker.tsx";
import { SearchBox } from "../../components/filters.tsx";
import { Icon } from "../../components/icon.tsx";
import { EmptyState, QueryView } from "../../components/states.tsx";
import { Button, Checkbox, Pagination, SelectField } from "../../components/ui.tsx";
import { get, qs } from "../../lib/api.ts";
import { formatMoneyShort, todayIso } from "../../lib/format.ts";
import { flattenRegions, nameOf, useCatalog, useRegions } from "../villas/hooks.ts";
import { VillaScene } from "../villas/villa-scene.tsx";
import { MultiPick } from "./multi-pick.tsx";
import { ShareDialog, type ShareCustomer } from "./share-dialog.tsx";

export interface FoundVilla {
  id: string;
  realTitle: string | null;
  title: string | null;
  regionName: string | null;
  maxGuests: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  isActive: boolean;
  coverUrl: string | null;
  /** Fiyat görme izni yoksa gelmez. */
  nightlyMinor?: number | null;
  stay?: { nights: number; totalMinor: number; totalBeforeDiscountMinor: number } | null;
}
interface Found {
  items: FoundVilla[];
  ids: string[];
  total: number;
  page: number;
  perPage: number;
  flexible: FoundVilla[];
  dateError: string | null;
}

const EMPTY = {
  checkIn: "",
  checkOut: "",
  flex: false,
  guests: "",
  regions: [] as string[],
  types: [] as string[],
  features: [] as string[],
  status: "all",
  sort: "recommended",
};
export const villaName = (v: Pick<FoundVilla, "realTitle" | "title">) =>
  v.realTitle ?? v.title ?? "Adsız villa";

/**
 * Müşteriye villa bulma: tarih ve isteklere uyan villalar (sitedeki aramayla aynı kurallar), kartlardan seçim,
 * seçilenlerin tek bağlantıyla paylaşılması. Seçim, süzgeç ya da sayfa değişince korunur.
 */
export function VillaFinder({
  canShare,
  start,
  wishes = [],
  customer,
}: {
  canShare: boolean;
  /** Teklif talebinden gelen hazır süzgeçler. */
  start?: Partial<typeof EMPTY>;
  /** Müşterinin tip ve özellik istekleri: basılınca süzer. */
  wishes?: { id: string | null; label: string; kind: "types" | "features" }[];
  customer?: ShareCustomer;
}) {
  const regions = useRegions();
  const types = useCatalog("villa-types");
  const features = useCatalog("features");
  const [f, setF] = useState({ ...EMPTY, ...start });
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  /** Seçim sırası müşterinin göreceği sıradır. */
  const [picked, setPicked] = useState<string[]>([]);
  /** Seçili villaların küçük fotoğrafları için görülen kartlar. */
  const [seen, setSeen] = useState<Record<string, FoundVilla>>({});
  const [sharing, setSharing] = useState(false);
  const up = (p: Partial<typeof EMPTY>) => {
    setF((x) => ({ ...x, ...p }));
    setPage(1);
  };
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(typed.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [typed]);
  const dated = Boolean(f.checkIn && f.checkOut && f.checkIn < f.checkOut);
  const params = {
    ...(dated ? { checkIn: f.checkIn, checkOut: f.checkOut, flex: f.flex ? "1" : undefined } : {}),
    guests: f.guests || undefined,
    regions: f.regions.join(",") || undefined,
    types: f.types.join(",") || undefined,
    features: f.features.join(",") || undefined,
    status: f.status,
    sort: f.sort,
    search: search || undefined,
    page,
  };
  const q = useQuery({
    queryKey: ["shared-lists", "search", params],
    queryFn: () => get<Found>(`/shared-lists/search${qs(params)}`),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  const toggle = (v: FoundVilla) => {
    setSeen((s) => ({ ...s, [v.id]: v }));
    setPicked((p) => (p.includes(v.id) ? p.filter((x) => x !== v.id) : [...p, v.id]));
  };
  const dirty = Boolean(typed) || JSON.stringify(f) !== JSON.stringify(EMPTY);
  const options = (rows: { id: string; translations: { locale: string; name: string }[] }[]) =>
    rows.map((r) => ({ id: r.id, label: nameOf(r.translations) }));
  const card = (v: FoundVilla, nearby = false) => (
    <VillaPick
      key={v.id}
      v={v}
      nearby={nearby}
      order={picked.indexOf(v.id) + 1}
      onToggle={() => toggle(v)}
    />
  );

  return (
    <div className="sh">
      <div className="sh-filters">
        <DateRangeField
          className="sh-dates"
          fromLabel="Giriş"
          toLabel="Çıkış"
          from={f.checkIn}
          to={f.checkOut}
          min={todayIso()}
          minSpan={1}
          unit="checkout"
          presets={[]}
          onChange={(r) => up({ checkIn: r.from, checkOut: r.to })}
        />
        <SelectField
          label="Kişi"
          value={f.guests}
          onChange={(e) => up({ guests: e.target.value })}
          options={[
            { value: "", label: "Hepsi" },
            ...Array.from({ length: 20 }, (_, i) => ({
              value: String(i + 1),
              label: `${i + 1} kişi`,
            })),
          ]}
        />
        <MultiPick
          label="Bölge"
          empty="Tüm bölgeler"
          options={flattenRegions(regions.data ?? []).map(({ node }) => ({
            id: node.id,
            label: nameOf(node.translations),
            depth: node.depth,
          }))}
          value={f.regions}
          onChange={(regions) => up({ regions })}
        />
        <MultiPick
          label="Villa tipi"
          empty="Tüm tipler"
          options={options(types.data ?? [])}
          value={f.types}
          onChange={(types) => up({ types })}
        />
        <MultiPick
          label="Özellikler"
          empty="Fark etmez"
          options={options(features.data ?? [])}
          value={f.features}
          onChange={(features) => up({ features })}
        />
      </div>
      <div className="sh-row">
        <SearchBox
          live
          label="Villa ara"
          placeholder="Villa adıyla ara"
          value={typed}
          onCommit={(v) => setTyped(v ?? "")}
        />
        <SelectField
          label="Durum"
          value={f.status}
          onChange={(e) => up({ status: e.target.value })}
          options={[
            { value: "all", label: "Bütün villalar" },
            { value: "active", label: "Yayında olanlar" },
            { value: "passive", label: "Yayında olmayanlar" },
          ]}
        />
        <SelectField
          label="Sıralama"
          value={f.sort}
          onChange={(e) => up({ sort: e.target.value })}
          options={[
            { value: "recommended", label: "Site sırası" },
            { value: "price_asc", label: "Önce ucuz" },
            { value: "price_desc", label: "Önce pahalı" },
            { value: "capacity_asc", label: "Önce küçük villa" },
            { value: "capacity_desc", label: "Önce büyük villa" },
          ]}
        />
      </div>
      {wishes.length ? (
        <div className="sh-wishes" role="group" aria-label="Müşterinin istekleri">
          <span>İstekleri, süzmek için basın:</span>
          {wishes.map(({ id, label, kind }) =>
            id ? (
              <button
                key={kind + id}
                type="button"
                aria-pressed={f[kind].includes(id)}
                onClick={() =>
                  up({
                    [kind]: f[kind].includes(id)
                      ? f[kind].filter((x) => x !== id)
                      : [...f[kind], id],
                  })
                }
              >
                {label}
              </button>
            ) : (
              <span key={kind + label} className="is-lost" title="Katalogda bu adla kayıt yok">
                {label}
              </span>
            ),
          )}
        </div>
      ) : null}
      {dated ? (
        <Checkbox
          label="Birkaç gün oynatınca boş olanları da göster (3 gün önce veya sonra)"
          checked={f.flex}
          onChange={(flex) => up({ flex })}
        />
      ) : null}

      <QueryView query={q} isEmpty={() => false} empty={null}>
        {(d) => (
          <div className={q.isPlaceholderData ? "is-refreshing" : undefined}>
            <div className="sh-bar">
              <p>
                <b>{d.total} villa</b>{" "}
                {dated
                  ? "bu tarihlerde boş ve fiyatı tanımlı."
                  : "bulundu. Tarih seçerseniz yalnız boş olanlar ve toplam fiyatları gelir."}
              </p>
              <span>
                {dirty ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      up(EMPTY);
                      setTyped("");
                    }}
                  >
                    Süzgeçleri temizle
                  </Button>
                ) : null}
                {d.total > 0 ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      setSeen((s) => ({
                        ...s,
                        ...Object.fromEntries(d.items.map((v) => [v.id, v])),
                      }));
                      setPicked((p) => [...new Set([...p, ...d.ids])].slice(0, SHARED_LIST_MAX));
                    }}
                  >
                    {d.total > SHARED_LIST_MAX
                      ? `İlk ${SHARED_LIST_MAX} villayı seç`
                      : "Tümünü seç"}
                  </Button>
                ) : null}
              </span>
            </div>
            {d.dateError ? <p className="field-msg">{d.dateError}</p> : null}
            {d.items.length ? (
              <ul className="sh-grid">{d.items.map((v) => card(v))}</ul>
            ) : (
              <EmptyState title="Uygun villa yok">
                {dated && !f.flex
                  ? "Birkaç gün oynatmayı deneyin ya da süzgeçleri azaltın."
                  : "Süzgeçleri azaltmayı deneyin."}
              </EmptyState>
            )}
            <Pagination
              offset={(d.page - 1) * d.perPage}
              limit={d.perPage}
              total={d.total}
              onChange={(offset) => setPage(offset / d.perPage + 1)}
            />
            {d.flexible.length ? (
              <section className="sh-near">
                <h2>3 gün içinde boş olanlar</h2>
                <p className="muted">
                  Seçtiğiniz tarihte uygun değiller ama aynı süreyle birkaç gün önce veya sonra
                  boşlar. Müşteri de bunu kartta görür.
                </p>
                <ul className="sh-grid">{d.flexible.map((v) => card(v, true))}</ul>
              </section>
            ) : null}
          </div>
        )}
      </QueryView>

      {picked.length ? (
        <div className="sh-tray" role="region" aria-label="Seçilen villalar">
          <span className="sh-thumbs" aria-hidden>
            {picked
              .slice(-4)
              .map((id) =>
                seen[id]?.coverUrl ? (
                  <img key={id} src={seen[id].coverUrl} alt="" />
                ) : (
                  <VillaScene key={id} id={id} bedrooms={2} />
                ),
              )}
          </span>
          <b aria-live="polite">{picked.length} villa seçildi</b>
          <button type="button" className="sh-clear" onClick={() => setPicked([])}>
            Temizle
          </button>
          {canShare ? (
            <Button
              variant="primary"
              disabled={picked.length > SHARED_LIST_MAX}
              onClick={() => setSharing(true)}
            >
              Listeyi paylaş
            </Button>
          ) : null}
        </div>
      ) : null}
      {sharing ? (
        <ShareDialog
          villaIds={picked}
          stay={dated ? { checkIn: f.checkIn, checkOut: f.checkOut } : null}
          guests={f.guests ? Number(f.guests) : null}
          customer={customer}
          onClose={() => setSharing(false)}
          onDone={() => {
            setSharing(false);
            setPicked([]);
          }}
        />
      ) : null}
    </div>
  );
}

function VillaPick({
  v,
  order,
  nearby,
  onToggle,
}: {
  v: FoundVilla;
  /** Seçim sırası; 0 = seçili değil. */
  order: number;
  nearby: boolean;
  onToggle: () => void;
}) {
  const before =
    v.stay && v.stay.totalBeforeDiscountMinor > v.stay.totalMinor
      ? v.stay.totalBeforeDiscountMinor
      : null;
  const facts = [
    v.maxGuests ? `${v.maxGuests} kişi` : null,
    v.bedrooms ? `${v.bedrooms} oda` : null,
    v.bathrooms ? `${v.bathrooms} banyo` : null,
  ].filter((x) => x !== null);
  return (
    <li className={`sh-card ${order ? "is-on" : ""}`}>
      <span className="sh-photo">
        {v.coverUrl ? (
          <img src={v.coverUrl} alt="" loading="lazy" />
        ) : (
          <VillaScene id={v.id} bedrooms={v.bedrooms} />
        )}
        {v.isActive ? null : <span className="sh-off">Yayında değil</span>}
      </span>
      <span className="sh-info">
        <small>{v.regionName ?? "Bölge seçilmemiş"}</small>
        <button type="button" className="sh-name" aria-pressed={order > 0} onClick={onToggle}>
          {villaName(v)}
        </button>
        <span className="sh-facts">{facts.join(", ") || "Kapasite girilmemiş"}</span>
        {nearby ? (
          <span className="sh-price">3 gün içinde boş</span>
        ) : v.stay ? (
          <span className="sh-price">
            {before ? <s>{formatMoneyShort(before)}</s> : null}
            <b>{formatMoneyShort(v.stay.totalMinor)}</b> {v.stay.nights} gece toplam
          </span>
        ) : v.nightlyMinor ? (
          <span className="sh-price">
            <b>{formatMoneyShort(v.nightlyMinor)}</b> gecelik, en düşük
          </span>
        ) : v.nightlyMinor === null ? (
          <span className="sh-price">Fiyat girilmemiş</span>
        ) : null}
      </span>
      <span className="sh-mark" aria-hidden>
        {order ? order : <Icon name="plus" size={18} />}
      </span>
      <a
        className="sh-open"
        href={`/villalar/${v.id}`}
        target="_blank"
        rel="noopener"
        aria-label={`${villaName(v)}: villayı yeni sekmede aç`}
        title="Villayı aç"
      >
        <Icon name="external" size={15} />
      </a>
    </li>
  );
}

const D = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
/** "10–17 Temmuz 2027, 7 gece" */
export function stayText(s: { checkIn: string; checkOut: string }) {
  const [a, b] = [new Date(`${s.checkIn}T00:00:00Z`), new Date(`${s.checkOut}T00:00:00Z`)];
  const nights = Math.round((b.getTime() - a.getTime()) / 86_400_000);
  return `${D.formatRange(a, b)}, ${nights} gece`;
}
