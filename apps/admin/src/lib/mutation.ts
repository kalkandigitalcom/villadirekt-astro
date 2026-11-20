import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useToast } from "../components/toast.tsx";
import { ApiError, errorMessage } from "./api.ts";

/**
 * Yazma işlemi: başarıda bildirim + ilgili sorguların yenilenmesi; hatada bildirim.
 * Alan hataları (400 + issues) forma `fieldErrors` ile verilir; 409 çakışmalarında kullanıcıya
 * "yenileyin" mesajı gösterilir (iyimser eşzamanlılık).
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
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 400 && err.issues.length)
        toast("error", err.message);
      else toast("error", errorMessage(err));
    },
  });
  const fieldErrors = m.error instanceof ApiError ? m.error.fieldErrors() : {};
  return Object.assign(m, { fieldErrors });
}
