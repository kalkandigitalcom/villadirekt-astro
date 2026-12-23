import { Link } from "@tanstack/react-router";
import { Button, SelectField, TextField } from "../../components/ui.tsx";
import { useCan } from "../../lib/auth.ts";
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
}: {
  rows: DistanceRow[];
  onChange: (rows: DistanceRow[]) => void;
  err: (key: string) => string | undefined;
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
