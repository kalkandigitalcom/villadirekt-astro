import { useQuery } from "@tanstack/react-query";
import { get } from "../../lib/api.ts";
import type { PaymentMethodOption, VillaOption } from "./types.ts";

export const useVillaOptions = (enabled = true) =>
  useQuery({
    queryKey: ["villas", "options"],
    // Tam liste (silinmemiş tüm villalar); eski "limit=100" seçenekleri sessizce eksik bırakıyordu.
    queryFn: async () => (await get<{ items: VillaOption[] }>("/villas/options")).items,
    enabled,
    staleTime: 60_000,
  });

export const usePaymentMethods = (enabled = true) =>
  useQuery({
    queryKey: ["payments", "methods"],
    queryFn: async () => (await get<{ items: PaymentMethodOption[] }>("/payments/methods")).items,
    enabled,
    staleTime: 60_000,
  });

export const villaLabel = (v: { realTitle: string | null; title?: string | null }) =>
  v.realTitle ?? v.title ?? "Adsız villa";
export const methodLabel = (m: PaymentMethodOption) =>
  m.translations.find((t) => t.locale === "tr")?.name ?? m.translations[0]?.name ?? m.type;
