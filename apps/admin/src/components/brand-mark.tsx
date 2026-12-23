import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { get } from "../lib/api.ts";

export interface Branding {
  logo: { url: string; width: number; height: number } | null;
  icons: { size: number; url: string }[];
}
export const BRANDING_KEY = ["branding"] as const;

/** Panel markası (oturumsuz okunur): Ayarlar → Logo ve simgeler'den yüklenen panel logosu ve sekme simgesi. */
export function useBranding() {
  return useQuery({
    queryKey: BRANDING_KEY,
    queryFn: () => get<Branding>("/auth/branding"),
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** Sekme simgesini panel simgesiyle değiştirir; simge yoksa tarayıcının varsayılanı kalır. */
export function useAdminFavicon() {
  const { data } = useBranding();
  useEffect(() => {
    document.querySelectorAll("link[data-brand-icon]").forEach((el) => el.remove());
    for (const icon of (data?.icons ?? []).filter((i) => i.size <= 192)) {
      const link = document.createElement("link");
      link.rel = "icon";
      link.type = "image/webp";
      link.setAttribute("sizes", `${icon.size}x${icon.size}`);
      link.href = icon.url;
      link.dataset["brandIcon"] = "";
      document.head.append(link);
    }
  }, [data]);
}

/** Panel logosu yüklüyse görsel, değilse yazı marka. */
export function BrandMark({ fallback = "KALKAN DIGITAL" }: { fallback?: string }) {
  const { data } = useBranding();
  if (!data?.logo) return <>{fallback}</>;
  return (
    <img
      className="brand-logo"
      src={data.logo.url}
      width={data.logo.width}
      height={data.logo.height}
      alt={fallback}
    />
  );
}
