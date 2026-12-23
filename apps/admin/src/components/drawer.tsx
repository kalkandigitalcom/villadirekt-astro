import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * Sağdan açılan önizleme paneli (T5). Yerel <dialog> üzerine kurulu: odak içeride kalır, Esc ve arka plan
 * tıklaması kapatır, kapanınca odak açan öğeye döner. Dar ekranda tam genişlik.
 */
export function Drawer({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  wide,
}: {
  open: boolean;
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!open || !d) return;
    opener.current = document.activeElement;
    if (!d.open) {
      if (typeof d.showModal === "function") d.showModal();
      else d.setAttribute("open", "");
    }
    // Kapanışta (open=false olunca bileşen null döner; temizleme burada çalışır) odak açan öğeye döner.
    return () => {
      if (d.open && typeof d.close === "function") d.close();
      const el = opener.current as HTMLElement | null;
      if (el?.isConnected) el.focus();
    };
  }, [open]);
  if (!open) return null;
  return (
    <dialog
      ref={ref}
      className={`drawer ${wide ? "drawer-wide" : ""}`}
      aria-labelledby={`${id}-t`}
      onCancel={(e) => (e.preventDefault(), onClose())}
      onClick={(e) => {
        // Arka plan (dialog kutusunun dışı) tıklaması kapatır.
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="drawer-inner">
        <header className="drawer-head">
          <div className="drawer-titles">
            <h2 id={`${id}-t`}>{title}</h2>
            {subtitle ? <div className="drawer-sub">{subtitle}</div> : null}
          </div>
          <button type="button" className="icon-btn" aria-label="Paneli kapat" onClick={onClose}>
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </header>
        <div className="drawer-body">{children}</div>
        {footer ? <footer className="drawer-foot">{footer}</footer> : null}
      </div>
    </dialog>
  );
}
