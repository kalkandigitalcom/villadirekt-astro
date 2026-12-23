import { BATH_TYPE_LABELS, BED_TYPE_LABELS, type BathType, type BedType } from "@villa/contracts";
import { Button, SelectField, TextField } from "../../components/ui.tsx";

/** Oda kartı satırı (formdaki hali): tip ve adet (metin). */
export interface RoomRow<T extends string = string> {
  type: T;
  count: string;
}
export type BedroomRow = RoomRow<BedType>;
export type BathroomRow = RoomRow<BathType>;

const options = <T extends string>(labels: Record<T, string>) =>
  (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));

/**
 * Oda kartları (yatak odası, banyo): her oda ayrı kart — tip ("Başlık") ve adet.
 * `field` API alan adıdır; kart hataları `${field}.${i}.count` gibi yollarla gösterilir.
 */
function RoomsEditor<T extends string>({
  noun,
  field,
  labels,
  defaultType,
  rows,
  onChange,
  err,
}: {
  noun: string;
  field: string;
  labels: Record<T, string>;
  defaultType: T;
  rows: RoomRow<T>[];
  onChange: (rows: RoomRow<T>[]) => void;
  err: (key: string) => string | undefined;
}) {
  const set = (i: number, p: Partial<RoomRow<T>>) =>
    onChange(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const lower = noun.toLocaleLowerCase("tr");
  return (
    <div className="stack">
      {rows.length === 0 ? <p className="muted">Henüz {lower} eklenmedi.</p> : null}
      {rows.map((r, i) => (
        <div key={i} className="room-card" role="group" aria-label={`${i + 1}. ${noun}`}>
          <div className="room-card-head">
            <h4>
              {i + 1}. {noun}
            </h4>
            <Button
              size="sm"
              variant="danger"
              aria-label={`${i + 1}. ${lower} sil`}
              onClick={() => onChange(rows.filter((_, j) => j !== i))}
            >
              Sil
            </Button>
          </div>
          <div className="room-card-body">
            <SelectField
              label="Başlık"
              value={r.type}
              options={options(labels)}
              error={err(`${field}.${i}`)}
              onChange={(e) => set(i, { type: e.target.value as T } as Partial<RoomRow<T>>)}
            />
            <TextField
              label="Adet"
              type="number"
              min={1}
              max={50}
              inputMode="numeric"
              value={r.count}
              error={err(`${field}.${i}.count`)}
              onChange={(e) => set(i, { count: e.target.value })}
            />
          </div>
        </div>
      ))}
      <div>
        <Button size="sm" onClick={() => onChange([...rows, { type: defaultType, count: "1" }])}>
          {noun} ekle
        </Button>
      </div>
    </div>
  );
}

export function BedroomsEditor(p: {
  rows: BedroomRow[];
  onChange: (rows: BedroomRow[]) => void;
  err: (key: string) => string | undefined;
}) {
  return (
    <RoomsEditor
      noun="Yatak odası"
      field="bedroomLayout"
      labels={BED_TYPE_LABELS}
      defaultType="double"
      {...p}
    />
  );
}

export function BathroomsEditor(p: {
  rows: BathroomRow[];
  onChange: (rows: BathroomRow[]) => void;
  err: (key: string) => string | undefined;
}) {
  return (
    <RoomsEditor
      noun="Banyo"
      field="bathroomLayout"
      labels={BATH_TYPE_LABELS}
      defaultType="shared"
      {...p}
    />
  );
}

/** Formdaki satırlar → kayıt belgesi (boş liste null). */
export function roomsPayload<T extends string, K extends string>(
  key: K,
  rows: RoomRow<T>[],
): ({ [P in K]: T } & { count: number })[] | null {
  if (rows.length === 0) return null;
  return rows.map(
    (r) => ({ [key]: r.type, count: Number(r.count) }) as { [P in K]: T } & { count: number },
  );
}

/** Adet alanı geçerli mi (1 veya daha büyük tam sayı). */
export const validCount = (r: RoomRow) => /^\d+$/.test(r.count.trim()) && Number(r.count) >= 1;
