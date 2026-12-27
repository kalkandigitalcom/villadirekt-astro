import { BATH_TYPE_LABELS, MAX_BEDS, type BathType, type Bedroom } from "@villa/contracts";
import { Button, SelectField, TextField } from "../../components/ui.tsx";

/** Oda kartı satırı (formdaki hali): tip ve adet (metin). */
export interface RoomRow<T extends string = string> {
  type: T;
  count: string;
}
export type BathroomRow = RoomRow<BathType>;

const options = <T extends string>(labels: Record<T, string>) =>
  (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));

/**
 * Banyo kartları: her tür ayrı kart — tip ("Başlık") ve adet.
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

/** Yatak odası kartı (formdaki hali): bir kart = bir oda, içindeki yatak sayıları. */
export interface BedroomRow {
  double: number;
  single: number;
  /** "Başka bir düzen" seçildi: yatak sayıları ayrı ayrı girilir (kaydedilmez). */
  custom?: boolean;
}
/** Kayıttaki odalar → kartlar (aynı düzende 2 oda varsa 2 kart). */
export const bedroomRows = (layout: Bedroom[] | null): BedroomRow[] =>
  (layout ?? []).flatMap((b) =>
    Array.from({ length: b.count }, () => ({ double: b.double, single: b.single })),
  );
export const hasBed = (r: BedroomRow) => r.double + r.single > 0;
/** Kartlar → kayıt belgesi (boş liste null). */
export const bedroomsPayload = (rows: BedroomRow[]): Bedroom[] | null =>
  rows.length ? rows.map((r) => ({ double: r.double, single: r.single, count: 1 })) : null;

/** Odadaki yataklar yazıyla: "1 çift kişilik + 2 tek kişilik yatak". */
export const bedsText = (r: BedroomRow) =>
  hasBed(r)
    ? `${[r.double && `${r.double} çift kişilik`, r.single && `${r.single} tek kişilik`].filter(Boolean).join(" + ")} yatak`
    : "Yatak seçilmedi";
/** Sık görülen düzenler; başkası "Başka bir düzen" ile girilir. */
const PRESETS: BedroomRow[] = [
  { double: 1, single: 0 },
  { double: 0, single: 2 },
  { double: 0, single: 1 },
  { double: 1, single: 1 },
  { double: 1, single: 2 },
  { double: 2, single: 0 },
  { double: 0, single: 3 },
];
const keyOf = (r: BedroomRow) => `${r.double}-${r.single}`;
const isPreset = (r: BedroomRow) => PRESETS.some((p) => keyOf(p) === keyOf(r));
const presetOptions = [
  ...PRESETS.map((p) => ({ value: keyOf(p), label: bedsText(p) })),
  { value: "custom", label: "Başka bir düzen…" },
];
const countOptions = (kind: string) =>
  Array.from({ length: MAX_BEDS + 1 }, (_, n) => ({
    value: String(n),
    label: n === 0 ? `${kind} yatak yok` : `${n} ${kind.toLocaleLowerCase("tr")} yatak`,
  }));
const doubleOptions = countOptions("Çift kişilik");
const singleOptions = countOptions("Tek kişilik");

/** Odadaki yatakların yukarıdan küçük çizimi (çift geniş, tek dar). */
function BedsDrawing({ row }: { row: BedroomRow }) {
  let x = 1;
  const beds = [...Array<number>(row.double).fill(34), ...Array<number>(row.single).fill(20)].map(
    (w) => {
      const at = x;
      x += w + 4;
      return { at, w };
    },
  );
  return (
    <svg className="room-beds" viewBox={`0 0 ${Math.max(x - 3, 2)} 46`} aria-hidden="true">
      {beds.map(({ at, w }) => (
        <g key={at}>
          <rect className="rb-frame" x={at} y="1" width={w} height="44" rx="5" />
          {w > 24 ? (
            <>
              <rect className="rb-pillow" x={at + 4} y="6" width="12" height="8" rx="3" />
              <rect className="rb-pillow" x={at + 18} y="6" width="12" height="8" rx="3" />
            </>
          ) : (
            <rect className="rb-pillow" x={at + 4} y="6" width="12" height="8" rx="3" />
          )}
          <rect className="rb-cover" x={at + 1} y="19" width={w - 2} height="25" rx="4" />
        </g>
      ))}
    </svg>
  );
}

/** Yatak odaları: her kart bir oda; odadaki yataklar yazılı seçeneklerden seçilir, çizimi yanında görünür. */
export function BedroomsEditor({
  rows,
  onChange,
  err,
}: {
  rows: BedroomRow[];
  onChange: (rows: BedroomRow[]) => void;
  err: (key: string) => string | undefined;
}) {
  const set = (i: number, p: Partial<BedroomRow>) =>
    onChange(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <div className="stack">
      {rows.length === 0 ? <p className="muted">Henüz yatak odası eklenmedi.</p> : null}
      {rows.map((r, i) => (
        <div key={i} className="room-card" role="group" aria-label={`${i + 1}. Yatak odası`}>
          <div className="room-card-head">
            <h4>{i + 1}. Yatak odası</h4>
            <div className="room-card-acts">
              <Button
                size="sm"
                aria-label={`${i + 1}. yatak odasını kopyala`}
                onClick={() => onChange([...rows.slice(0, i + 1), { ...r }, ...rows.slice(i + 1)])}
              >
                Aynısından ekle
              </Button>
              <Button
                size="sm"
                variant="danger"
                aria-label={`${i + 1}. yatak odası sil`}
                onClick={() => onChange(rows.filter((_, j) => j !== i))}
              >
                Sil
              </Button>
            </div>
          </div>
          <div className="room-card-body is-beds">
            <BedsDrawing row={r} />
            <div className="stack">
              <SelectField
                label="Bu odada hangi yataklar var?"
                value={r.custom || !isPreset(r) ? "custom" : keyOf(r)}
                options={presetOptions}
                error={
                  err(`bedroomLayout.${i}`) ??
                  (hasBed(r) ? undefined : "Bu odadaki yatakları seçin.")
                }
                onChange={(e) => {
                  if (e.target.value === "custom") return set(i, { custom: true });
                  const [double = 0, single = 0] = e.target.value.split("-").map(Number);
                  set(i, { double, single, custom: false });
                }}
              />
              {r.custom || !isPreset(r) ? (
                <div className="room-beds-custom">
                  <SelectField
                    label="Çift kişilik"
                    value={String(r.double)}
                    options={doubleOptions}
                    onChange={(e) => set(i, { double: Number(e.target.value), custom: true })}
                  />
                  <SelectField
                    label="Tek kişilik"
                    value={String(r.single)}
                    options={singleOptions}
                    onChange={(e) => set(i, { single: Number(e.target.value), custom: true })}
                  />
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ))}
      <div>
        <Button size="sm" onClick={() => onChange([...rows, { double: 1, single: 0 }])}>
          Yatak odası ekle
        </Button>
      </div>
    </div>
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
