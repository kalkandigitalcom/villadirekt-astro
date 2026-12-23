import { useMemo } from "react";
import type { CalendarOverlay, DayDecor } from "../../components/date-picker.tsx";
import { formatMoney } from "../../lib/format.ts";
import { isIsoDate, longTr, shortTr } from "../../lib/dates.ts";

/**
 * Fiyat dönemi / indirim takvim katmanı — YALNIZ GÖRSEL BİLGİ.
 * Kayıtlı dönemler tarih seçicide şerit olarak gösterilir; seçim, kayıt ve hesaplama mantığı değişmez
 * (aynı DateRangeField, aynı değerler, aynı istekler). Veri: GET /villas/:id/prices yanıtı.
 *
 * Görsel dil (her iki temada CVD/kontrast doğrulandı):
 *  - Fiyat dönemi: gün altında düz şerit; bitişik dönemler iki ton arasında sırayla (koyu/açık mavi)
 *    ve dönem başı/sonunda boşluklu yuvarlak uç — dönemler hem renk hem boşlukla ayrışır.
 *  - İndirim / özel fiyat: şeridin üstünde ayrı, kesikli turkuaz çizgi (renk + desen + konum).
 *  - Düzenlenen dönemin KAYITLI tarihleri: turuncu şerit; yeni seçim mevcut mavi bant (karışmaz).
 *  - İşaretsiz gün: fiyat tanımlı değil.
 */

export interface Period {
  id: string;
  firstNight: string;
  lastNight: string;
  checkOut: string;
  nights: number;
}
export interface PriceRow extends Period {
  nightlyMinor: number;
  currency: string;
}
export interface DiscountRow extends Period {
  kind: "percent" | "fixed";
  percentBp: number | null;
  fixedMinor: number | null;
  fixedCurrency: string | null;
}

const within = (d: string, p: Period) => d >= p.firstNight && d <= p.lastNight;
const rangeText = (p: { firstNight: string; lastNight: string }) =>
  `${shortTr(p.firstNight, p.firstNight.slice(0, 4) !== p.lastNight.slice(0, 4))} – ${shortTr(p.lastNight, true)}`;

/** Takvim ve tablo aynı tonu kullanır: tarih sırasındaki konuma göre iki ton dönüşümlü. */
export const priceTone = (index: number) => (index % 2 === 0 ? "pc-t0" : "pc-t1");

export const discountText = (d: DiscountRow) =>
  d.kind === "percent"
    ? `%${(d.percentBp ?? 0) / 100} indirim`
    : `özel fiyat ${formatMoney(d.fixedMinor, d.fixedCurrency ?? "TRY")}/gece`;

/** Seçili aralıkla kesişen kayıtlı dönemler (bilgilendirme; doğrulama sunucuda). */
export function overlapping<T extends Period>(
  rows: T[],
  from: string,
  to: string,
  excludeId?: string,
): T[] {
  if (!isIsoDate(from) || !isIsoDate(to) || to < from) return [];
  return rows.filter((r) => r.id !== excludeId && r.firstNight <= to && r.lastNight >= from);
}

