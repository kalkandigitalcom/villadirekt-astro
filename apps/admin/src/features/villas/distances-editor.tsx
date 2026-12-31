import { CATALOG_ICON_FALLBACK, featureIconFor, type DistanceSuggestion } from "@villa/contracts";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Icon } from "../../components/icon.tsx";
import { Button, Checkbox, Modal } from "../../components/ui.tsx";
import { post } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { useAction } from "../../lib/mutation.ts";
import { FeatureIconGlyph } from "../catalog/icon-picker.tsx";
import "../../content.css";
import "../../settings.css";
import "../../rooms.css";
import { nameOf, useCatalog } from "./hooks.ts";

/** Mesafe satırı (formdaki hali): katalogdaki yer, sayı (metin) ve birim. */
export interface DistanceRow {
  placeId: string;
  value: string;
  unit: "km" | "m";
}

/** "1,5" / "1.5" → 1.5; geçersizse null (en fazla 2 ondalık, sıfırdan büyük). */
export function parseDistanceValue(raw: string): number | null {
  const t = raw.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n > 0 && n <= 9_999_999 ? n : null;
}

/** Mesafeler: her yer tek satır (ad, sayı, km/m). Eklenmemiş yerler altta düğme olarak durur. */
export function DistancesEditor({
  rows,
  onChange,
  err,
  villaId,
  at,
  moved,
}: {
  rows: DistanceRow[];
  onChange: (rows: DistanceRow[]) => void;
  err: (key: string) => string | undefined;
  villaId: string;
  /** Formdaki iğne (kaydedilmemiş olabilir). */
  at: { lat: number; lng: number } | null;
  /** İğne son kayıttan beri taşındı. */
  moved: boolean;
}) {
  const can = useCan();
  const q = useCatalog("distance-places", can("catalog.view"));
  const [added, setAdded] = useState<string | null>(null);
  const places = (q.data ?? []).map((p) => {
    const name = nameOf(p.translations);
    return {
      id: p.id,
      name,
      icon: featureIconFor(p.icon, name, CATALOG_ICON_FALLBACK["distance-places"]),
    };
  });
  const placeOf = (id: string) => places.find((p) => p.id === id);
  const set = (i: number, p: Partial<DistanceRow>) =>
    onChange(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));

  if (q.isPending) return <p className="muted">Yükleniyor…</p>;
  if (q.isError) return <p className="muted">Mesafe yerleri alınamadı.</p>;
  if (places.length === 0)
    return (
      <section className="rfw-sec">
        <p className="muted">
          Henüz mesafe yeri yok.{" "}
          <Link to="/katalog" search={{ tur: "distance-places" }}>
            Katalog’daki Mesafe yerleri
          </Link>{" "}
          bölümünden ekleyin.
        </p>
      </section>
    );
  const rest = places.filter((p) => !rows.some((r) => r.placeId === p.id));
  return (
    <>
      {can("villas.update") ? (
        <Calculate
          villaId={villaId}
          at={at}
          moved={moved && rows.length > 0}
          rows={rows}
          nameOfPlace={(id) => placeOf(id)?.name ?? ""}
          onChange={onChange}
        />
      ) : null}
      <section className="rfw-sec" aria-labelledby="vf-yakin">
        <h3 id="vf-yakin">Yakındaki yerler</h3>
        <p className="rfw-sec-desc">Villa sayfasında bu sırayla görünür.</p>
        {rows.length ? (
          <ul className="ds">
            {rows.map((r, i) => {
              const place = placeOf(r.placeId);
              const name = place?.name ?? "Silinmiş yer";
              const error =
                err(`distances.${i}.value`) ??
                err(`distances.${i}.placeId`) ??
                err(`distances.${i}`) ??
                (r.value.trim() && parseDistanceValue(r.value) === null
                  ? "Yalnız sayı yazın, örneğin 500 veya 1,5."
                  : undefined);
              return (
                <li key={r.placeId || i}>
                  <span className="ds-ic" aria-hidden>
                    <FeatureIconGlyph icon={place?.icon ?? "map-pin"} size={21} />
                  </span>
                  <b>{name}</b>
                  <input
                    inputMode="decimal"
                    aria-label={`${name} mesafesi`}
                    aria-invalid={error ? true : undefined}
                    placeholder="0"
                    autoFocus={added === r.placeId}
                    value={r.value}
                    onChange={(e) => set(i, { value: e.target.value })}
                  />
                  <div className="st-seg" role="group" aria-label={`${name} birimi`}>
                    {(["km", "m"] as const).map((u) => (
                      <button
                        key={u}
                        type="button"
                        aria-label={u === "km" ? "Kilometre" : "Metre"}
                        aria-pressed={r.unit === u}
                        onClick={() => set(i, { unit: u })}
                      >
                        {u}
                      </button>
                    ))}
                  </div>
                  <div className="fq-actions">
                    <button
                      type="button"
                      className="is-del"
                      aria-label={`${name} mesafesini sil`}
                      onClick={() => onChange(rows.filter((_, j) => j !== i))}
                    >
                      <Icon name="trash" size={17} />
                    </button>
                  </div>
                  {error ? (
                    <p className="field-msg" role="alert">
                      {error}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
        {rest.length ? (
          <div className="ds-more" role="group" aria-label="Yer ekle">
            <p>
              {rows.length
                ? "Eklemek için yere basın"
                : "Önce bir yere basın, sonra mesafesini yazın"}
            </p>
            {rest.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-label={`${p.name} ekle`}
                onClick={() => {
                  setAdded(p.id);
                  onChange([...rows, { placeId: p.id, value: "", unit: "km" }]);
                }}
              >
                <Icon name="plus" size={16} />
                {p.name}
              </button>
            ))}
          </div>
        ) : null}
      </section>
    </>
  );
}

const shown = (value: string | number, unit: string) =>
  `${String(value).replace(".", ",")} ${unit}`;

/** İğneden mesafe hesabı: sonuç önce listede gösterilir, yalnız işaretlenenler forma yazılır. */
function Calculate({
  villaId,
  at,
  moved,
  rows,
  nameOfPlace,
  onChange,
}: {
  villaId: string;
  at: { lat: number; lng: number } | null;
  moved: boolean;
  rows: DistanceRow[];
  nameOfPlace: (id: string) => string;
  onChange: (rows: DistanceRow[]) => void;
}) {
  const [result, setResult] = useState<DistanceSuggestion | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const old = (id: string) => rows.find((r) => r.placeId === id && r.value.trim());
  const m = useAction(
    () =>
      post<DistanceSuggestion>(`/villas/${villaId}/suggest-distances`, {
        latitude: at?.lat,
        longitude: at?.lng,
      }),
    {
      onSuccess: (r) => {
        setResult(r);
        // Elle yazılmış mesafenin üzerine habersiz yazılmaz: yalnız boş olanlar işaretli gelir.
        setPicked(new Set(r.items.filter((x) => !old(x.placeId)).map((x) => x.placeId)));
      },
    },
  );
  const apply = () => {
    const fresh = new Map(
      (result?.items ?? [])
        .filter((x) => picked.has(x.placeId))
        .map((x) => [
          x.placeId,
          { placeId: x.placeId, value: String(x.value).replace(".", ","), unit: x.unit },
        ]),
    );
    const kept = rows
      .filter((r) => r.placeId || r.value.trim())
      .map((r) => {
        const next = fresh.get(r.placeId);
        fresh.delete(r.placeId);
        return next ?? r;
      });
    onChange([...kept, ...fresh.values()]);
    setResult(null);
  };
  const names = (reason: DistanceSuggestion["missing"][number]["reason"]) =>
    (result?.missing ?? [])
      .filter((x) => x.reason === reason)
      .map((x) => nameOfPlace(x.placeId))
      .join(", ");
  return (
    <div className={`dist-calc ${moved ? "is-moved" : ""}`}>
      <span className="ds-ic" aria-hidden>
        <Icon name="pin" size={24} />
      </span>
      <div>
        <strong>{moved ? "Villanın yeri değişti" : "Mesafeleri haritadan hesapla"}</strong>
        <p>
          {!at
            ? "Önce Temel bilgiler bölümünde villanın yerini haritada işaretleyin."
            : moved
              ? "Aşağıdaki mesafeler eski yere göre olabilir, yeniden hesaplayın."
              : "Villanın iğnesine göre yoldan ölçülür. Önce size gösterilir, sonra eklenir."}
        </p>
      </div>
      <Button
        variant="primary"
        busy={m.isPending}
        disabled={!at}
        onClick={() => m.mutate(undefined)}
      >
        Mesafeleri hesapla
      </Button>
      {result ? (
        <Modal
          open
          title="Bulunan mesafeler"
          onClose={() => setResult(null)}
          footer={
            <>
              <Button onClick={() => setResult(null)}>Vazgeç</Button>
              <Button variant="primary" disabled={picked.size === 0} onClick={apply}>
                İşaretlileri yaz
              </Button>
            </>
          }
        >
          <div className="dist-found">
            {result.items.length ? (
              <p>Bildiğinizle karşılaştırın, yanlış olanın işaretini kaldırın.</p>
            ) : (
              <p>Bu konum için mesafe bulunamadı.</p>
            )}
            <ul>
              {result.items.map((x) => {
                const now = old(x.placeId);
                return (
                  <li key={x.placeId}>
                    <Checkbox
                      label={nameOfPlace(x.placeId)}
                      checked={picked.has(x.placeId)}
                      onChange={(on) => {
                        const next = new Set(picked);
                        if (on) next.add(x.placeId);
                        else next.delete(x.placeId);
                        setPicked(next);
                      }}
                    />
                    <b>{shown(x.value, x.unit)}</b>
                    {x.found || now ? (
                      <small>
                        {[x.found, now ? `şu an yazan: ${shown(now.value, now.unit)}` : null]
                          .filter(Boolean)
                          .join(", ")}
                      </small>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            {names("not_found") ? <p>Yakında bulunamadı: {names("not_found")}.</p> : null}
            {names("unknown") ? <p>Bunları elle yazın: {names("unknown")}.</p> : null}
            <p className="muted">
              Harita verisi{" "}
              <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                © OpenStreetMap
              </a>
            </p>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
