import { useEffect, useState } from "react";
import { Icon } from "../../components/icon.tsx";
import { TextField } from "../../components/ui.tsx";
import { Switch } from "../settings/shared.tsx";
import "../../content.css";
import "../../rooms.css";
import type { VillaDetail } from "./types.ts";

type Pool = VillaDetail["pools"][number];

const KINDS: { value: Pool["kind"]; label: string }[] = [
  { value: "main", label: "Ana havuz" },
  { value: "indoor", label: "Kapalı havuz" },
  { value: "child", label: "Çocuk havuzu" },
];
const num = (x: number | string | null) => (x === null || x === "" ? 0 : Number(x) || 0);
const tr = (n: number) => String(n).replace(".", ",");

/** Havuzun kuşbakışı çizimi. Bütün havuzlar aynı ölçekte: çocuk havuzu ana havuzun yanında küçük görünür. */
function PoolDrawing({ pool, scale }: { pool: Pool; scale: number }) {
  const long = Math.max(num(pool.lengthM), num(pool.widthM));
  const short = Math.min(num(pool.lengthM), num(pool.widthM));
  if (!short) return <p>En ve boyu yazınca havuz burada çizilir.</p>;
  const w = Math.max(long * scale, 34);
  const h = Math.max(short * scale, 24);
  const x = (260 - w) / 2;
  const y = (130 - h) / 2;
  return (
    <>
      <svg viewBox="0 0 260 130" aria-hidden="true">
        <rect className="rm-edge" x={x - 5} y={y - 5} width={w + 10} height={h + 10} rx="11" />
        <rect className="rm-water" x={x} y={y} width={w} height={h} rx="7" />
        <path
          className="rm-wave"
          d={`M${x + w * 0.2} ${y + h * 0.42}q${w * 0.075} -5 ${w * 0.15} 0t${w * 0.15} 0M${x + w * 0.48} ${y + h * 0.66}q${w * 0.075} -5 ${w * 0.15} 0t${w * 0.15} 0`}
        />
      </svg>
      <b>
        {tr(num(pool.widthM))} × {tr(num(pool.lengthM))} m
      </b>
    </>
  );
}

export function PoolsEditor({
  pools,
  err,
  onChange,
}: {
  pools: Pool[];
  err: (key: string) => string | undefined;
  onChange: (pools: Pool[]) => void;
}) {
  const longest = Math.max(1, ...pools.map((p) => Math.max(num(p.lengthM), num(p.widthM))));
  const widest = Math.max(1, ...pools.map((p) => Math.min(num(p.lengthM), num(p.widthM))));
  const scale = Math.min(230 / longest, 105 / widest);
  return (
    <div className="rm-pools">
      {pools.map((p, i) => {
        const set = (patch: Partial<Pool>) =>
          onChange(pools.map((x, j) => (j === i ? { ...x, ...patch } : x)));
        return (
          <div key={i} className="rm is-pool" role="group" aria-label={`${i + 1}. Havuz`}>
            <div className="rm-floor">
              <PoolDrawing pool={p} scale={scale} />
            </div>
            <div className="rm-form">
              <div className="rm-top">
                <div className="st-seg" role="group" aria-label="Havuz türü">
                  {KINDS.map((k) => (
                    <button
                      key={k.value}
                      type="button"
                      aria-pressed={p.kind === k.value}
                      onClick={() => set({ kind: k.value })}
                    >
                      {k.label}
                    </button>
                  ))}
                </div>
                <div className="fq-actions">
                  <button
                    type="button"
                    className="is-del"
                    aria-label={`${i + 1}. havuz sil`}
                    onClick={() => onChange(pools.filter((_, j) => j !== i))}
                  >
                    <Icon name="trash" size={17} />
                  </button>
                </div>
              </div>
              <div className="rm-three">
                <MeterField
                  label="En (m)"
                  value={p.widthM}
                  error={err(`pools.${i}.widthM`)}
                  onValue={(n) => set({ widthM: n })}
                />
                <MeterField
                  label="Boy (m)"
                  value={p.lengthM}
                  error={err(`pools.${i}.lengthM`)}
                  onValue={(n) => set({ lengthM: n })}
                />
                <MeterField
                  label="Derinlik (m)"
                  value={p.depthM}
                  error={err(`pools.${i}.depthM`)}
                  hint="En derin yeri"
                  onValue={(n) => set({ depthM: n })}
                />
              </div>
              <Switch
                label="Korunaklı"
                text="Havuz dışarıdan görünmüyorsa açın."
                checked={p.sheltered}
                onChange={(on) => set({ sheltered: on })}
              />
            </div>
          </div>
        );
      })}
      {pools.length < 3 ? (
        <button
          type="button"
          className="rm-add"
          onClick={() =>
            onChange([
              ...pools,
              {
                kind: "main",
                poolType: null,
                widthM: null,
                lengthM: null,
                depthM: null,
                sheltered: false,
              },
            ])
          }
        >
          <Icon name="plus" size={22} />
          Havuz ekle
        </button>
      ) : null}
    </div>
  );
}

/**
 * Metre alanı (havuz en/boy/derinlik): ondalık virgül veya nokta kabul eder ("1,5"). Yazarken metin korunur
 * (ör. "1," iken sayı henüz eksik); geçerli sayı oldukça forma iletilir, boş = null. Geçersizse alan uyarır.
 */
function MeterField({
  label,
  value,
  error,
  hint,
  onValue,
}: {
  label: string;
  value: number | string | null;
  error?: string | undefined;
  hint?: string | undefined;
  onValue: (n: number | null) => void;
}) {
  const show = (x: number | string | null) =>
    x === null || x === "" ? "" : String(Number(x)).replace(".", ",");
  const [text, setText] = useState(show(value));
  const parsed = (t: string) => {
    const s = t.trim().replace(",", ".");
    if (s === "") return null;
    return /^\d{1,3}(\.\d{1,2})?$/.test(s) ? Number(s) : undefined;
  };
  // Dışarıdan gelen değer (yükleme, sıfırlama) yazılan metinden farklıysa metni güncelle.
  useEffect(() => {
    const cur = parsed(text);
    const next = value === null || value === "" ? null : Number(value);
    if (cur !== next) setText(show(value));
  }, [value]);
  const invalid = parsed(text) === undefined;
  return (
    <TextField
      label={label}
      inputMode="decimal"
      value={text}
      hint={hint}
      error={error ?? (invalid ? "Sayı girin (en fazla 2 ondalık, ör. 1,5)." : undefined)}
      onChange={(e) => {
        setText(e.target.value);
        const n = parsed(e.target.value);
        if (n !== undefined) onValue(n);
      }}
    />
  );
}
