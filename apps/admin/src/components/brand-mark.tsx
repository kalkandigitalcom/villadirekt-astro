import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { get } from "../lib/api.ts";

interface Logo {
  url: string;
  width: number;
  height: number;
}
export interface Branding {
  /** Koyu temada gösterilen (beyaz) logo. */
  logo: Logo | null;
  /** Açık temada gösterilen (siyah) logo. */
  logoLight?: Logo | null;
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

/**
 * Panel logosu: koyu temada beyaz, açık temada siyah logo (tema CSS ile seçilir). O temanın logosu yüklenmemişse
 * yazı marka gösterilir; diğer temanın logosu kullanılmaz çünkü zeminde kaybolur.
 */
export function BrandMark({ fallback = "KALKAN DIGITAL" }: { fallback?: string }) {
  const { data } = useBranding();
  if (!data?.logo && !data?.logoLight) return <>{fallback}</>;
  const mark = (logo: Logo | null | undefined) =>
    logo ? (
      <img
        className="brand-logo"
        src={logo.url}
        width={logo.width}
        height={logo.height}
        alt={fallback}
      />
    ) : (
      fallback
    );
  return (
    <>
      <span className="brand-on-dark">{mark(data.logo)}</span>
      <span className="brand-on-light">{mark(data.logoLight)}</span>
    </>
  );
}
