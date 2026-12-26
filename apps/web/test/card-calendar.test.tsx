import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openCardCalendar } from "../src/islands/CardCalendar.tsx";

/** Villa kartından açılan takvim: dolu gün seçilemez, fiyat sunucudan, oradan talep formuna. */
const availability = {
  villaId: "v1",
  from: "2027-06-01",
  to: "2028-06-01",
  today: "2027-06-01",
  busy: [{ checkIn: "2027-06-10", checkOut: "2027-06-15" }],
  unpriced: [],
  nightly: [
    { checkIn: "2027-06-01", checkOut: "2027-06-20", nightlyMinor: 500_000 },
    {
      checkIn: "2027-06-20",
      checkOut: "2027-06-22",
      nightlyMinor: 400_000,
      baseNightlyMinor: 500_000,
    },
  ],
  rules: { minNights: 3, orphanRuleEnabled: false, maxNights: 30 },
};
let status = 200;
const calls: string[] = [];
const bodies: object[] = [];
let full = false;

beforeEach(() => {
  status = 200;
  calls.length = 0;
  bodies.length = 0;
  full = false;
  document.documentElement.lang = "tr";
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push(url);
    if (url.endsWith("/quote")) bodies.push(JSON.parse(String(init?.body)) as object);
    if (url.endsWith("/quote") && full)
      return Response.json({
        bookable: false,
        nights: 4,
        reasons: [{ code: "UNAVAILABLE", message: "Villa müsait değil." }],
      });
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

async function open(query = "", startAt?: string) {
  const a = document.createElement("a");
  a.href = `/tr/villa/defne${query}#rezervasyon`;
  a.dataset["cardCal"] = "v1";
  a.dataset["title"] = "Villa Defne";
  a.dataset["slug"] = "defne";
  if (startAt) a.dataset["startAt"] = startAt;
  a.dataset["maxGuests"] = "4";
  a.dataset["booking"] = "/tr/rezervasyon-talebi";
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
  it("tarih seçilir, toplam sunucudan gelir, kişi değişince yenilenir, doğrudan talep formuna gider", async () => {
    await open("?guests=3");
    const dialog = await screen.findByRole("dialog", { name: "Villa Defne" });
    expect((await day("2027-06-12")).getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(await day("2027-06-20"));
    expect(calls.some((c) => c.endsWith("/quote"))).toBe(false);
    fireEvent.click(await day("2027-06-24"));
    expect(await within(dialog).findByText(/19\.500/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: /İleri/ }));
    expect(bodies.at(-1)).toMatchObject({ villaId: "v1", guests: 3, poolHeating: false });
    const more = within(dialog).getByRole("button", { name: "Kişi sayısını artır" });
    fireEvent.click(more);
    expect((more as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect(bodies.at(-1)).toMatchObject({ guests: 4 }));
    const send = await within(dialog).findByRole("link", { name: /talebi gönder/ });
    const url = new URL((send as HTMLAnchorElement).href);
    expect(url.pathname).toBe("/tr/rezervasyon-talebi");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      villa: "defne",
      checkIn: "2027-06-20",
      checkOut: "2027-06-24",
      guests: "4",
    });
  });

  it("sunucu uygun değil derse neden gösterilir, ilerlenmez", async () => {
    full = true;
    await open("?checkIn=2027-07-05&checkOut=2027-07-09");
    expect(await screen.findByText("Villa müsait değil.")).toBeTruthy();
    const next = screen.getByRole("button", { name: /İleri/ });
    expect((next as HTMLButtonElement).disabled).toBe(true);
  });

  it("aramadaki tarihler seçili açılır; kapatınca pencere kalkar", async () => {
    await open("?checkIn=2027-07-05&checkOut=2027-07-09");
    expect((await day("2027-07-05")).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Kapat" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("indirimli geceler işaretli ve adında okunur", async () => {
    await open();
    const deal = await day("2027-06-21");
    expect(deal.className).toContain("is-deal");
    expect(deal.getAttribute("aria-label")).toContain("indirimli");
    expect(deal.querySelector("s")?.textContent).toMatch(/5\.000/);
    expect((await day("2027-06-18")).className).not.toContain("is-deal");
    expect(screen.getByText("İndirimli")).toBeTruthy();
  });

  it("indirim kartından: takvim indirimin başladığı ayda açılır", async () => {
    await open("", "2027-09-10");
    expect(await day("2027-09-10")).toBeTruthy();
    expect(document.querySelector('[data-day="2027-06-20"]')).toBeNull();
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
