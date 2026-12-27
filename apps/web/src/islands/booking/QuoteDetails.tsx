import type { Quote } from "../../lib/api.ts";
import { fill, localeTag, t } from "../../lib/i18n.ts";
import { useCurrency } from "../useCurrency.ts";

/**
 * Sunucu teklifinin dökümü (takvim ve talep formu ortak): "Rezervasyon detayları" (gece fiyatı × gece, indirim,
 * temizlik, havuz ısıtma) ve "Ödeme" (ön ödeme, girişte kalan, toplam). Burada hesap yapılmaz; satır tutarları
 * sunucunun verdiği gecelik fiyat × gece sayısıdır.
 */
export function QuoteDetails({
  quote: q,
  locale,
  payment = true,
}: {
  quote: Quote;
  locale: string;
  /** false: "Ödeme" bölümü çizilmez (rezervasyon formundaki bilet toplamı kendisi gösterir). */
  payment?: boolean;
}) {
  const L = t(locale);
  const { cur, money, moneyFrom } = useCurrency(locale);
  const view = q.prepayment;
  if (!q.bookable || !view || !q.breakdown) return null;
  return (
    <div className="qd">
      <section aria-label={L.bookingDetails}>
        <h3 className="qd-label">{L.bookingDetails}</h3>
        <dl className="qd-rows">
          {q.breakdown.segments.map((s) => (
            <div key={s.checkIn}>
              <dt>
                {s.baseNightlyMinor !== null ? (
                  <del>{moneyFrom(s.baseNightlyMinor, s.currency)}</del>
                ) : null}{" "}
                <span className="qd-muted">{moneyFrom(s.nightlyMinor, s.currency)} ×</span>{" "}
                <strong>
                  {s.nights} {L.nightsCap}
                </strong>
              </dt>
              <dd>{moneyFrom(s.nightlyMinor * s.nights, s.currency)}</dd>
            </div>
          ))}
          {view.discountMinor > 0 ? (
            <div>
              <dt className="is-save">{payment ? L.discount : L.rqSaving}</dt>
              <dd className="is-save">
                {payment ? "−" : ""}
                {money(view.discountMinor)}
              </dd>
            </div>
          ) : null}
          {view.cleaningMinor > 0 ? (
            <div>
              <dt>{L.cleaningFeeLabel}</dt>
              <dd>{money(view.cleaningMinor)}</dd>
            </div>
          ) : null}
          {view.poolHeatingMinor > 0 ? (
            <div>
              <dt>{L.poolHeatingFee}</dt>
              <dd>{money(view.poolHeatingMinor)}</dd>
            </div>
          ) : null}
        </dl>
      </section>
      {payment ? (
        <section aria-label={L.paymentTitle} className="qd-pay">
          <h3 className="qd-label">{L.paymentTitle}</h3>
          <dl className="qd-rows">
            <div>
              <dt>{L.prepaymentLabel}</dt>
              <dd>{money(view.prepaymentMinor)}</dd>
            </div>
            <div>
              <dt>{L.remainingOnArrival}</dt>
              <dd>{money(view.remainingMinor)}</dd>
            </div>
            <div className="qd-total">
              <dt>{L.totalAmount}</dt>
              <dd>{money(view.totalMinor)}</dd>
            </div>
          </dl>
        </section>
      ) : null}
      {q.breakdown.exchangeRates.map((r) =>
        r.rate ? (
          <p key={r.currency} className="qd-note">
            {fill(L.rateNote, {
              c: r.currency,
              r: Number(r.rate).toLocaleString(localeTag(locale)),
            })}
          </p>
        ) : null,
      )}
      {cur !== "TRY" ? <p className="qd-note">{L.curPayNote}</p> : null}
      {view.depositMinor ? (
        <p className="qd-note">
          {L.deposit}: {money(view.depositMinor)} — {L.depositNote}
        </p>
      ) : null}
    </div>
  );
}
