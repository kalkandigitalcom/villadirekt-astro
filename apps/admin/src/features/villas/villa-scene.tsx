import { memo } from "react";

/**
 * Fotoğrafı olmayan villanın çizimi: giriş ekranındaki koyun dili. Her villanınki farklıdır (kimliğinden türetilir)
 * ve yanan pencere sayısı yatak odası sayısıdır. Renkler temadan gelir (villas.css): gecede ay, gündüzde güneş.
 */
function seeded(id: string) {
  let a = 2166136261;
  for (const ch of id) a = Math.imul(a ^ ch.charCodeAt(0), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SEA = 176;

/** Pencereleri katlara dağıtır: altta çok, üstte az. */
export function floorsOf(windows: number): number[] {
  const n = Math.max(1, Math.min(12, windows));
  if (n <= 2) return [n];
  if (n <= 7) return [Math.ceil(n * 0.6), n - Math.ceil(n * 0.6)];
  const a = Math.ceil(n * 0.45);
  const b = Math.ceil((n - a) * 0.6);
  return [a, b, n - a - b];
}

export const VillaScene = memo(function VillaScene({
  id,
  bedrooms,
  className = "",
}: {
  id: string;
  bedrooms: number | null;
  className?: string;
}) {
  const r = seeded(id);
  const orbX = 70 + r() * 90;
  const orbY = 44 + r() * 30;
  const hill = (base: number, amp: number) => {
    const p = [0, 1, 2, 3, 4, 5].map((i) => [i * 80, base - r() * amp] as const);
    return `M0 ${SEA} L0 ${p[0]?.[1] ?? base} ${p
      .slice(1)
      .map(([x, y], i) => {
        const [px, py] = p[i] ?? [0, base];
        return `C${px + 40} ${py} ${x - 40} ${y} ${x} ${y}`;
      })
      .join(" ")} L400 ${SEA}Z`;
  };
  const far = hill(150, 52);
  const near = hill(166, 26);
  const floors = floorsOf(bedrooms ?? 2);
  const shift = r() > 0.5 ? 1 : -1;
  const cx = 246 + r() * 40;
  const fh = 25;
  const ground = SEA - 12;
  const stars = Array.from({ length: 16 }, () => [r() * 400, r() * 96, 0.5 + r() * 0.7] as const);
  const trees = Array.from({ length: 2 + Math.floor(r() * 3) }, (_, i) => ({
    x: cx + (i % 2 ? 1 : -1) * ((floors[0] ?? 1) * 11 + 26 + r() * 34),
    h: 26 + r() * 30,
  }));
  // Az odalı villa küçük kalmasın: yapı kadraja göre büyür.
  const k = Math.min(1.55, 6.2 / ((floors[0] ?? 1) + 1.6));
  const zoom = `translate(${cx} ${ground}) scale(${k}) translate(${-cx} ${-ground})`;
  let w = 0;
  const house = (
    <>
      {trees.map((t) => (
        <ellipse
          key={t.x}
          className="vs-tree"
          cx={t.x}
          cy={ground - t.h / 2}
          rx={t.h * 0.15}
          ry={t.h / 2}
        />
      ))}
      {floors.map((n, f) => {
        const width = n * 21 + 18;
        const slack = ((floors[0] ?? n) - n) * 10.5;
        const x = cx - width / 2 + shift * slack * 0.9;
        const y = ground - (f + 1) * fh;
        return (
          <g key={f}>
            <rect className="vs-wall" x={x} y={y} width={width} height={fh} />
            <rect className="vs-shade" x={x + width - 9} y={y} width={9} height={fh} />
            <rect className="vs-roof" x={x - 3} y={y - 2.5} width={width + 6} height={3.5} />
            {Array.from({ length: n }, (_, i) => (
              <rect
                key={i}
                className="vs-win"
                style={{ ["--w" as string]: w++ }}
                x={x + 6 + i * 21}
                y={y + 6}
                width={15}
                height={fh - 8}
              />
            ))}
          </g>
        );
      })}
      <rect className="vs-deck" x={cx - 86} y={ground} width={172} height={6} />
      <rect className="vs-pool" x={cx - shift * 34 - 34} y={ground + 0.5} width={68} height={3.5} />
    </>
  );
  return (
    <svg
      className={`villa-scene ${className}`}
      viewBox="0 0 400 240"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden
      focusable={false}
    >
      {stars.map(([x, y, s]) => (
        <circle key={x} className="vs-star" cx={x} cy={y} r={s} />
      ))}
      <defs>
        <radialGradient id={`vs-${id}`}>
          <stop offset="0.12" className="vs-halo" />
          <stop offset="0.45" className="vs-halo" stopOpacity={0.3} />
          <stop offset="1" className="vs-halo" stopOpacity={0} />
        </radialGradient>
      </defs>
      <circle fill={`url(#vs-${id})`} cx={orbX} cy={orbY} r={96} />
      <circle className="vs-orb" cx={orbX} cy={orbY} r={13} />
      <path className="vs-far" d={far} />
      <path className="vs-near" d={near} />
      <rect className="vs-sea" x={0} y={SEA} width={400} height={64} />
      <g className="vs-glint">
        {[6, 15, 26, 39, 53].map((y, i) => (
          <rect
            key={y}
            x={orbX - 9 - i * 4 + r() * 10}
            y={SEA + y}
            width={18 + i * 7}
            height={1.6}
            rx={0.8}
          />
        ))}
      </g>
      <path
        className="vs-land"
        d={`M${cx - 150} ${SEA} Q${cx - 104} ${ground + 3} ${cx - 86} ${ground + 4} L400 ${ground - 2} L400 ${SEA + 4} Z`}
      />
      <g className="vs-mirror" transform={`translate(0 ${SEA * 2 + 2}) scale(1 -1)`}>
        <g transform={zoom}>{house}</g>
      </g>
      <g transform={zoom}>{house}</g>
    </svg>
  );
});
