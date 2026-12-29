import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ALL, me, mockApi, renderAt } from "./harness.tsx";

const FULL = [...ALL, "reviews.view", "reviews.approve", "reviews.delete"];

/** Misafir yorumları ekranı: varsayılan onay bekleyenler, onay/öne çıkarma, yetkiye göre arayüz. */
const row = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  villaId: "11111111-1111-4111-8111-111111111111",
  villaTitle: "Villa Deniz",
  guestName: `Misafir ${n}`,
  rating: 4,
  comment: `Yorum metni ${n}, çok güzeldi.`,
  stayDate: null,
  isApproved: false,
  isFeatured: false,
  createdAt: "2026-12-01T10:00:00.000Z",
  ...extra,
});
const counts = { pending: 1, approved: 1, average: 4.5, stars: [0, 0, 0, 0, 1] };
const villas = { "GET /villas/options": { body: { items: [] } } };

describe("Misafir yorumları ekranı", () => {
  it("açılışta onay bekleyenler; Onayla isteği gönderir; sayılar görünür", async () => {
    const calls = mockApi({
      "GET /me": { body: me(FULL) },
      ...villas,
      "GET /reviews": { body: { items: [row(1)], total: 1, counts } },
      "POST /reviews/*/approve": { body: row(1, { isApproved: true }) },
      "POST /reviews/*/unapprove": { body: row(1) },
    });
    renderAt("/yorumlar");
    const card = (await screen.findByText("Misafir 1")).closest("li")!;
    expect(calls.find((c) => c.path.startsWith("/reviews?status=pending"))).toBeTruthy();
    expect(within(card).getByText("Onay bekliyor")).toBeTruthy();
    expect(within(card).getByRole("img", { name: "5 üzerinden 4 puan" })).toBeTruthy();
    expect(screen.getByText("4,5")).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: "Yayına al" }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === "POST" && c.path.endsWith("/approve"))).toBe(true),
    );
    // Yanlışlıkla yayına alınan yorum bildirimden geri alınır.
    fireEvent.click(await screen.findByRole("button", { name: "Geri al" }));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith("/unapprove"))).toBe(true));
    // Dağılımdaki satır o puandaki yorumları getirir.
    fireEvent.click(screen.getByRole("button", { name: "5 yıldız: 1 yorum" }));
    await waitFor(() =>
      expect(calls.some((c) => /status=approved.*rating=5/.test(c.path))).toBe(true),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Sil" }));
    expect(await screen.findByRole("dialog", { name: "Yorum silinsin mi?" })).toBeTruthy();
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  });

  it("yayındaki yorum: öne çıkar ve yayından kaldır; Görüntüleyici düğme görmez", async () => {
    const calls = mockApi({
      "GET /me": { body: me(FULL) },
      ...villas,
      "GET /reviews": {
        body: { items: [row(2, { isApproved: true })], total: 1, counts },
      },
      "POST /reviews/*/feature": { body: row(2, { isApproved: true, isFeatured: true }) },
    });
    renderAt("/yorumlar");
    const card = (await screen.findByText("Misafir 2")).closest("li")!;
    fireEvent.click(within(card).getByRole("button", { name: "Öne çıkar" }));
    await waitFor(() =>
      expect(calls.find((c) => c.path.endsWith("/feature"))?.body).toEqual({ featured: true }),
    );
    expect(within(card).getByRole("button", { name: "Yayından kaldır" })).toBeTruthy();

    cleanup();
    mockApi({
      "GET /me": { body: me(["reviews.view"]) },
      "GET /reviews": { body: { items: [row(3)], total: 1, counts } },
    });
    renderAt("/yorumlar");
    expect(await screen.findAllByText("Misafir 3")).toBeTruthy();
    for (const name of ["Yorum ekle", "Yayına al", "Düzenle", "Sil"])
      expect([name, screen.queryAllByRole("button", { name }).length]).toEqual([name, 0]);
  });
});
