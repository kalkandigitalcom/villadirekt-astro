import { createFileRoute, Navigate, Outlet, useRouterState } from "@tanstack/react-router";
import { useRef } from "react";
import { AppShell } from "../components/layout.tsx";
import { ErrorState, LoadingState } from "../components/states.tsx";
import { useMe } from "../lib/auth.ts";

/** Oturum gerektiren tüm sayfaların düzeni. Oturum yoksa giriş sayfasına (dönüş adresiyle) yönlendirir. */
export const Route = createFileRoute("/_app")({ component: AppLayout });

function AppLayout() {
  const me = useMe();
  const href = useRouterState({ select: (s) => s.location.href });
  // Yönlendirme geçişi sırasında bu düzen yeni adresle (/giris) bir kez daha render edilir; dönüş adresi ilk
  // korumalı adreste dondurulur, aksi halde redirect=/giris?redirect=… sonsuz zinciri oluşur.
  const returnTo = useRef<string | null>(null);
  if (me.isPending)
    return (
      <div className="full-page">
        <LoadingState label="Oturum kontrol ediliyor…" />
      </div>
    );
  if (me.isError)
    return (
      <div className="full-page">
        <ErrorState error={me.error} onRetry={() => void me.refetch()} />
      </div>
    );
  if (!me.data) {
    returnTo.current ??= href.startsWith("/giris") ? "/" : href;
    return <Navigate to="/giris" search={{ redirect: returnTo.current }} replace />;
  }
  returnTo.current = null;
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}
