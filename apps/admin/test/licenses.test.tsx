import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ALL, me, mockApi, renderAt } from "./harness.tsx";

const villa = (n: number, more: object) => ({
  villaId: `00000000-0000-4000-8000-00000000000${n}`,
  name: `Deneme Villa ${n}`,
  isActive: true,
  documentNumber: "07-1234",
  readable: true,
  lookupUrl: "https://www.ktb.gov.tr/x?belgeno=07-1234",
  coverUrl: null,
  status: "VALID",
  reviewReason: null,
  statusChangedAt: null,
  lastCheckedAt: "2026-12-20T10:00:00Z",
  lastFailed: false,
  ...more,
});
const body = {
  villas: [
    villa(1, {}),
    villa(2, { status: "NOT_FOUND", reviewReason: "not_found_after_valid" }),
    villa(3, { documentNumber: null, readable: false, lookupUrl: null, status: "UNCHECKED" }),
  ],
  runs: [],
};

describe("turizm belgeleri", () => {
  it("sorunlu olan üstte; süzgeç ve arama çalışır; tek villa kontrol edilir", async () => {
    const calls = mockApi({
      "GET /me": { body: me([...ALL, "integrations.update", "villas.view"]) },
      "GET /integrations/ktb": { body },
      [`POST /integrations/ktb/villas/${body.villas[1]?.villaId}/check`]: {
        body: { currentStatus: "VALID", lastResultStatus: "VALID" },
      },
    });
    renderAt("/entegrasyonlar");
    expect(await screen.findByText("1 villanın belgesine bakılmalı")).toBeTruthy();
    const names = () =>
      screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent?.slice(-1));
    expect(names()).toEqual(["2", "3", "1"]);
    expect(screen.getByText("Listeden çıkmış")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Deneme Villa 2: şimdi kontrol et" }));
    expect(await screen.findByText("Deneme Villa 2: belge geçerli.")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(true);
    // Numarası olmayanın kontrol düğmesi yok, numara yazma bağlantısı var.
    expect(screen.queryByRole("button", { name: "Deneme Villa 3: şimdi kontrol et" })).toBeNull();
    expect(
      screen
        .getByRole("link", { name: "Deneme Villa 3: belge numarasını yaz" })
        .getAttribute("href"),
    ).toContain("adim=rezervasyon");
    const tabs = screen.getByRole("tablist", { name: "Belge durumu" });
    fireEvent.click(within(tabs).getByRole("tab", { name: /Geçerli/ }));
    await waitFor(() => expect(names()).toEqual(["1"]));
  });

  it("yalnız görme izni olan kontrol başlatamaz", async () => {
    mockApi({
      "GET /me": { body: me(["integrations.view"]) },
      "GET /integrations/ktb": { body },
    });
    renderAt("/entegrasyonlar");
    await screen.findByText("Listeden çıkmış");
    expect(screen.queryByRole("button", { name: /kontrol et/ })).toBeNull();
  });
});
