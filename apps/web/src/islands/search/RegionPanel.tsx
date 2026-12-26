import { useMemo, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { fill, t } from "../../lib/i18n.ts";
import { isCovered, isPartial, matchRegions, type RegionNode } from "../../lib/region-tree.ts";

/**
 * Bölge penceresi: sekmeler (Tümü + ağacın düzeyleri) ve düz liste — simge, ad, bağlı olduğu yerler, villa sayısı.
 * Çoklu seçim ağaç kurallarıyla çalışır (üst bölge altlarını kapsar). Sekme adları düzey sayısına göre: iki düzeyde
 * "Bölgeler / Mahalleler", üç düzeyde arada "İlçeler". Tek düzeyde sekme gösterilmez.
 */
const ICONS: Record<"region" | "town" | "area", ReactNode> = {
  region: <path d="M9 4 3.5 6.5v13L9 17l6 3 5.5-2.5v-13L15 7 9 4ZM9 4v13M15 7v13" />,
  town: (
    <path d="M4 20.5V10h5V4h7v6h4v10.5H4ZM9 10v10.5M16 10v10.5M12.5 7.5v0M12.5 11v0M12.5 14.5v0" />
  ),
  area: (
    <>
      <path d="M12 21.5s7-6 7-11.5a7 7 0 0 0-14 0c0 5.5 7 11.5 7 11.5Z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
};
type Level = keyof typeof ICONS;

const levelsOf = (nodes: RegionNode[]): Level[] => {
  const max = Math.max(0, ...nodes.map((n) => n.depth));
  return max === 0 ? ["region"] : max === 1 ? ["region", "area"] : ["region", "town", "area"];
};

/** Listede ok tuşlarıyla gezinme (arama kutusundan aşağı ok ilk satıra iner). */
export function moveRow(e: KeyboardEvent<HTMLElement>, panel: HTMLElement | null) {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  const rows = [...(panel?.querySelectorAll<HTMLInputElement>(".rp-row input") ?? [])];
  if (!rows.length) return;
  e.preventDefault();
  const i = rows.indexOf(document.activeElement as HTMLInputElement);
  const next = e.key === "ArrowDown" ? Math.min(i + 1, rows.length - 1) : Math.max(i - 1, 0);
  rows[next]?.focus();
}

export function RegionPanel({
  locale,
  nodes,
  sel,
  query,
  onToggle,
  panelRef,
}: {
  locale: string;
  /** Ağaç sırasında bütün bölgeler. */
  nodes: RegionNode[];
  sel: ReadonlySet<string>;
  query: string;
  onToggle: (n: RegionNode) => void;
  panelRef: RefObject<HTMLDivElement | null>;
}) {
  const L = t(locale);
  const levels = useMemo(() => levelsOf(nodes), [nodes]);
  const levelOf = (n: RegionNode): Level =>
    levels[Math.min(n.depth, levels.length - 1)] ?? "region";
  const [tab, setTab] = useState<Level | null>(null);
  const one: Record<Level, string> = { region: L.rpRegion, town: L.rpTown, area: L.rpArea };
  const many: Record<Level, string> = { region: L.rpRegions, town: L.rpTowns, area: L.rpAreas };
  const rows = matchRegions(nodes, query).filter((n) => !tab || levelOf(n) === tab);
  const parents = (n: RegionNode) => {
    const out: string[] = [];
    for (let p = n.parent; p; p = p.parent) out.push(p.name);
    return out.join(", ");
  };
  return (
    <div className="rp" ref={panelRef} onKeyDown={(e) => moveRow(e, panelRef.current)}>
      {levels.length > 1 ? (
        <div className="rp-tabs" role="group" aria-label={L.destination}>
          {[null, ...levels].map((l) => (
            <button
              key={l ?? "all"}
              type="button"
              aria-pressed={tab === l}
              onClick={() => setTab(l)}
            >
              {l ? many[l] : L.rpAll}
            </button>
          ))}
        </div>
      ) : null}
      {rows.length ? (
        <ul className="rp-list">
          {rows.map((n) => {
            const on = isCovered(n, sel);
            const part = isPartial(n, sel);
            const level = levelOf(n);
            const sub = [one[level], parents(n)].filter(Boolean).join(" · ");
            return (
              <li key={n.slug}>
                <label className={`rp-row${on ? " is-on" : part ? " is-part" : ""}`}>
                  <input
                    type="checkbox"
                    className="sr-only"
                    aria-label={n.name}
                    aria-describedby={`rp-${n.slug}`}
                    checked={on}
                    ref={(el) => {
                      if (el) el.indeterminate = part;
                    }}
                    onChange={() => onToggle(n)}
                  />
                  <span className="rp-ic" aria-hidden="true">
                    <svg viewBox="0 0 24 24">
                      {on ? <path d="m5 12.5 4.5 4.5L19 7.5" /> : ICONS[level]}
                    </svg>
                  </span>
                  <span className="rp-text" id={`rp-${n.slug}`}>
                    <strong>{n.name}</strong>
                    <small>{sub}</small>
                  </span>
                  {n.count !== null ? (
                    <span className="rp-count">
                      {fill(n.count === 1 ? L.rpVilla : L.rpVillas, { n: n.count })}
                    </span>
                  ) : null}
                </label>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="pk-empty" role="status">
          {query.trim() ? fill(L.rpNone, { q: query.trim() }) : L.pickEmpty}
        </p>
      )}
    </div>
  );
}
