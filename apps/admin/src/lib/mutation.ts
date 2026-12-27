import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useToast } from "../components/toast.tsx";
import { ApiError, errorMessage } from "./api.ts";

/** Form hatayı çizdikten sonra ilk işaretli alana kaydırır ve odaklar (uzun formda hata görünmez kalmasın). */
function showFirstInvalidField() {
  setTimeout(() => {
    const el = document.querySelector<HTMLElement>("[aria-invalid='true']");
    if (!el) return;
    el.scrollIntoView?.({ block: "center" });
    el.focus({ preventScroll: true });
  }, 150);
}

/**
 * Yazma işlemi: başarıda bildirim + ilgili sorguların yenilenmesi; hatada bildirim.
 * Alan hataları (400 + issues) forma `fieldErrors` ile verilir, bildirimde alan adıyla yazılır ve ilk hatalı
 * alana gidilir; 409 çakışmalarında kullanıcıya "yenileyin" mesajı gösterilir (iyimser eşzamanlılık).
 */
export function useAction<TVars, TRes>(
  fn: (vars: TVars) => Promise<TRes>,
  opts: {
    success?: string | ((res: TRes) => string);
    invalidate?: QueryKey[];
    onSuccess?: (res: TRes, vars: TVars) => void;
  } = {},
) {
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: fn,
    onSuccess: async (res, vars) => {
      for (const key of opts.invalidate ?? []) await qc.invalidateQueries({ queryKey: key });
      if (opts.success)
        toast("success", typeof opts.success === "function" ? opts.success(res) : opts.success);
      opts.onSuccess?.(res, vars);
      // Görülen iş menüdeki sayıdan hemen düşer.
      void qc.invalidateQueries({ queryKey: ["notifications"] });
    },
    onError: (err) => {
      toast("error", errorMessage(err));
      if (err instanceof ApiError && err.issues.length) showFirstInvalidField();
    },
  });
  const fieldErrors = m.error instanceof ApiError ? m.error.fieldErrors() : {};
  /** Alan adı (dil) + mesaj; formun kendi hata listesinde gösterilir. */
  const issues = m.error instanceof ApiError ? m.error.issues : [];
  return Object.assign(m, { fieldErrors, issues });
}
