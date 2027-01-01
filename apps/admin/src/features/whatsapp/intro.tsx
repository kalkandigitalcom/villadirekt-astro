import { PaidPromo, type LockedText } from "../villas/paid-promo.tsx";

const LOCKED: LockedText = {
  what: "Villa gruplarına yazılan “5-10 Temmuz kapatalım” mesajları panele düşer, tek dokunuşla onaylarsınız ve takvim kapanır.",
  meanwhile: "Bu sırada tarihleri Uygunluk Takvimi’nden kapatmaya devam edebilirsiniz.",
  ask: "Merhaba, villa panelindeki WhatsApp gruplarından takvim kapatma özelliğini açtırmak istiyorum.",
};

const RULES = [
  [
    "Çıkış günü açık kalır",
    "“5-10 Temmuz” yazılınca 5, 6, 7, 8 ve 9 Temmuz geceleri kapanır. 10 Temmuz’da yeni misafir girebilir.",
  ],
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
        locked={LOCKED}
      >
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
