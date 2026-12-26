import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openCardCalendar } from "../src/islands/CardCalendar.tsx";

/** Villa kartından açılan takvim: dolu gün seçilemez, seçilen tarihler villa sayfasına taşınır. */
const availability = {
  villaId: "v1",
  from: "2027-06-01",
  to: "2028-06-01",
  today: "2027-06-01",
  busy: [{ checkIn: "2027-06-10", checkOut: "2027-06-15" }],
  unpriced: [],
  rules: { minNights: 3, orphanRuleEnabled: false, maxNights: 30 },
};
let status = 200;
const calls: string[] = [];

beforeEach(() => {
  status = 200;
  calls.length = 0;
  document.documentElement.lang = "tr";
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
  vi.stubGlobal("fetch", async (url: string) => {
    calls.push(url);
    if (url.endsWith("/quote"))
      return Response.json({
        bookable: true,
        nights: 4,
        reasons: [],
        prepayment: { totalMinor: 1_950_000 },
      });
    return Response.json(availability, { status });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

async function open(query = "") {
  const a = document.createElement("a");
  a.href = `/tr/villa/defne${query}#rezervasyon`;
  a.dataset["cardCal"] = "v1";
  a.dataset["title"] = "Villa Defne";
  document.body.append(a);
  await act(async () => openCardCalendar(a));
  return a;
}
const day = async (d: string) =>
  waitFor(() => {
    const b = document.querySelector<HTMLButtonElement>(`[data-day="${d}"]`);
    if (!b) throw new Error("gün yok");
    return b;
  });

describe("karttan açılan takvim", () => {
  it("tarih seçilir, toplam sunucudan gelir, İleri seçimi villa sayfasına taşır", async () => {
    await open("?guests=3");
    const dialog = await screen.findByRole("dialog", { name: "Villa Defne" });
    expect((await day("2027-06-12")).getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(await day("2027-06-20"));
    expect(calls.some((c) => c.endsWith("/quote"))).toBe(false);
    fireEvent.click(await day("2027-06-24"));
    const next = await within(dialog).findByRole("link", { name: /İleri/ });
    const url = new URL((next as HTMLAnchorElement).href);
    expect(url.pathname).toBe("/tr/villa/defne");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      guests: "3",
      checkIn: "2027-06-20",
      checkOut: "2027-06-24",
    });
    expect(url.hash).toBe("#rezervasyon");
    expect(await within(dialog).findByText(/19\.500/)).toBeTruthy();
  });

  it("aramadaki tarihler seçili açılır; kapatınca pencere kalkar", async () => {
    await open("?checkIn=2027-07-05&checkOut=2027-07-09");
    expect((await day("2027-07-05")).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Kapat" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("takvim alınamazsa uyarı ve yeniden dene", async () => {
    status = 500;
    await open();
    expect(await screen.findByRole("alert")).toBeTruthy();
    status = 200;
    fireEvent.click(screen.getByRole("button", { name: "Tekrar dene" }));
    expect(await day("2027-06-20")).toBeTruthy();
  });
});
