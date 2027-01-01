import type { LockedText } from "./paid-promo.tsx";

/** Ücretli özelliklerin ortak metinleri ve canlı örnekleri (villa sayfası ve Panel ana sayfası). */
export const PRICE_LOCKED: LockedText = {
  what: "Ev sahibinin mesajını yapıştırarak ya da fiyat listesinin fotoğrafını yükleyerek bütün dönemleri tek seferde girersiniz.",
  meanwhile: "Bu sırada fiyatları “Dönem ekle” ile girmeye devam edebilirsiniz.",
  ask: "Merhaba, villa panelindeki mesajdan ve fotoğraftan fiyat girme özelliğini açtırmak istiyorum.",
};

export const DRIVE_LOCKED: LockedText = {
  what: "Ev sahibinin Google Drive linkini ya da ZIP dosyasını vererek bütün fotoğrafları tek seferde villaya eklersiniz.",
  meanwhile: "Bu sırada fotoğrafları bilgisayarınızdan yüklemeye devam edebilirsiniz.",
  ask: "Merhaba, villa panelindeki Drive linkinden ve ZIP’ten fotoğraf aktarma özelliğini açtırmak istiyorum.",
};

export const WHATSAPP_LOCKED: LockedText = {
  what: "Villa gruplarına yazılan “5-10 Temmuz kapatalım” mesajları panele düşer, tek dokunuşla onaylarsınız ve takvim kapanır.",
  meanwhile: "Bu sırada tarihleri Uygunluk Takvimi’nden kapatmaya devam edebilirsiniz.",
  ask: "Merhaba, villa panelindeki WhatsApp gruplarından takvim kapatma özelliğini açtırmak istiyorum.",
};

/** Tanıtımdaki örnek: solda gelen mesaj satırı, sağda ondan çıkan dönem. */
const PROMO_ROWS = [
  ["1-15 haziran 8.000", "1 – 15 Haziran", "₺8.000"],
  ["16-30 haziran 9.500", "16 – 30 Haziran", "₺9.500"],
  ["temmuz ağustos 12.000", "1 Temmuz – 31 Ağustos", "₺12.000"],
] as const;

export function PriceDemo() {
  return (
    <>
      <div className="mp-msg">
        {PROMO_ROWS.map(([line]) => (
          <span key={line}>{line}</span>
        ))}
      </div>
      <div className="mp-out">
        {PROMO_ROWS.map(([line, range, price]) => (
          <span key={line}>
            {range} <b>{price}</b>
          </span>
        ))}
      </div>
    </>
  );
}

export function DriveDemo() {
  return (
    <>
      <div className="drv-link">
        <span>drive.google.com/…</span>
        <span>fotograflar.zip</span>
      </div>
      <div className="drv-grid">
        {["#7cc4f5", "#f6c667", "#8fd6a8", "#f3a683", "#a9b8ff", "#6fd3d0"].map((tint) => (
          <svg key={tint} viewBox="0 0 48 36">
            <rect width="48" height="36" rx="6" fill={tint} />
            <circle cx="36" cy="10" r="4" fill="#fff" />
            <path d="M4 32 17 16l9 10 6-6 12 12z" fill="#fff" opacity=".85" />
          </svg>
        ))}
      </div>
    </>
  );
}

export function WhatsappDemo() {
  return (
    <>
      <div className="mp-msg">
        <span>5-10 temmuz kapatalım</span>
      </div>
      <div className="wa-demo">
        <b>Temmuz</b>
        {[4, 5, 6, 7, 8, 9, 10, 11].map((d) => (
          <i key={d} className={d >= 5 && d <= 9 ? "is-shut" : ""}>
            {d}
          </i>
        ))}
      </div>
    </>
  );
}
