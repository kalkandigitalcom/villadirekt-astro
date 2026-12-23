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
  it("listeler, yaklaşan varsayılan; Yeniden aç doğrudan DELETE gönderir", async () => {
    const calls = mockApi({
      "GET /me": { body: me(PERMS) },
      ...routes(),
      "DELETE /calendar/blocks/*": { status: 204 },
      "POST /calendar/events/*/deactivate": { body: {} },
    });
    renderAt("/takvim-kapatma");
    expect(await screen.findByRole("heading", { name: "Takvim Kapatma Listesi" })).toBeTruthy();
    const table = await screen.findByRole("table");
    expect(within(table).getByText("Sahip kullanımı")).toBeTruthy();
    expect(within(table).getByText("Ali Veli")).toBeTruthy();
    await waitFor(() =>
      expect(within(table).getAllByText("Villa Mavi", { selector: ".cell-villa" })).toHaveLength(2),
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
      within(table)
        .getAllByRole("link", { name: /^Takvimde gör/ })[0]!
        .getAttribute("href"),
    ).toBe(`/takvim?villaId=${V}&month=2027-07`);
    // Yeniden aç: onay penceresi yok, doğrudan DELETE gönderir.
    // Renkli kaynak etiketleri: elle / iCal.
    const [ownerRow, icalRow] = within(table).getAllByRole("row").slice(1);
    expect(within(ownerRow!).getByText("Elle kapatıldı").className).toContain("sw-owner");
    expect(within(icalRow!).getByText("iCal ile kapatıldı").className).toContain("sw-external");
    expect(within(icalRow!).getByText("Airbnb")).toBeTruthy();
    expect(within(icalRow!).getByText("Airbnb (Not available)")).toBeTruthy();
    // iCal satırında Yeniden aç olayı pasifleştirir.
    fireEvent.click(within(icalRow!).getByRole("button", { name: /^Yeniden aç/ }));
    await waitFor(() =>
      expect(
        calls.some((c) => c.method === "POST" && c.path === "/calendar/events/e2/deactivate"),
      ).toBe(true),
    );
    fireEvent.click(within(ownerRow!).getByRole("button", { name: /^Yeniden aç/ }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() =>
      expect(calls.some((c) => c.method === "DELETE" && c.path === "/calendar/blocks/b1")).toBe(
        true,
      ),
    );
  });

  it("Kaynak filtresi kind parametresini gönderir", async () => {
    const calls = mockApi({ "GET /me": { body: me(PERMS) }, ...routes() });
    renderAt("/takvim-kapatma");
    await screen.findByRole("table");
    fireEvent.change(screen.getByLabelText("Kaynak"), { target: { value: "external" } });
    await waitFor(() =>
      expect(
        calls.some(
          (c) => c.path.startsWith("/calendar/blocks?") && c.path.includes("kind=external"),
        ),
      ).toBe(true),
    );
  });

  it("filtreler: dönem, sıralama, sayfa boyutu ve villa araması sorguya yansır", async () => {
    const calls = mockApi({ "GET /me": { body: me(PERMS) }, ...routes() });
    renderAt("/takvim-kapatma");
    await screen.findByRole("table");
    const list = () =>
      calls.filter((c) => c.path.startsWith("/calendar/blocks?") && !c.path.includes("limit=1&"));
    // Varsayılan: yaklaşan ve süren, en son kapatılan üstte, 50 / sayfa.
    await waitFor(() =>
      expect(
        list().some(
          (c) =>
            c.path.includes("when=upcoming") &&
            c.path.includes("sort=created") &&
            c.path.includes("limit=50"),
        ),
      ).toBe(true),
    );
    fireEvent.change(screen.getByLabelText("Dönem"), { target: { value: "past" } });
    fireEvent.change(screen.getByLabelText("Sıralama"), { target: { value: "date" } });
    fireEvent.change(screen.getByLabelText("Sayfa başına"), { target: { value: "100" } });
    await waitFor(() =>
      expect(
        list().some(
          (c) =>
            c.path.includes("when=past") &&
            c.path.includes("sort=date") &&
            c.path.includes("limit=100"),
        ),
      ).toBe(true),
    );
    // Villa adıyla arama.
    const villa = screen.getByRole("combobox", { name: "Villa" });
    fireEvent.change(villa, { target: { value: "mav" } });
    fireEvent.click(await screen.findByRole("option", { name: /Villa Mavi/ }));
    await waitFor(() => expect(list().some((c) => c.path.includes(`villaId=${V}`))).toBe(true));
    // Temizle: tüm filtreler varsayılana döner.
    fireEvent.click(screen.getByRole("button", { name: "Filtreleri temizle" }));
    await waitFor(() =>
      expect((screen.getByLabelText("Dönem") as HTMLSelectElement).value).toBe("upcoming"),
    );
    expect(screen.queryByRole("button", { name: "Filtreleri temizle" })).toBeNull();
  });

  it("silme/güncelleme izni yoksa Yeniden aç düğmesi görünmez", async () => {
    mockApi({
      "GET /me": {
        body: me(ALL.filter((p) => p !== "availability.delete" && p !== "availability.update")),
      },
      ...routes(),
    });
    renderAt("/takvim-kapatma");
    const table = await screen.findByRole("table");
    expect(within(table).queryByRole("button", { name: /^Yeniden aç/ })).toBeNull();
  });
});
