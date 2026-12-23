import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ALL, me, mockApi, renderAt } from "./harness.tsx";

/* T5.5 — Teklif talepleri ve mesajlar: sekme sayıları, sağ önizleme, korunan işlemler (taklit API). */

afterEach(() => cleanup());

const offer = {
  id: "33333333-3333-4333-8333-333333333333",
  fullName: "Deniz Yıldız",
  phone: "+905321112233",
  email: "deniz@example.com",
  startDate: "2027-07-01",
  endDate: "2027-07-08",
  adults: 2,
  children: 1,
  travelGroup: "Aile",
  budgetMin: 5000,
  budgetMax: 9000,
  budgetCurrency: "TRY",
  regionTokens: ["Kalkan", "Kaş"],
  villaTypeTokens: ["Muhafazakâr"],
  featureTokens: [],
  note: "Deniz manzarası olsun",
  locale: "tr",
  privacyAcknowledgedAt: "2027-06-01T10:00:00Z",
  status: "pending",
  createdAt: "2027-06-01T10:00:00Z",
};
const msg = {
  id: "55555555-5555-4555-8555-555555555551",
  fullName: "Ali Veli",
  email: "a***@example.com",
  phone: null,
  message: "Merhaba, havuz ısıtma var mı?",
  sourcePage: "/tr/iletisim",
  locale: "tr",
  privacyAcknowledgedAt: null,
  isRead: false,
  archivedAt: null,
  createdAt: "2027-06-01T10:00:00Z",
};

describe("teklif talepleri", () => {
  it("durum sekmeleri sayıları ister; satır sağ panelde talebi gösterir; işlem aynı isteği gönderir", async () => {
    const calls = mockApi({
      "GET /me": { body: me(ALL) },
      "GET /inquiries/offers": { body: { items: [offer], total: 1 } },
      "GET /inquiries/offers/*": { body: offer },
      "PATCH /inquiries/offers/*": { body: { ...offer, status: "contacted" } },
    });
    renderAt("/teklif-talepleri");
    const tabs = await screen.findByRole("tablist", { name: "Durum" });
    for (const t of ["Tümü", "Bekliyor", "İletişime geçildi", "Kapandı"])
      expect(within(tabs).getByRole("tab", { name: new RegExp(`^${t}`) })).toBeTruthy();
    await waitFor(() =>
      expect(
        calls.filter((c) => c.path.startsWith("/inquiries/offers?") && c.path.includes("limit=1")),
      ).toHaveLength(4),
    );
    fireEvent.click(await screen.findByRole("cell", { name: "+905321112233" }));
    const dlg = await screen.findByRole("dialog", { name: "Teklif talebi" });
    expect(await within(dlg).findByRole("heading", { name: "Deniz Yıldız" })).toBeTruthy();
    expect(within(dlg).getByRole("link", { name: "+905321112233" }).getAttribute("href")).toBe(
      "tel:+905321112233",
    );
    expect(within(dlg).getByText("Kalkan")).toBeTruthy();
    expect(within(dlg).getByText("2 yetişkin, 1 çocuk (Aile)")).toBeTruthy();
    expect(within(dlg).getByText("Deniz manzarası olsun")).toBeTruthy();
    fireEvent.click(within(dlg).getByRole("button", { name: "İletişime geçildi" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PATCH")).toMatchObject({
        path: `/inquiries/offers/${offer.id}`,
        body: { status: "contacted" },
      }),
    );
    expect(within(dlg).getByRole("link", { name: "Tam sayfada aç" }).getAttribute("href")).toBe(
      `/teklif-talepleri/${offer.id}`,
    );
  });

  it("izin yoksa işlem alanı görünmez", async () => {
    mockApi({
      "GET /me": { body: me(["inquiries.view"]) },
      "GET /inquiries/offers/*": { body: offer },
    });
    renderAt(`/teklif-talepleri/${offer.id}`);
    expect(await screen.findByRole("heading", { name: "Deniz Yıldız" })).toBeTruthy();
    expect(screen.queryByLabelText("Talep işlemleri")).toBeNull();
  });
});

describe("iletişim mesajları", () => {
  it("klasör sekmeleri sayılarla; okunmamış vurgulu; maskeli e-posta bağlantı olmaz", async () => {
    const calls = mockApi({
      "GET /me": { body: me(ALL) },
      "GET /inquiries/messages": { body: { items: [msg], total: 1 } },
      "GET /inquiries/messages/*": { body: msg },
      "PATCH /inquiries/messages/*": { body: { ...msg, isRead: true } },
    });
    renderAt("/mesajlar");
    const tabs = await screen.findByRole("tablist", { name: "Klasör" });
    for (const t of ["Gelen kutusu", "Okunmamış", "Arşiv"])
      expect(within(tabs).getByRole("tab", { name: new RegExp(`^${t}`) })).toBeTruthy();
    await waitFor(() =>
      expect(
        calls
          .filter((c) => c.path.startsWith("/inquiries/messages?") && c.path.includes("limit=1"))
          .map((c) => c.path)
          .sort(),
      ).toEqual(
        [
          "/inquiries/messages?archived=false&limit=1",
          "/inquiries/messages?archived=false&unread=true&limit=1",
          "/inquiries/messages?archived=true&limit=1",
        ].sort(),
      ),
    );
    const link = await screen.findByRole("link", { name: "Ali Veli" });
    expect(link.closest(".msg-from")?.className).toContain("is-unread");
    fireEvent.click(screen.getByRole("cell", { name: /havuz ısıtma/ }));
    const dlg = await screen.findByRole("dialog", { name: "Mesaj" });
    expect(await within(dlg).findByText("Merhaba, havuz ısıtma var mı?")).toBeTruthy();
    expect(within(dlg).getByText("a***@example.com").tagName).toBe("SPAN");
    // Açılan okunmamış mesaj (önceden olduğu gibi) bir kez okundu işaretlenir.
    await waitFor(() => expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(1));
    expect(within(dlg).getByRole("button", { name: "Arşivle" })).toBeTruthy();
  });
});
