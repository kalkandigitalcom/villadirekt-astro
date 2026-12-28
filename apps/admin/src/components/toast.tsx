import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

type ToastAction = { label: string; onClick: () => void };
type Toast = {
  id: number;
  tone: "success" | "error" | "info";
  text: string;
  action?: ToastAction | undefined;
};
const Ctx = createContext<(tone: Toast["tone"], text: string, action?: ToastAction) => void>(
  () => undefined,
);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((tone: Toast["tone"], text: string, action?: ToastAction) => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs, { id, tone, text, action }]);
    setTimeout(
      () => setItems((xs) => xs.filter((x) => x.id !== id)),
      // Çok satırlı hata (alan listesi) okunacak kadar kalır.
      tone === "error" ? (text.includes("\n") ? 20_000 : 8000) : action ? 12_000 : 4000,
    );
  }, []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => (
          <div
            key={t.id}
            className={`toast toast-${t.tone}`}
            role={t.tone === "error" ? "alert" : "status"}
          >
            {t.text}
            {t.action ? (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  setItems((xs) => xs.filter((x) => x.id !== t.id));
                  t.action?.onClick();
                }}
              >
                {t.action.label}
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);
