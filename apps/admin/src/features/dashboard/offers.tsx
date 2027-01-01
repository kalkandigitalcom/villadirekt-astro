import { Link } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "../../components/ui.tsx";
import { useCan, useMe } from "../../lib/auth.ts";
import {
  DRIVE_LOCKED,
  DriveDemo,
  PRICE_LOCKED,
  PriceDemo,
  WHATSAPP_LOCKED,
  WhatsappDemo,
} from "../villas/paid-features.tsx";
import { LockedDialog, type LockedText } from "../villas/paid-promo.tsx";
import { offerVisible, readOffers, writeOffers } from "./offers-state.ts";

const FEATURES: {
  key: "priceImport" | "driveImport" | "whatsappCalendar";
  permission: string;
  title: string;
  text: string;
  /** Açıldıktan sonra nereden kullanılacağı. */
  where: string;
  to: "/villalar" | "/whatsapp-kapatmalari";
  locked: LockedText;
  demo: ReactNode;
}[] = [
  {
    key: "whatsappCalendar",
    permission: "availability.create",
    title: "Takvimi WhatsApp’tan kapatın",
    text: "Villa grubuna yazılan tarih panelinize düşer. Siz onaylarsınız, takvim kapanır.",
    where: "Açıldı. Bilgisayarınızı ve gruplarınızı bağlayıp kullanın.",
    to: "/whatsapp-kapatmalari",
    locked: WHATSAPP_LOCKED,
    demo: <WhatsappDemo />,
  },
  {
    key: "priceImport",
    permission: "prices.create",
    title: "Fiyatları mesajdan girin",
    text: "Ev sahibinin mesajını yapıştırın, bütün dönemler kendiliğinden dolsun.",
    where: "Açıldı. Bir villaya girip Fiyatlar sekmesinden kullanın.",
    to: "/villalar",
    locked: PRICE_LOCKED,
    demo: <PriceDemo />,
  },
  {
    key: "driveImport",
    permission: "media.create",
    title: "Fotoğrafları linkten aktarın",
    text: "Drive linkini ya da ZIP dosyasını verin, fotoğraflar villaya eklensin.",
    where: "Açıldı. Bir villaya girip Görseller sekmesinden kullanın.",
    to: "/villalar",
    locked: DRIVE_LOCKED,
    demo: <DriveDemo />,
  },
];

/** Ücretli özelliklerin Panel'deki tanıtımı. Super Admin müşterinin gördüğü hâlini görür. */
export function Offers() {
  const can = useCan();
  const me = useMe().data;
  const userId = me?.user.id ?? "";
  const superAdmin = me?.isSuperAdmin ?? false;
  const [memory, setMemory] = useState(() => readOffers(userId));
  const [asking, setAsking] = useState<(typeof FEATURES)[number] | null>(null);
  const [now] = useState(() => Date.now());

  const mine = FEATURES.flatMap((f) => {
    const state = me?.[f.key];
    return state && can(f.permission) ? [{ ...f, enabled: state.enabled }] : [];
  });
  const fresh = mine
    .filter((f) => f.enabled && memory.open[f.key] === undefined)
    .map((f) => f.key)
    .join();
  useEffect(() => {
    if (!fresh || !userId) return;
    setMemory((m) => {
      const open = { ...m.open };
      for (const k of fresh.split(",")) open[k] = Date.now();
      const next = { ...m, open };
      writeOffers(userId, next);
      return next;
    });
  }, [fresh, userId]);

  const shown = mine.filter((f) => !(superAdmin && f.enabled) && offerVisible(memory, f, now));
  if (!shown.length) return null;
  const dismiss = () => {
    const next = {
      no: shown.some((f) => !f.enabled) ? [...memory.no, Date.now()] : memory.no,
      open: {
        ...memory.open,
        ...Object.fromEntries(shown.filter((f) => f.enabled).map((f) => [f.key, 0])),
      },
    };
    writeOffers(userId, next);
    setMemory(next);
  };
  return (
    <section className="dh-sec" aria-labelledby="offers-title">
      <header>
        <h2 id="offers-title">Panelinize yeni özellikler</h2>
        <Button size="sm" variant="ghost" onClick={dismiss}>
          Şimdi değil
        </Button>
      </header>
      <div className="offers">
        {shown.map((f) => (
          <article key={f.key} className="mp">
            <div className="mp-text">
              <h3>{f.title}</h3>
              <p>{f.enabled ? f.where : f.text}</p>
              {f.enabled ? (
                <Link to={f.to} className="mp-btn">
                  Kullanmaya başla
                </Link>
              ) : (
                <button type="button" className="mp-btn" onClick={() => setAsking(f)}>
                  Nasıl açtırırım?
                </button>
              )}
            </div>
            <div className="mp-demo" aria-hidden>
              {f.demo}
            </div>
          </article>
        ))}
      </div>
      {superAdmin ? (
        <p className="offers-note">
          Müşterileriniz bunu görüyor, düğme de onlara çıkan pencereyi açar.{" "}
          <Link to="/ayarlar" search={{ tab: "ucretli" }}>
            Kilitleri yönet
          </Link>
        </p>
      ) : null}
      {asking ? (
        <LockedDialog
          text={asking.locked}
          whatsapp={me?.[asking.key]?.whatsapp ?? null}
          onClose={() => setAsking(null)}
        />
      ) : null}
    </section>
  );
}
