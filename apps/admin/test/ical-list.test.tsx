import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ALL, me, mockApi, renderAt } from "./harness.tsx";

/** iCal kayıtları ekranı: kanal durumu, senkron, elle kapatma, süzgeç. */
const FULL = [...ALL, "availability.view", "availability.update"];
const src = {
  id: "11111111-1111-4111-8111-111111111111",
  villaId: "22222222-2222-4222-8222-222222222222",
  villaTitle: "Villa Alfa",
  name: "Airbnb",
  icalUrl: "https://www.airbnb.com/calendar/ical/1.ics?s=gizli",
  isActive: true,
  lastSyncedAt: "2026-12-23T10:00:00.000Z",
  lastSuccessAt: "2026-12-23T10:00:00.000Z",
  lastError: "http_404",
  lastEventCount: 2,
  upcomingCount: 2,
};
const ev = {
  id: "33333333-3333-4333-8333-333333333333",
  villaId: src.villaId,
  villaTitle: "Villa Alfa",
  sourceId: src.id,
  sourceName: "Airbnb",
  sourceActive: true,
  externalUid: "x",
  checkIn: "2027-01-10",
  checkOut: "2027-01-14",
  firstNight: "2027-01-10",
  nights: 4,
  summary: "Reserved",
  isActive: true,
  manuallyDeactivated: false,
  lastSeenAt: "2026-12-23T10:00:00.000Z",
};
const base = {
  "GET /villas/options": { body: { items: [] } },
  "GET /calendar/sources": { body: { items: [src] } },
  "GET /calendar/events": {
    body: { items: [ev], total: 1, counts: { active: 1, inactive: 0, manual: 0 } },
  },
};

describe("iCal kayıtları ekranı", () => {
  afterEach(() => vi.restoreAllMocks());

  it("kanal durumu (adres yalnız alan adı, hata kodu); senkron ve elle kapatma istek gönderir; kanal süzgeci", async () => {
    const calls = mockApi({
      "GET /me": { body: me(FULL) },
      ...base,
      "POST /calendar/sources/*/sync": { body: { ok: true } },
      "POST /calendar/events/*/deactivate": { body: {} },
    });
    renderAt("/ical-kayitlari");
    expect(await screen.findByText("airbnb.com")).toBeTruthy();
    expect(screen.queryByText(/gizli/)).toBeNull();
    expect(screen.getByText("http_404")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Şimdi senkronize et" }));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith("/sync"))).toBe(true));

    const row = (await screen.findByText("Reserved")).closest("tr")!;
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(within(row).getByRole("button", { name: "Elle kapat" }));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith("/deactivate"))).toBe(true));

    fireEvent.click(screen.getByRole("button", { name: "Kayıtlarını göster" }));
    await waitFor(() =>
      expect(
        calls.some(
          (c) => c.path.startsWith("/calendar/events") && c.path.includes(`sourceId=${src.id}`),
        ),
      ).toBe(true),
    );
  });

  it("yalnız görme izni: senkron ve elle kapatma düğmesi yok", async () => {
    mockApi({ "GET /me": { body: me(["availability.view"]) }, ...base });
    renderAt("/ical-kayitlari");
    expect(await screen.findByText("Reserved")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Şimdi senkronize et" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Elle kapat" })).toBeNull();
  });
});
