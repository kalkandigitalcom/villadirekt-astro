import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ALL, me, mockApi, renderAt } from "./harness.tsx";

/* Takvim Kapatma Listesi: elle kapatılan dönemler; dönem sekmeleri, villa adı, takvime geçiş, kaldırma onayı. */

const V = "11111111-1111-4111-8111-111111111111";
const block = {
  id: "b1",
  kind: "owner",
  externalEventId: null,
  sourceName: null,
  summary: null,
  villaId: V,
  firstNight: "2027-07-10",
  lastNight: "2027-07-12",
  checkIn: "2027-07-10",
  checkOut: "2027-07-13",
  nights: 3,
  note: "Sahip kullanımı",
  source: null,
  createdAt: "2026-11-20T10:00:00.000Z",
  createdByName: "Ali Veli",
  villaCoverUrl: null,
};

const ical = {
  ...block,
  id: "b2",
  kind: "external",
  externalEventId: "e2",
  sourceName: "Airbnb",
  summary: "Airbnb (Not available)",
  firstNight: "2027-08-01",
  lastNight: "2027-08-02",
  checkIn: "2027-08-01",
  checkOut: "2027-08-03",
  nights: 2,
  note: null,
  createdByName: null,
};

const routes = (extra = {}) => ({
  "GET /villas/options": {
    body: { items: [{ id: V, realTitle: "Villa Mavi", title: null }] },
  },
  "GET /calendar/blocks": { body: { items: [block, ical], total: 2 } },
  ...extra,
});

const PERMS = [...ALL, "availability.delete", "availability.update"];

afterEach(cleanup);

describe("takvim kapatma listesi", () => {
  it("listeler, yaklaşan varsayılan; Yeniden aç onayla gönderir", async () => {
    const calls = mockApi({
      "GET /me": { body: me(PERMS) },
      ...routes(),
      "DELETE /calendar/blocks/*": { status: 204 },
      "POST /calendar/events/*/deactivate": { body: {} },
    });
    renderAt("/takvim-kapatma");
    expect(await screen.findByRole("heading", { name: "Takvim Kapatma Listesi" })).toBeTruthy();
    const list = await screen.findByRole("list", { name: "Kapalı tarihler" });
    expect(within(list).getByText("Sahip kullanımı")).toBeTruthy();
    expect(within(list).getByText("Ali Veli, 20.11.2026")).toBeTruthy();
    await waitFor(() =>
      expect(within(list).getAllByRole("heading", { name: "Villa Mavi" })).toHaveLength(2),
    );
    expect(
      calls.some((c) => c.path.startsWith("/calendar/blocks?") && c.path.includes("when=upcoming")),
    ).toBe(true);
    const nav = screen.getByRole("navigation", { name: "Ana menü" });
    expect(
      within(nav)
        .getByRole("link", { name: "Takvim Kapatma Listesi" })
        .getAttribute("aria-current"),
    ).toBe("page");
    expect(
      within(list)
        .getAllByRole("link", { name: /^Takvim/ })[0]!
        .getAttribute("href"),
    ).toBe(`/takvim?villaId=${V}&month=2027-07`);
    // Kaynak ve kanalın İngilizce notu anlaşılır yazılır.
    const [ownerRow, icalRow] = within(list).getAllByRole("listitem");
    expect(within(ownerRow!).getByText("Elle kapatıldı")).toBeTruthy();
    expect(within(ownerRow!).getByText("10 – 13 Temmuz 2027")).toBeTruthy();
    expect(within(icalRow!).getByText("Airbnb takvimi")).toBeTruthy();
    expect(within(icalRow!).getByText("Kanalda kapatılmış")).toBeTruthy();
    // iCal: çift rezervasyon uyarısı; onaylanınca olayı pasifleştirir.
    const reopen = async (row: HTMLElement) => {
      fireEvent.click(within(row).getByRole("button", { name: /^Yeniden aç/ }));
      return screen.findByRole("dialog", { name: "Tarihler yeniden açılsın mı?" });
    };
    let dlg = await reopen(icalRow!);
    expect(within(dlg).getByText(/iki\s+misafir gelebilir/)).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    fireEvent.click(within(dlg).getByRole("button", { name: "Yeniden aç" }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.method === "POST" && c.path === "/calendar/events/e2/deactivate"),
      ).toBe(true),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    dlg = await reopen(ownerRow!);
    expect(within(dlg).queryByText(/iki\s+misafir gelebilir/)).toBeNull();
    fireEvent.click(within(dlg).getByRole("button", { name: "Yeniden aç" }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === "DELETE" && c.path === "/calendar/blocks/b1")).toBe(
        true,
      ),
    );
  });

  it("süzgeçler: dönem, kaynak, sıralama ve villa araması sorguya yansır", async () => {
    const calls = mockApi({ "GET /me": { body: me(PERMS) }, ...routes() });
    renderAt("/takvim-kapatma");
    await screen.findByRole("list", { name: "Kapalı tarihler" });
    const asked = (...parts: string[]) =>
      waitFor(() =>
        expect(
          calls.some(
            (c) =>
              c.path.startsWith("/calendar/blocks?") &&
              c.path.includes("limit=50") &&
              parts.every((x) => c.path.includes(x)),
          ),
        ).toBe(true),
      );
    // Varsayılan: yaklaşan ve süren, en son kapatılan üstte.
    await asked("when=upcoming", "sort=created");
    fireEvent.click(screen.getByRole("tab", { name: /^Geçmiş/ }));
    fireEvent.click(screen.getByRole("button", { name: "iCal ile gelen" }));
    fireEvent.click(screen.getByRole("button", { name: "En son kapatılan üstte" }));
    await asked("when=past", "kind=external", "sort=date");
    const villa = screen.getByRole("combobox", { name: "Villa" });
    fireEvent.change(villa, { target: { value: "mav" } });
    fireEvent.click(await screen.findByRole("option", { name: /Villa Mavi/ }));
    await asked(`villaId=${V}`);
  });

  it("silme/güncelleme izni yoksa Yeniden aç düğmesi görünmez", async () => {
    mockApi({
      "GET /me": {
        body: me(ALL.filter((p) => p !== "availability.delete" && p !== "availability.update")),
      },
      ...routes(),
    });
    renderAt("/takvim-kapatma");
    const list = await screen.findByRole("list", { name: "Kapalı tarihler" });
    expect(within(list).queryByRole("button", { name: /^Yeniden aç/ })).toBeNull();
  });
});
