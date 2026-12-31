import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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
const ok = {
  ...src,
  id: "44444444-4444-4444-8444-444444444444",
  name: "Booking.com",
  lastError: null,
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
  "GET /calendar/sources": { body: { items: [ok, src] } },
  "GET /calendar/events": {
    body: { items: [ev], total: 1, counts: { active: 1, inactive: 0, manual: 0 } },
  },
};

describe("iCal kayıtları ekranı", () => {
  it("takvim durumu (adres görünmez, hata anlaşılır); alma ve yeniden açma istek gönderir; kanal süzgeci", async () => {
    const calls = mockApi({
      "GET /me": { body: me(FULL) },
      ...base,
      "POST /calendar/sources/*/sync": { body: { ok: true } },
      "POST /calendar/events/*/deactivate": { body: {} },
    });
    renderAt("/ical-kayitlari");
    // Hata kodu değil, ne yapılacağı yazar; adres hiçbir yerde görünmez.
    expect(await screen.findByText(/Takvim adresi artık çalışmıyor/)).toBeTruthy();
    expect(screen.getByText("2 takvimin 1 tanesi alınamıyor")).toBeTruthy();
    expect(screen.queryByText(/gizli|http_404/)).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Şimdi al" })[0]!);
    await waitFor(() =>
      expect(calls.some((c) => c.path === `/calendar/sources/${src.id}/sync`)).toBe(true),
    );

    const row = (await screen.findByText("Orada rezervasyon var")).closest("li")!;
    fireEvent.click(within(row).getByRole("button", { name: "Yeniden aç" }));
    const dlg = await screen.findByRole("dialog", { name: "Tarihler yeniden açılsın mı?" });
    expect(calls.some((c) => c.path.endsWith("/deactivate"))).toBe(false);
    fireEvent.click(within(dlg).getByRole("button", { name: "Yeniden aç" }));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith("/deactivate"))).toBe(true));

    fireEvent.click(screen.getByRole("button", { name: "Kayıtları göster" }));
    await waitFor(() =>
      expect(
        calls.some(
          (c) => c.path.startsWith("/calendar/events") && c.path.includes(`sourceId=${ok.id}`),
        ),
      ).toBe(true),
    );
  });

  it("yalnız görme izni: senkron ve elle kapatma düğmesi yok", async () => {
    mockApi({ "GET /me": { body: me(["availability.view"]) }, ...base });
    renderAt("/ical-kayitlari");
    expect(await screen.findByText("Orada rezervasyon var")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Şimdi al" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Yeniden aç" })).toBeNull();
  });
});
