import type { DistanceSuggestion } from "@villa/contracts";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Icon } from "../../components/icon.tsx";
import { Button, Checkbox, Modal, SelectField, TextField } from "../../components/ui.tsx";
import { post } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { useAction } from "../../lib/mutation.ts";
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

/**
 * Mesafeler: yer Katalog → Mesafe yerleri listesinden seçilir, mesafe yalnız sayı olarak girilir,
 * birim (km / m) açılır menüden seçilir. Her satır ayrı kart.
 */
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
  const places = q.data ?? [];
  const set = (i: number, p: Partial<DistanceRow>) =>
    onChange(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const options = [
    { value: "", label: "Yer seçin" },
    ...places.map((p) => ({ value: p.id, label: nameOf(p.translations) })),
  ];

  if (q.isPending) return <p className="muted">Yükleniyor…</p>;
  if (q.isError) return <p className="muted">Mesafe yerleri alınamadı.</p>;
  return (
    <div className="stack">
      {places.length > 0 && can("villas.update") ? (
        <Calculate
          villaId={villaId}
          at={at}
          moved={moved && rows.length > 0}
          rows={rows}
          nameOfPlace={(id) => options.find((o) => o.value === id)?.label ?? ""}
          onChange={onChange}
        />
      ) : null}
      {places.length === 0 ? (
        <p className="muted">
          Henüz mesafe yeri yok.{" "}
          <Link to="/katalog" search={{ tur: "distance-places" }}>
            Katalog → Mesafe yerleri
          </Link>{" "}
          bölümünden ekleyin.
        </p>
      ) : null}
      {rows.length === 0 && places.length > 0 ? (
        <p className="muted">Henüz mesafe eklenmedi.</p>
      ) : null}
      {rows.map((r, i) => (
        <div key={i} className="room-card" role="group" aria-label={`${i + 1}. Mesafe`}>
          <div className="room-card-head">
            <h4>{i + 1}. Mesafe</h4>
            <Button
              size="sm"
              variant="danger"
              aria-label={`${i + 1}. mesafeyi sil`}
              onClick={() => onChange(rows.filter((_, j) => j !== i))}
            >
              Sil
            </Button>
          </div>
          <div className="room-card-body dist-grid">
            <SelectField
              label="Yer"
              value={r.placeId}
              options={options}
              error={err(`distances.${i}.placeId`) ?? err(`distances.${i}`)}
              onChange={(e) => set(i, { placeId: e.target.value })}
            />
            <TextField
              label="Mesafe"
              inputMode="decimal"
              placeholder="ör. 500 veya 1,5"
              value={r.value}
              error={err(`distances.${i}.value`)}
              onChange={(e) => set(i, { value: e.target.value })}
            />
            <SelectField
              label="Birim"
              value={r.unit}
              options={[
                { value: "km", label: "km" },
                { value: "m", label: "m" },
              ]}
              onChange={(e) => set(i, { unit: e.target.value as "km" | "m" })}
            />
          </div>
        </div>
      ))}
      <div>
        <Button
          size="sm"
          disabled={places.length === 0}
          onClick={() => onChange([...rows, { placeId: "", value: "", unit: "km" }])}
        >
          Mesafe ekle
        </Button>
      </div>
    </div>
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
    <div className="dist-calc">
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
        <Icon name="pin" size={18} /> Mesafeleri hesapla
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
            {names("unavailable") ? (
              <p>Harita yanıt vermedi, sonra yeniden deneyin: {names("unavailable")}.</p>
            ) : null}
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
