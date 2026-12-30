import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { waitingSince } from "../src/features/offers/offer-card.tsx";
import { replyLinks } from "../src/features/messages/message-view.tsx";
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
  it("bekleme süresinin eki doğru yazılır", () => {
    const t = Date.parse("2027-06-10T10:00:00Z");
    expect(waitingSince("2027-06-10T09:55:00Z", t)).toBe("5 dakikadır");
    expect(waitingSince("2027-06-10T07:00:00Z", t)).toBe("3 saattir");
    expect(waitingSince("2027-06-08T10:00:00Z", t)).toBe("2 gündür");
  });

  it("durum sekmeleri sayıları ister; kart isteği ve iletişimi gösterir; durum düğmesi aynı isteği gönderir", async () => {
    const calls = mockApi({
      "GET /me": { body: me(ALL) },
      "GET /inquiries/offers": { body: { items: [offer], total: 1 } },
      "PATCH /inquiries/offers/*": { body: { ...offer, status: "contacted" } },
      "DELETE /inquiries/offers/*": { body: { ok: true } },
    });
    renderAt("/teklif-talepleri");
    const tabs = await screen.findByRole("tablist", { name: "Durum" });
    for (const t of ["Tümü", "Bekliyor", "İletişime geçildi", "Kapandı"])
      expect(within(tabs).getByRole("tab", { name: new RegExp(`^${t}`) })).toBeTruthy();
    await waitFor(() =>
      expect(
        calls.filter((c) => c.path.startsWith("/inquiries/offers?") && c.path.endsWith("limit=1")),
      ).toHaveLength(4),
    );
    const card = within(await screen.findByRole("article"));
    expect(card.getByRole("link", { name: "Deniz Yıldız" }).getAttribute("href")).toBe(
      `/teklif-talepleri/${offer.id}`,
    );
    expect(card.getByText("7 gece")).toBeTruthy();
    expect(card.getByText("Kalkan")).toBeTruthy();
    expect(card.getByText(/2 yetişkin, 1 çocuk/)).toBeTruthy();
    expect(card.getByText("Deniz manzarası olsun")).toBeTruthy();
    expect(card.getByRole("link", { name: "Ara" }).getAttribute("href")).toBe("tel:+905321112233");
    expect(card.getByRole("link", { name: "WhatsApp" }).getAttribute("href")).toBe(
      "https://wa.me/905321112233",
    );
    expect(card.getByRole("button", { name: "Bekliyor" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    fireEvent.click(card.getByRole("button", { name: "İletişime geçildi" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PATCH")).toMatchObject({
        path: `/inquiries/offers/${offer.id}`,
        body: { status: "contacted" },
      }),
    );
    // Silme onay ister.
    fireEvent.click(card.getByRole("button", { name: "Deniz Yıldız: talebi sil" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(await screen.findByRole("button", { name: "Talebi sil" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
  });

  it("“Uygun villaları bul” talebin tarihi, kişisi ve bölgesiyle arar; istek basılınca süzer", async () => {
    const tr = (name: string) => [{ locale: "tr", name, slug: name }];
    const REGION = "66666666-6666-4666-8666-666666666661";
    const TYPE = "66666666-6666-4666-8666-666666666662";
    const calls = mockApi({
      "GET /me": { body: me(ALL) },
      "GET /inquiries/offers": { body: { items: [offer], total: 1 } },
      "GET /inquiries/offers/*": { body: offer },
      "GET /regions": {
        body: [{ id: REGION, parentId: null, translations: tr("Kalkan"), children: [] }],
      },
      "GET /villa-types": { body: [{ id: TYPE, translations: tr("Muhafazakâr") }] },
      "GET /features": { body: [] },
      "GET /shared-lists/search": {
        body: { items: [], ids: [], total: 0, page: 1, perPage: 24, flexible: [], dateError: null },
      },
      "GET /shared-lists": { body: { items: [] } },
    });
    renderAt("/teklif-talepleri");
    fireEvent.click(await screen.findByRole("link", { name: "Uygun villaları bul" }));
    expect(
      await screen.findByRole("heading", { name: "Deniz Yıldız için villa seçiyorsunuz" }),
    ).toBeTruthy();
    // Kaydı olmayan bölge sessizce düşmez, söylenir.
    expect(screen.getByText(/Süzgeçte bulunamayan bölge/).textContent).toContain("Kaş");
    const asked = () => calls.filter((c) => c.path.startsWith("/shared-lists/search")).at(-1)?.path;
    await waitFor(() => expect(asked()).toContain("checkIn=2027-07-01"));
    expect(asked()).toContain("checkOut=2027-07-08");
    expect(asked()).toContain("guests=3");
    expect(asked()).toContain(`regions=${REGION}`);
    expect(asked()).not.toContain("types=");
    fireEvent.click(screen.getByRole("button", { name: "Muhafazakâr" }));
    await waitFor(() => expect(asked()).toContain(`types=${TYPE}`));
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
      "DELETE /inquiries/messages/*": { body: { ok: true } },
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
    const link = await screen.findByRole("link", { name: /Ali Veli/ });
    expect(link.className).toContain("is-unread");
    fireEvent.click(link);
    const pane = within(screen.getByRole("region", { name: "Açık mesaj" }));
    expect(await pane.findByText("Merhaba, havuz ısıtma var mı?")).toBeTruthy();
    expect(pane.getByText("a***@example.com").tagName).toBe("DD");
    expect(pane.queryByRole("link")).toBeNull();
    // Açılan okunmamış mesaj (önceden olduğu gibi) bir kez okundu işaretlenir.
    await waitFor(() => expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(1));
    // Silme onay ister; silinince mesaj kapanır.
    fireEvent.click(pane.getByRole("button", { name: "Ali Veli: mesajı sil" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(await screen.findByRole("button", { name: "Mesajı sil" }));
    expect(await screen.findByText("Okumak için listeden bir mesaj seçin.")).toBeTruthy();
    expect(calls.some((c) => c.method === "DELETE")).toBe(true);
  });

  it("yanıt misafirin dilinde başlar; ülke kodsuz numaraya WhatsApp verilmez", () => {
    const to = replyLinks({
      fullName: "Deneme Kişi",
      phone: "+49 170 0000000",
      email: "d@example.com",
      locale: "de",
    });
    expect(to.whatsapp).toContain("https://wa.me/491700000000?text=Guten%20Tag%20Deneme");
    expect(to.mail).toContain("subject=Ihre%20Nachricht");
    expect(
      replyLinks({ fullName: "A", phone: "0170 000", email: null, locale: null }),
    ).toMatchObject({ whatsapp: null, mail: null, call: "tel:0170000" });
  });
});
