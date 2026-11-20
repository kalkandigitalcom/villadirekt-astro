import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ApiError } from "../lib/api.ts";
import { Button, Spinner } from "./ui.tsx";

/* Ekran durumları: yükleniyor, boş, hata, yetkisiz, bulunamadı. Her liste/detay ekranı bunları kullanır. */

export function LoadingState({ label = "Yükleniyor…" }: { label?: string }) {
  return (
    <div className="state state-loading" aria-busy="true">
      <Spinner label={label} />
      <p>{label}</p>
    </div>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="state state-empty">
      <p className="state-title">{title}</p>
      {children ? <p>{children}</p> : null}
      {action}
    </div>
  );
}

export function ForbiddenState() {
  return (
    <div className="state state-forbidden" role="alert">
      <p className="state-title">Bu bölüm için yetkiniz yok</p>
      <p>Erişim gerekiyorsa yöneticinizden ilgili izni isteyin.</p>
    </div>
  );
}

export function NotFoundState({ what = "Kayıt" }: { what?: string }) {
  return (
    <div className="state state-empty" role="alert">
      <p className="state-title">{what} bulunamadı</p>
      <p>Silinmiş veya bağlantı hatalı olabilir.</p>
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (error instanceof ApiError && error.isForbidden) return <ForbiddenState />;
  if (error instanceof ApiError && error.isNotFound) return <NotFoundState />;
  return (
    <div className="state state-error" role="alert">
      <p className="state-title">Veriler yüklenemedi</p>
      <p>{error instanceof Error ? error.message : "Beklenmeyen hata."}</p>
      {onRetry ? <Button onClick={onRetry}>Tekrar dene</Button> : null}
    </div>
  );
}

/** Sorgu sonucunu durumlarla birlikte gösterir. */
export function QueryView<T>({
  query,
  isEmpty,
  empty,
  children,
}: {
  query: UseQueryResult<T>;
  isEmpty?: (data: T) => boolean;
  empty?: ReactNode;
  children: (data: T) => ReactNode;
}) {
  if (query.isPending) return <LoadingState />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (isEmpty?.(query.data)) return <>{empty ?? <EmptyState title="Kayıt yok" />}</>;
  return <>{children(query.data)}</>;
}
