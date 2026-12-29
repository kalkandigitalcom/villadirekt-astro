import { useBlocker } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Icon, type IconName } from "../../components/icon.tsx";
import { Button, Checkbox, Modal } from "../../components/ui.tsx";
import "../../content.css";
import "../../settings.css";

/** Ayar kutusu: simge, başlık ve ne işe yaradığı. */
export function Box({
  icon,
  title,
  text,
  action,
  children,
}: {
  icon: IconName;
  title: string;
  text?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="st-box">
      <header className="st-head">
        <span className="st-ic">
          <Icon name={icon} size={20} />
        </span>
        <div>
          <h2>{title}</h2>
          {text ? <p>{text}</p> : null}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

/** Aç/kapat anahtarı ve altında ne yaptığı. */
export function Switch({
  label,
  text,
  checked,
  disabled,
  onChange,
}: {
  label: ReactNode;
  text?: ReactNode;
  checked: boolean;
  disabled?: boolean | undefined;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className={`ce-live st-switch ${checked ? "is-live" : ""}`}>
      <Checkbox label={label} checked={checked} disabled={disabled} onChange={onChange} />
      {text ? <p>{text}</p> : null}
    </div>
  );
}

/** Yalnız değişiklik varken görünen kaydet çubuğu. */
export function SaveBar({
  dirty,
  busy,
  onUndo,
}: {
  dirty: boolean;
  busy: boolean;
  onUndo: () => void;
}) {
  if (!dirty) return null;
  return (
    <div className="save-bar ce-bar">
      <p>Kaydedilmemiş değişiklikler var.</p>
      <div className="row">
        <Button onClick={onUndo} disabled={busy}>
          Geri al
        </Button>
        <Button type="submit" variant="primary" className="btn-cta" busy={busy}>
          Kaydet
        </Button>
      </div>
    </div>
  );
}

/** Kaydedilmeden çıkılırsa sorar. `stays`: aynı formun başka bölümüne geçiş, sorulmaz. */
export function LeaveGuard({
  dirty,
  stays,
}: {
  dirty: boolean;
  stays?: (tab: string | undefined) => boolean;
}) {
  const leave = useBlocker({
    shouldBlockFn: ({ next }) =>
      dirty &&
      !(next.pathname === "/ayarlar" && stays?.((next.search as { tab?: string }).tab) === true),
    enableBeforeUnload: () => dirty,
    withResolver: true,
  });
  if (leave.status !== "blocked") return null;
  return (
    <Modal
      open
      title="Kaydedilmemiş değişiklikler var"
      onClose={() => leave.reset()}
      footer={
        <>
          <Button onClick={() => leave.reset()}>Burada kal</Button>
          <Button variant="danger" onClick={() => leave.proceed()}>
            Kaydetmeden çık
          </Button>
        </>
      }
    >
      <p>Şimdi çıkarsanız yazdıklarınız kaybolur.</p>
    </Modal>
  );
}

export function Conflict({ message, onReload }: { message: string; onReload: () => void }) {
  return (
    <div className="alert alert-warning row" role="alert">
      {message}
      <Button size="sm" onClick={onReload}>
        Güncel ayarları yükle
      </Button>
    </div>
  );
}

export function DeleteDialog({
  title,
  children,
  confirm = "Sil",
  busy,
  onConfirm,
  onClose,
}: {
  title: string;
  children: ReactNode;
  confirm?: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      open
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="danger" busy={busy ?? false} onClick={onConfirm}>
            {confirm}
          </Button>
        </>
      }
    >
      <p>{children}</p>
    </Modal>
  );
}
