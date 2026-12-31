import type { ReactNode } from "react";
import { Button, Modal } from "./ui.tsx";

/** Panelin kendi onay penceresi (tarayıcının sistem penceresi yerine). */
export function ConfirmDialog({
  title,
  action,
  danger,
  busy,
  children,
  onConfirm,
  onClose,
}: {
  title: string;
  /** Onay düğmesinin yazısı: ne olacağını söyler ("Bağlantıyı sil"). */
  action: string;
  danger?: boolean;
  busy: boolean;
  children: ReactNode;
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
          <Button variant={danger ? "danger" : "primary"} busy={busy} onClick={onConfirm}>
            {action}
          </Button>
        </>
      }
    >
      {children}
    </Modal>
  );
}
