import { useQueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";
import { useEffect } from "react";
import { useAdminFavicon } from "../components/brand-mark.tsx";
import { ToastProvider } from "../components/toast.tsx";
import { onUnauthorized } from "../lib/api.ts";
import { ME_KEY } from "../lib/auth.ts";
import type { RouterContext } from "../router.tsx";

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
  notFoundComponent: () => (
    <div className="full-page">
      <div className="state">
        <p className="state-title">Sayfa bulunamadı</p>
        <a href="/">Panele dön</a>
      </div>
    </div>
  ),
});

function RootLayout() {
  const qc = useQueryClient();
  // Oturum düşerse (401) kullanıcı bilgisi temizlenir; korumalı düzen giriş sayfasına yönlendirir.
  useEffect(() => onUnauthorized(() => qc.setQueryData(ME_KEY, null)), [qc]);
  useAdminFavicon();
  return (
    <ToastProvider>
      <Outlet />
    </ToastProvider>
  );
}