export function usePriceOverlay({
  prices,
  discounts,
  editingId,
}: {
  prices: PriceRow[];
  discounts: DiscountRow[];
  /** Düzenlenen fiyat döneminin kimliği (kayıtlı tarihleri ayrıca vurgulanır) */
  editingId?: string | undefined;
}): CalendarOverlay {
  return useMemo(() => {
    const sorted = [...prices].sort((a, b) => a.firstNight.localeCompare(b.firstNight));
    const discs = [...discounts].sort((a, b) => a.firstNight.localeCompare(b.firstNight));
    const editing = editingId ? sorted.find((p) => p.id === editingId) : undefined;
    const priceAt = (d: string) => {
      const i = sorted.findIndex((p) => within(d, p));
      const p = sorted[i];
      return p ? { p, i } : null;
    };
    const discAt = (d: string) => discs.find((x) => within(d, x)) ?? null;

    const decorate = (d: string): DayDecor | null => {
      const hit = priceAt(d);
      const disc = discAt(d);
      const isEdit = !!hit && hit.p.id === editingId;
      const labels: string[] = [];
      if (hit)
        labels.push(
          `${isEdit ? "düzenlenen dönem (kayıtlı tarihler)" : "fiyat dönemi"} ${rangeText(hit.p)}, ${formatMoney(hit.p.nightlyMinor, hit.p.currency)} gecelik`,
        );
      else labels.push("fiyat tanımlı değil");
      if (disc) labels.push(discountText(disc));
      return {
        className: hit ? (isEdit ? "pc-day pc-edit-day" : "pc-day") : "pc-empty",
        label: labels.join("; "),
        content:
          hit || disc ? (
            <>
              {disc ? (
                <i
                  className={`pc-dbar${d === disc.firstNight ? " pc-s" : ""}${d === disc.lastNight ? " pc-e" : ""}`}
                />
              ) : null}
              {hit ? (
                <i
                  className={`pc-bar ${isEdit ? "pc-edit" : priceTone(hit.i)}${d === hit.p.firstNight ? " pc-s" : ""}${d === hit.p.lastNight ? " pc-e" : ""}`}
                />
              ) : null}
            </>
          ) : null,
      };
    };

    const describe = (d: string) => {
      const hit = priceAt(d);
      const disc = discAt(d);
      const isEdit = !!hit && hit.p.id === editingId;
      // Tek akışta satır içi metin (sabit yükseklikli satıra sığar; takvim kaymaz).
      return (
        <>
          <strong>{longTr(d)}</strong>
          <span className="pc-sep" aria-hidden>
            {" · "}
          </span>
          {hit ? (
            <span className="pc-info-row">
              <i className={`pc-sw ${isEdit ? "pc-edit" : priceTone(hit.i)}`} aria-hidden />
              {isEdit ? "Düzenlenen dönem (kayıtlı): " : "Fiyat dönemi: "}
              {rangeText(hit.p)} ({hit.p.nights} gece) ·{" "}
              <b>{formatMoney(hit.p.nightlyMinor, hit.p.currency)}</b>/gece
            </span>
          ) : (
            <span className="pc-info-row pc-info-none">
              <i className="pc-sw pc-sw-none" aria-hidden />
              Fiyat tanımlı değil
            </span>
          )}
          {disc ? (
            <>
              <span className="pc-sep" aria-hidden>
                {" · "}
              </span>
              <span className="pc-info-row">
                <i className="pc-sw pc-sw-disc" aria-hidden />
                {disc.kind === "percent" ? "İndirim " : "Özel fiyat "}
                <b>
                  {disc.kind === "percent"
                    ? `%${(disc.percentBp ?? 0) / 100}`
                    : `${formatMoney(disc.fixedMinor, disc.fixedCurrency ?? "TRY")}/gece`}
                </b>{" "}
                ({rangeText(disc)})
              </span>
            </>
          ) : null}
        </>
      );
    };

    const legend = (
      <>
        <li>
          <i className="pc-sw pc-sw-price" aria-hidden />
          Fiyat dönemi
        </li>
        <li>
          <i className="pc-sw pc-sw-disc" aria-hidden />
          İndirim / özel fiyat
        </li>
        {editing ? (
          <li>
            <i className="pc-sw pc-sw-edit" aria-hidden />
            Düzenlenen dönem (kayıtlı tarihler)
          </li>
        ) : null}
        <li>
          <i className="pc-sw pc-sw-sel" aria-hidden />
          {editing ? "Yeni seçim" : "Seçiminiz"}
        </li>
        <li>
          <i className="pc-sw pc-sw-none" aria-hidden />
          Fiyatsız gün
        </li>
      </>
    );

    return {
      decorate,
      describe,
      legend,
      idle: (
        <span className="pc-idle">
          Bir günün üzerine gelin veya dokunun: dönem ve fiyat bilgisi burada görünür.
          {editing ? ` Düzenlenen dönem: ${rangeText(editing)}.` : ""}
        </span>
      ),
    };
  }, [prices, discounts, editingId]);
}
