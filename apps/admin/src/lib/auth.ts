import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Me } from "@villa/contracts";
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

export function useLogout() {
  const qc = useQueryClient();
  return async () => {
    try {
      await post("/auth/logout");
    } finally {
      qc.clear();
      qc.setQueryData(ME_KEY, null);
    }
  };
}
