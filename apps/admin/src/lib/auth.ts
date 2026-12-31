import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Me } from "@villa/contracts";
import { useToast } from "../components/toast.tsx";
import { ApiError, get, post } from "./api.ts";

export const ME_KEY = ["me"] as const;

/** Oturumdaki kullanıcı ve etkin izinleri. 401 → null (giriş gerekli). */
export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: async (): Promise<Me | null> => {
      try {
        return await get<Me>("/me");
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}

/** İzin kontrolü (yalnız arayüz kolaylığı; güvenlik API'de). */
export function useCan() {
  const { data } = useMe();
  const set = new Set(data?.permissions ?? []);
  return (...perms: string[]) => perms.some((p) => set.has(p));
}

/**
 * Çıkış: oturum kapanınca korumalı düzen giriş sayfasına yönlendirir. `qc.clear()` kullanılmaz: açık sayfanın
 * izlediği "me" kaydını koparır, ekran giriş sayfasına geçmez.
 */
export function useLogout() {
  const qc = useQueryClient();
  const toast = useToast();
  return async () => {
    try {
      await post("/auth/logout");
    } catch (err) {
      // 401: oturum zaten kapanmış. Diğer hatada oturum hâlâ açık, çıkılmış gibi gösterilmez.
      if (!(err instanceof ApiError && err.status === 401)) {
        toast("error", "Çıkış yapılamadı, tekrar deneyin.");
        return;
      }
    }
    await qc.cancelQueries();
    qc.setQueryData(ME_KEY, null);
    // Sonraki kullanıcı öncekinin verisini görmesin.
    qc.removeQueries({ predicate: (q) => !(q.queryKey.length === 1 && q.queryKey[0] === "me") });
  };
}
