import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ALL, me, mockApi, NO_NOTIFICATIONS, renderAt } from "./harness.tsx";

const item = (id: string, at: string, name = "Anna Schneider") => ({
  id: `reservation:${id}`,
  kind: "reservation",
  at,
  name,
  villa: "Villa In Love",
  checkIn: "2027-06-12",
  checkOut: "2027-06-19",
  refId: id,
});
const base = {
  ...NO_NOTIFICATIONS,
  seenAt: "2026-12-31T10:00:00.000Z",
  unseen: 1,
  counts: { reservations: 2, offers: 0, messages: 3, reviews: null, ical: 0, whatsapp: 0 },
  items: [
    item("r1", "2026-12-31T12:00:00.000Z"),
    item("r0", "2026-12-30T12:00:00.000Z", "Eski Kayıt"),
  ],
};
const lists = {
  "GET /me": { body: me(ALL) },
  "GET /reservations": { body: { items: [], total: 0 } },
  "GET /villas/options": { body: { items: [] } },
  "POST /notifications/seen": { status: 204 },
};
afterEach(() => vi.useRealTimers());

describe("bildirimler", () => {
  it("menüde bekleyen sayıları, zilde yeni sayısı; açılınca liste ve görüldü kaydı", async () => {
    const calls = mockApi({ ...lists, "GET /notifications": { body: base } });
    renderAt("/rezervasyonlar");
    const nav = await screen.findByRole("navigation", { name: "Ana menü" });
    expect(
      await within(nav).findByRole("link", { name: /Rezervasyonlar\s*2\s*bekleyen/ }),
    ).toBeTruthy();
    expect(within(nav).getByRole("link", { name: /Mesajlar\s*3\s*okunmamış/ })).toBeTruthy();
    expect(within(nav).getByRole("link", { name: "Teklif Talepleri" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Bildirimler, 1 yeni" }));
    const pop = screen.getByRole("region", { name: "Bildirimler" });
    const link = within(pop).getByRole("link", { name: /Anna Schneider rezervasyon talebi.*yeni/ });
    expect(link.getAttribute("href")).toBe("/rezervasyonlar/r1");
    expect(link.textContent).toContain("Villa In Love, 12 Haz – 19 Haz");
    expect(within(pop).getByRole("link", { name: /Eski Kayıt/ }).textContent).not.toContain(
      "yeni)",
    );
    expect(await screen.findByRole("button", { name: "Bildirimler" })).toBeTruthy();
    await waitFor(() =>
      expect(calls.find((c) => c.path === "/notifications/seen")?.body).toEqual({
        until: base.asOf,
      }),
    );
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Bildirimler" })).toBeNull();
  });

  it("yeni kayıt gelince tıklanabilir kutu çıkar; ilk yüklemede çıkmaz", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let body: unknown = base;
    mockApi({ ...lists, "GET /notifications": () => Promise.resolve({ body }) });
    renderAt("/rezervasyonlar");
    await screen.findByRole("button", { name: "Bildirimler, 1 yeni" });
    expect(document.querySelector(".nt-card")).toBeNull();
    body = {
      ...base,
      unseen: 2,
      items: [item("r2", "2026-12-31T13:00:00.000Z", "Max Weber"), ...base.items],
    };
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    const card = await waitFor(() => document.querySelector<HTMLElement>(".nt-card")!);
    expect(
      within(card)
        .getByRole("link", { name: /Max Weber/ })
        .getAttribute("href"),
    ).toBe("/rezervasyonlar/r2");
    expect(document.title).toMatch(/^\(2\) /);
    await act(() => vi.advanceTimersByTimeAsync(13_000));
    expect(document.querySelector(".nt-card")).toBeNull();
  });
});
