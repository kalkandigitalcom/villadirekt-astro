/**
 * Dövizli rezervasyonlarda rezervasyon anındaki döviz tutarları ve sabitlenen kur ("Orijinal Toplam",
 * "Orijinal Temizlik", "Kur"). Değerler rezervasyon kaydındaki snapshot'tan gelir; tarih/villa değişmedikçe
 * yeniden hesaplanmaz.
 */
export interface CurrencyLockValues {
  quoteCurrency: string;
  exchangeRate: string | null;
  /** İndirim uygulanmış konaklama tutarı, villanın para biriminde (kuruş/cent). */
  accommodationOriginalMinor?: number | null;
  cleaningOriginalMinor?: number | null;
  cleaningCurrency?: string | null;
  /** Havuz ısıtma (yalnız seçildiyse dolu) ve hasar depozitosu: kendi para birimlerinde. */
  poolHeatingOriginalMinor?: number | null;
  poolHeatingCurrency?: string | null;
  depositOriginalMinor?: number | null;
  depositCurrency?: string | null;
}

const amount = (minor: number, currency: string) =>
  `${(minor / 100).toLocaleString("tr-TR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${currency}`;

/** "1 GBP = 66,28 TL" (TRY rezervasyonda "TRY"). */
export const rateLine = (currency: string, rate: string | null) =>
  rate && currency !== "TRY"
    ? `1 ${currency} = ${Number(rate).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} TL`
    : "TRY";

/** Döviz cinsinden, sıfırdan büyük tutar (TL'de ya da yoksa null). */
const foreign = (minor: number | null | undefined, currency: string | null | undefined) =>
  minor && minor > 0 && currency && currency !== "TRY" ? amount(minor, currency) : null;

/** Rezervasyonun kuru sabitlenmiş (villa fiyatı dövizle). */
const quoteForeign = (v: CurrencyLockValues) =>
  v.quoteCurrency !== "TRY" && v.exchangeRate !== null && Number(v.exchangeRate) > 0;

/** Şeritte gösterilecek en az bir döviz bilgisi var mı (TL fiyatlı villada dövizli depozito da sayılır). */
export const isForeign = (v: CurrencyLockValues) =>
  quoteForeign(v) ||
  foreign(v.cleaningOriginalMinor, v.cleaningCurrency) !== null ||
  foreign(v.poolHeatingOriginalMinor, v.poolHeatingCurrency) !== null ||
  foreign(v.depositOriginalMinor, v.depositCurrency) !== null;

/** Rezervasyon anındaki döviz tutarları ve kur: tek satırlık, sade bir şerit (dar ekranda alta kayar). */
export function CurrencyLock({ v }: { v: CurrencyLockValues }) {
  if (!isForeign(v)) return null;
  const total = quoteForeign(v) ? foreign(v.accommodationOriginalMinor, v.quoteCurrency) : null;
  const cleaning = foreign(v.cleaningOriginalMinor, v.cleaningCurrency);
  const pool = foreign(v.poolHeatingOriginalMinor, v.poolHeatingCurrency);
  const deposit = foreign(v.depositOriginalMinor, v.depositCurrency);
  return (
    <div className="fx-strip" role="group" aria-label="Rezervasyon anındaki döviz bilgisi">
      <span className="fx-tag">
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
          <rect
            x="3"
            y="7"
            width="10"
            height="7"
            rx="1.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <path
            d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        </svg>
        Rezervasyon anında sabitlendi
      </span>
      {total ? (
        <span className="fx-item" title="Rezervasyon anındaki döviz toplamı (indirimli konaklama)">
          <span className="fx-k">Orijinal Toplam</span>
          <strong>{total}</strong>
        </span>
      ) : null}
      {cleaning ? (
        <span className="fx-item" title="Döviz bazlı temizlik ücreti">
          <span className="fx-k">Orijinal Temizlik</span>
          <strong>{cleaning}</strong>
        </span>
      ) : null}
      {pool ? (
        <span className="fx-item" title="Döviz bazlı havuz ısıtma ücreti (tüm geceler)">
          <span className="fx-k">Orijinal Havuz Isıtma</span>
          <strong>{pool}</strong>
        </span>
      ) : null}
      {deposit ? (
        <span
          className="fx-item"
          title="Hasar depozitosu; toplama dahil değil, hasar olmadığı takdirde aynı para biriminde iade edilir"
        >
          <span className="fx-k">Depozito</span>
          <strong>{deposit}</strong>
          <span className="fx-note">iade edilir</span>
        </span>
      ) : null}
      {quoteForeign(v) ? (
        <span className="fx-item" title="Rezervasyon anındaki kur">
          <span className="fx-k">Kur</span>
          <strong>{rateLine(v.quoteCurrency, v.exchangeRate)}</strong>
        </span>
      ) : null}
    </div>
  );
}
