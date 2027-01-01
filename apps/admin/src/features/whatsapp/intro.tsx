import { WHATSAPP_LOCKED, WhatsappDemo } from "../villas/paid-features.tsx";
import { PaidPromo } from "../villas/paid-promo.tsx";

const RULES = [
  [
    "Mac açık kalmalı",
    "Mac ya da program kapalıyken mesaj gelmez. Yeniden açınca son 14 günde kaçanlar gelir.",
  ],
  ["Yalnız yazı okunur", "Sesli mesajdaki ve fotoğraftaki tarihleri takvimden kendiniz kapatın."],
  [
    "Rezervasyonunuz korunur",
    "Sizin rezervasyonunuzla çakışan kapatma takvime işlenmez, kırmızı uyarı çıkar.",
  ],
] as const;

/** Sayfanın ne işe yaradığı ve bilinmesi gerekenler. Kilitliyken yalnız tanıtım görünür. */
export function WhatsappIntro({
  allowed,
  paired,
  onSetup,
  onHide,
}: {
  allowed: boolean;
  paired: boolean;
  onSetup: () => void;
  onHide: () => void;
}) {
  return (
    <div className="wa-intro">
      <PaidPromo
        feature="whatsappCalendar"
        title="Takvimi tek tek kapatmayın"
        text="Villa grubuna yazılan tarih buraya kendiliğinden düşer. Siz mesaja bakıp onaylarsınız, takvim kapanır."
        button={
          allowed ? (paired ? "Grup ekle" : "Bilgisayarı ve grupları bağla") : "Nasıl açtırırım?"
        }
        icon="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.8 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"
        onOpen={onSetup}
        locked={WHATSAPP_LOCKED}
      >
        <WhatsappDemo />
      </PaidPromo>
      {allowed ? (
        <section aria-labelledby="wa-rules">
          <header>
            <h3 id="wa-rules">Kullanırken bilmeniz gerekenler</h3>
            <button type="button" className="tk-sort" onClick={onHide}>
              Anladım, gizle
            </button>
          </header>
          <ul>
            {RULES.map(([title, text]) => (
              <li key={title}>
                <strong>{title}</strong>
                <p>{text}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
