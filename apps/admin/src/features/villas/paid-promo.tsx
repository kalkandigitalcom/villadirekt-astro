import { Link } from "@tanstack/react-router";
import { useId, useState, type ReactNode } from "react";
import { Button, Modal } from "../../components/ui.tsx";
import { useMe } from "../../lib/auth.ts";
import "../../paid.css";

export interface LockedText {
  /** Özelliğin ne yaptığı. */
  what: string;
  /** Kilitliyken işin nasıl yapılacağı. */
  meanwhile: string;
  /** WhatsApp'ta hazır gelen mesaj. */
  ask: string;
}

const LOCK_ICON = "M5.5 10.5h13V20h-13z M8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3 M12 14.2v2.2";

/**
 * Ücretli özelliğin tanıtım alanı. Kilitliyse düğme özelliği değil, nasıl açtırılacağını anlatan pencereyi açar.
 * Asıl kilit sunucudadır. `children` sağdaki canlı örnektir (yalnız görsel).
 */
export function PaidPromo({
  feature,
  title,
  text,
  button,
  icon,
  onOpen,
  locked: lockedText,
  children,
}: {
  feature: "priceImport" | "driveImport" | "whatsappCalendar";
  title: string;
  text: string;
  button: string;
  icon: string;
  onOpen: () => void;
  locked: LockedText;
  children: ReactNode;
}) {
  const id = useId();
  const state = useMe().data?.[feature];
  const allowed = state?.allowed ?? false;
  const [locked, setLocked] = useState(false);
  return (
    <>
      <section className="mp" aria-labelledby={id}>
        <div className="mp-text">
          <h3 id={id}>{title}</h3>
          <p>{text}</p>
          <button
            type="button"
            className="mp-btn"
            onClick={allowed ? onOpen : () => setLocked(true)}
          >
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden>
              <path
                d={allowed ? icon : LOCK_ICON}
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            {button}
          </button>
          {allowed && !state?.enabled ? (
            <p className="mp-note">
              Müşterilere kilitli, yalnız siz kullanabilirsiniz.{" "}
              <Link to="/ayarlar" search={{ tab: "ucretli" }}>
                Kilidi yönet
              </Link>
            </p>
          ) : null}
        </div>
        <div className="mp-demo" aria-hidden>
          {children}
        </div>
      </section>
      {locked ? (
        <LockedDialog
          text={lockedText}
          whatsapp={state?.whatsapp ?? null}
          onClose={() => setLocked(false)}
        />
      ) : null}
    </>
  );
}

/** Özellik kapalıyken: ne olduğu ve nasıl açtırılacağı. */
export function LockedDialog({
  text,
  whatsapp,
  onClose,
}: {
  text: LockedText;
  whatsapp: string | null;
  onClose: () => void;
}) {
  return (
    <Modal
      open
      title="Bu özellik ücretlidir"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Kapat</Button>
          {whatsapp ? (
            <a
              className="btn btn-primary btn-md lk-wa"
              href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(text.ask)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              WhatsApp’tan yazın
            </a>
          ) : null}
        </>
      }
    >
      <svg className="lk" viewBox="0 0 64 72" width="84" height="94" fill="none" aria-hidden>
        <path
          className="lk-arc"
          d="M18 34V22a14 14 0 0 1 28 0v12"
          stroke="#10205c"
          strokeWidth="7"
          strokeLinecap="round"
        />
        <rect x="8" y="32" width="48" height="36" rx="10" fill="#10205c" />
        <path d="M32 46v9" stroke="#ffc53d" strokeWidth="6" strokeLinecap="round" />
      </svg>
      <p>{text.what}</p>
      <p>
        {whatsapp
          ? "Panelinizde açtırmak için bize yazın."
          : "Panelinizde açtırmak için yazılımcınıza iletin."}{" "}
        {text.meanwhile}
      </p>
    </Modal>
  );
}
