import { useState } from "react";
import { MONTHS_TR, rangeTr } from "../../lib/dates.ts";
import { formatMoneyShort } from "../../lib/format.ts";
import {
  type DiscountRow,
  discountText,
  type Period,
  type PriceRow,
  priceTone,
} from "./price-calendar.tsx";

export interface Overview {
  prices: PriceRow[];
  discounts: DiscountRow[];
  coverage: {
    from: string;
    to: string;
    unpriced: { firstNight: string; lastNight: string; nights: number }[];
  };
}
export const byDate = <T extends { firstNight: string }>(rows: T[]) =>
  [...rows].sort((a, b) => a.firstNight.localeCompare(b.firstNight));

const DAY = 86_400_000;
const dayIdx = (from: string, iso: string) =>
  Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/**
 * Yılın fiyat görünümü: her dönem fiyatı kadar yüksek bir blok, fiyatsız tarihler taralı boşluk, indirimler
 * altta ince şerit. Bloklar listedekiyle aynı işi görür (dokununca düzenler), bu yüzden okuyucudan gizlidir.
 */
export function PriceYear({
  overview: o,
  currency,
  onEdit,
  onFill,
}: {
  overview: Overview;
  currency: string;
  onEdit: ((p: PriceRow) => void) | null;
  onFill: ((gap: { firstNight: string; lastNight: string }) => void) | null;
}) {
  const [tip, setTip] = useState<string | null>(null);
  const total = Math.max(1, dayIdx(o.coverage.from, o.coverage.to) + 1);
  const place = (r: Pick<Period, "firstNight" | "lastNight">) => {
    const a = Math.max(0, dayIdx(o.coverage.from, r.firstNight));
    const b = Math.min(total, dayIdx(o.coverage.from, r.lastNight) + 1);
    return b > a ? { left: `${(a / total) * 100}%`, width: `${((b - a) / total) * 100}%` } : null;
  };
  const sorted = byDate(o.prices);
  const shown = sorted.flatMap((p, i) => {
    const at = place(p);
    return at ? [{ p, at, tone: priceTone(i) }] : [];
  });
  const same = shown.filter((x) => x.p.currency === currency).map((x) => x.p.nightlyMinor);
  const min = same.length ? Math.min(...same) : 0;
  const max = same.length ? Math.max(...same) : 0;
  const height = (p: PriceRow) =>
    p.currency === currency && max ? Math.max(26, (p.nightlyMinor / max) * 100) : 50;
  const gapNights = o.coverage.unpriced.reduce((n, u) => n + u.nights, 0);
  const start = new Date(`${o.coverage.from}T00:00:00Z`);
  const months = Array.from({ length: 13 }, (_, i) => {
    const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1));
    return {
      name: MONTHS_TR[d.getUTCMonth()] ?? "",
      left: dayIdx(o.coverage.from, d.toISOString().slice(0, 10)),
    };
  }).filter((m) => m.left >= 0 && m.left < total);
  return (
    <section className="py">
      <header>
        <div>
          <h2>Önümüzdeki 12 ay</h2>
          <p>{rangeTr(o.coverage.from, o.coverage.to)}</p>
        </div>
        <dl>
          {same.length ? (
            <>
              <div>
                <dt>En düşük gecelik</dt>
                <dd>{formatMoneyShort(min, currency)}</dd>
              </div>
              <div>
                <dt>En yüksek gecelik</dt>
                <dd>{formatMoneyShort(max, currency)}</dd>
              </div>
            </>
          ) : null}
          <div>
            <dt>Fiyatsız</dt>
            <dd className={gapNights ? "is-gap" : ""}>{gapNights ? `${gapNights} gece` : "Yok"}</dd>
          </div>
        </dl>
      </header>
      <div className="py-plot" aria-hidden onPointerLeave={() => setTip(null)}>
        <div className="py-bars">
          {o.coverage.unpriced.map((u) => {
            const at = place(u);
            const text = `${rangeTr(u.firstNight, u.lastNight)}: fiyat yok`;
            return at ? (
              <button
                key={u.firstNight}
                type="button"
                tabIndex={-1}
                disabled={!onFill}
                className="py-gap"
                style={at}
                onPointerEnter={() => setTip(text)}
                onClick={() => onFill?.(u)}
              />
            ) : null;
          })}
          {shown.map(({ p, at, tone }) => (
            <button
              key={p.id}
              type="button"
              tabIndex={-1}
              disabled={!onEdit}
              className={`py-bar ${tone}`}
              style={{ ...at, height: `${height(p)}%` }}
              onPointerEnter={() =>
                setTip(
                  `${rangeTr(p.firstNight, p.lastNight)}: gecelik ${formatMoneyShort(p.nightlyMinor, p.currency)}`,
                )
              }
              onClick={() => onEdit?.(p)}
            >
              <span>{formatMoneyShort(p.nightlyMinor, p.currency)}</span>
            </button>
          ))}
        </div>
        {o.discounts.some(place) ? (
          <div className="py-disc">
            {o.discounts.map((d) => {
              const at = place(d);
              return at ? (
                <i
                  key={d.id}
                  style={at}
                  onPointerEnter={() =>
                    setTip(`${rangeTr(d.firstNight, d.lastNight)}: ${discountText(d)}`)
                  }
                />
              ) : null;
            })}
          </div>
        ) : null}
        <div className="py-months">
          {months.map((m) => (
            <span key={m.left} style={{ left: `${(m.left / total) * 100}%` }}>
              {m.name.slice(0, 3)}
            </span>
          ))}
        </div>
      </div>
      <p className="py-tip" aria-hidden>
        {tip ?? (
          <>
            <span>
              <i /> Yüksek blok, yüksek fiyat
            </span>
            {gapNights ? (
              <span>
                <i className="is-gap" /> Fiyat girilmemiş
              </span>
            ) : null}
            {o.discounts.some(place) ? (
              <span>
                <i className="is-disc" /> İndirimli
              </span>
            ) : null}
          </>
        )}
      </p>
    </section>
  );
}
