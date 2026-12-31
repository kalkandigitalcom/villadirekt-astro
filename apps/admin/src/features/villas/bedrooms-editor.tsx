import { MAX_BEDS, type BathType, type Bedroom } from "@villa/contracts";
import { Icon } from "../../components/icon.tsx";
import { SelectField } from "../../components/ui.tsx";

/** Oda kartı satırı (formdaki hali): tip ve adet (metin). */
export interface RoomRow<T extends string = string> {
  type: T;
  count: string;
}
export type BathroomRow = RoomRow<BathType>;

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
const countOptions = Array.from({ length: MAX_BEDS + 1 }, (_, n) => ({
  value: String(n),
  label: n === 0 ? "Yok" : `${n} yatak`,
}));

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
    <div className="rm-grid">
      {rows.map((r, i) => {
        const custom = r.custom || !isPreset(r);
        return (
          <div key={i} className="rm" role="group" aria-label={`${i + 1}. Yatak odası`}>
            <div className="rm-floor">
              {hasBed(r) ? <BedsDrawing row={r} /> : <p>Yatak seçilmedi</p>}
            </div>
            <h4>{i + 1}. Yatak odası</h4>
            <SelectField
              label="Bu odada hangi yataklar var?"
              value={custom ? "custom" : keyOf(r)}
              options={presetOptions}
              error={
                err(`bedroomLayout.${i}`) ?? (hasBed(r) ? undefined : "Bu odadaki yatakları seçin.")
              }
              onChange={(e) => {
                if (e.target.value === "custom") return set(i, { custom: true });
                const [double = 0, single = 0] = e.target.value.split("-").map(Number);
                set(i, { double, single, custom: false });
              }}
            />
            {custom ? (
              <div className="rm-two">
                <SelectField
                  label="Çift kişilik"
                  value={String(r.double)}
                  options={countOptions}
                  onChange={(e) => set(i, { double: Number(e.target.value), custom: true })}
                />
                <SelectField
                  label="Tek kişilik"
                  value={String(r.single)}
                  options={countOptions}
                  onChange={(e) => set(i, { single: Number(e.target.value), custom: true })}
                />
              </div>
            ) : null}
            <div className="fq-actions">
              <button
                type="button"
                aria-label={`${i + 1}. yatak odasını kopyala`}
                onClick={() => onChange([...rows.slice(0, i + 1), { ...r }, ...rows.slice(i + 1)])}
              >
                <Icon name="copy" size={17} /> Aynısından ekle
              </button>
              <button
                type="button"
                className="is-del"
                aria-label={`${i + 1}. yatak odası sil`}
                onClick={() => onChange(rows.filter((_, j) => j !== i))}
              >
                <Icon name="trash" size={17} />
              </button>
            </div>
          </div>
        );
      })}
      <button
        type="button"
        className="rm-add"
        onClick={() => onChange([...rows, { double: 1, single: 0 }])}
      >
        <Icon name="plus" size={22} />
        Yatak odası ekle
      </button>
    </div>
  );
}

const BATHS: { type: BathType; name: string; text: string }[] = [
  { type: "ensuite", name: "Ebeveyn banyosu", text: "Yatak odasının içinde" },
  { type: "shared", name: "Ortak banyo", text: "Yatak odasından ayrı" },
];

/** Banyolar: iki tür, her birinin yanında sayısı. Aynı türden birden çok satır varsa toplamı gösterilir. */
export function BathroomsEditor({
  rows,
  onChange,
  err,
}: {
  rows: BathroomRow[];
  onChange: (rows: BathroomRow[]) => void;
  err: (key: string) => string | undefined;
}) {
  const count = (type: BathType) =>
    rows.reduce((n, r) => n + (r.type === type ? Number(r.count) || 0 : 0), 0);
  const set = (type: BathType, next: number) =>
    onChange(
      BATHS.map((b) => ({
        type: b.type,
        count: String(b.type === type ? next : count(b.type)),
      })).filter((r) => r.count !== "0"),
    );
  const error =
    err("bathroomLayout") ??
    rows
      .map((_, i) => err(`bathroomLayout.${i}`) ?? err(`bathroomLayout.${i}.count`))
      .find(Boolean);
  return (
    <>
      <div className="rm-baths">
        {BATHS.map(({ type, name, text }) => {
          const n = count(type);
          return (
            <div key={type} className={n ? "is-on" : ""} role="group" aria-label={name}>
              <div>
                <h4>{name}</h4>
                <p>{text}</p>
              </div>
              <div className="rm-count">
                <button
                  type="button"
                  aria-label={`${name} azalt`}
                  disabled={n === 0}
                  onClick={() => set(type, n - 1)}
                >
                  <i aria-hidden />
                </button>
                <output aria-live="polite">{n || "Yok"}</output>
                <button
                  type="button"
                  aria-label={`${name} artır`}
                  disabled={n >= 50}
                  onClick={() => set(type, n + 1)}
                >
                  <Icon name="plus" size={19} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {error ? (
        <p className="field-msg" role="alert">
          {error}
        </p>
      ) : null}
    </>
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
