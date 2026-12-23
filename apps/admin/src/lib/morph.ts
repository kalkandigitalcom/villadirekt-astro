import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import { get } from "./api.ts";

/**
 * Listeden detaya görsel geçiş (View Transitions): tıklanan öğe `openingId` olur ve bileşen ona geçiş adını verir;
 * detay sayfasındaki eş öğeye dönüşür. Detay verisi kısa süre beklenir ki yeni sayfa dolu açılsın. Tarayıcı
 * desteklemiyorsa ya da yeni sekme isteniyorsa bağlantı normal çalışır.
 */
export function useMorphOpen(
  to: "/villalar/$id" | "/rezervasyonlar/$id",
  key: string,
  api: string,
) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [openingId, setOpening] = useState<string | null>(null);
  const open = (e: MouseEvent, id: string) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
      return;
    if (typeof document.startViewTransition !== "function") return;
    e.preventDefault();
    flushSync(() => setOpening(id));
    const queryKey: QueryKey = [key, id];
    const ready = qc
      .prefetchQuery({ queryKey, queryFn: () => get<unknown>(`${api}/${id}`) })
      .catch(() => undefined);
    void Promise.race([ready, new Promise((r) => setTimeout(r, 600))]).then(() =>
      navigate({ to, params: { id }, viewTransition: true }),
    );
  };
  return { openingId, open };
}
