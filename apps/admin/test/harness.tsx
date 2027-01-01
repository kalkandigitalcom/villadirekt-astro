import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import { createAppRouter, createQueryClient } from "../src/router.tsx";

/**
 * Bileşen testi düzeneği: gerçek router + gerçek sayfalar, `fetch` sahte yanıt tablosuyla.
 * Her istek kaydedilir; eşleşmeyen istek testi düşürür (sessiz başarı olmasın).
 */
window.scrollTo = () => {};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

export type Reply =
  { status?: number; body?: unknown } | (() => Promise<{ status?: number; body?: unknown }>);
export type Routes = Record<string, Reply>;

export const ALL = [
  "dashboard.view",
  "reservations.view",
  "reservations.create",
  "reservations.update",
  "availability.view",
  "inquiries.view",
  "inquiries.update",
  "inquiries.delete",
  "villas.view",
  "finance.view",
  "users.view",
  "roles.view",
  "audit.view",
  "settings.view",
  "settings.update",
  "payments.view",
  "payments.update",
  "payments.create",
  "payments.delete",
  "system.view",
  "integrations.view",
  "integrations.update",
  "guests.view_pii",
  "content.view",
  "content.create",
  "content.update",
  "content.publish",
  "content.delete",
  "villas.update",
  "media.create",
  "media.update",
];

export const me = (permissions: string[] = ALL) => ({
  user: {
    id: "00000000-0000-4000-8000-000000000001",
    email: "a@example.test",
    fullName: "Test Yönetici",
  },
  isSuperAdmin: false,
  permissions,
  authzVersion: 1,
  driveImport: { allowed: true, enabled: true, ready: true, whatsapp: null as string | null },
  priceImport: { allowed: true, enabled: true, whatsapp: null as string | null },
  whatsappCalendar: { allowed: true, enabled: true, whatsapp: null as string | null },
});

export const apiError = (
  status: number,
  message = "Hata",
  code = "ERR",
  issues: unknown[] = [],
) => ({ status, body: { error: { code, message, issues } } });

/** `"GET /reports/finance"` biçimli anahtarlar; sorgu dizesi yok sayılır. `*` tek yol parçası eşler. */
export const NO_NOTIFICATIONS = {
  asOf: "2027-01-01T00:00:00.000Z",
  seenAt: "2027-01-01T00:00:00.000Z",
  unseen: 0,
  counts: { reservations: 0, offers: 0, messages: 0, reviews: 0, ical: 0, whatsapp: 0 },
  items: [],
};

export function mockApi(routes: Routes) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const match = (key: string, method: string, path: string) => {
    const [m, p] = key.split(" ");
    if (m !== method) return false;
    const re = new RegExp(`^${p!.replace(/[.]/g, "\\.").replace(/\*/g, "[^/]+")}$`);
    return re.test(path);
  };
  const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const full = new URL(url, "http://localhost");
    const path = full.pathname.replace(/^\/api\/admin\/v1/, "");
    // Kabuktaki bildirim yoklaması her sayfada çalışır: testte tanımlı değilse boş yanıt (kayda girmez).
    if (path === "/notifications" && !routes["GET /notifications"])
      return new Response(JSON.stringify(NO_NOTIFICATIONS), {
        headers: { "content-type": "application/json" },
      });
    calls.push({
      method,
      path: path + full.search,
      body: typeof init.body === "string" ? JSON.parse(init.body) : init.body,
    });
    const key = Object.keys(routes).find((k) => match(k, method, path));
    if (!key) throw new Error(`Beklenmeyen istek: ${method} ${path}`);
    const spec = routes[key]!;
    const r = typeof spec === "function" ? await spec() : spec;
    const status = r.status ?? 200;
    return new Response(status === 204 ? null : JSON.stringify(r.body ?? {}), {
      status,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

export function renderAt(path: string) {
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({
    queries: { ...queryClient.getDefaultOptions().queries, retry: false },
  });
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [path] }));
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

/** Hiç dönmeyen istek (yüklenme durumu için). */
export const never = () => new Promise<never>(() => undefined);

/** Aramalı villa seçicide villa listesi yüklenene kadar bekler (liste açılır, sonra kapanır). */
export async function villasLoaded(name = "Villa Mavi") {
  const input = await screen.findByRole("combobox", { name: /^Villa/ });
  fireEvent.click(input);
  await screen.findByRole("option", { name: new RegExp(name) });
  fireEvent.keyDown(input, { key: "Escape" });
}

/** Aramalı villa seçiciden ada göre villa seçer. */
export async function pickVilla(name = "Villa Mavi") {
  const input = await screen.findByRole("combobox", { name: /^Villa/ });
  fireEvent.click(input);
  fireEvent.click(await screen.findByRole("option", { name: new RegExp(name) }));
}
