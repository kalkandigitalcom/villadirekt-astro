import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { stayMoment } from "../src/features/reservations/reservation-list.tsx";
import { reservation, VILLA } from "./fixtures.ts";
import { ALL, me, mockApi, renderAt } from "./harness.tsx";

/* T5.1 — Rezervasyon listesi: durum sekmeleri, arama/filtre çipleri, satırdan doğrudan detaya geçiş. */

afterEach(() => cleanup());

const routes = () => ({
  "GET /me": { body: me(ALL) },
  "GET /reservations": { body: { items: [reservation()], total: 1 } },
  "GET /villas/options": {
    body: { items: [{ id: VILLA, realTitle: "Villa Mavi", title: "Mavi" }] },
  },
});

describe("rezervasyon listesi", () => {
  it("durum sekmeleri sayılarla gelir; diğer filtreler korunarak yalnız toplam istenir", async () => {
    const calls = mockApi(routes());
    renderAt("/rezervasyonlar?villaId=" + VILLA);
    const status = await screen.findByRole("tablist", { name: "Durum" });
    expect(
      within(status)
        .getAllByRole("tab")
        .map((t) => t.textContent?.replace(/\d+$/, "")),
    ).toEqual(["Tümü", "Bekliyor", "Onaylı", "İptal", "Reddedildi"]);
    await waitFor(() =>
      expect(
        calls
          .filter((c) => c.path.includes("limit=1"))
          .map((c) => c.path)
          .sort(),
      ).toEqual(
        [
          `/reservations?villaId=${VILLA}&limit=1`,
          ...["pending", "confirmed", "cancelled", "rejected"].map(
            (s) => `/reservations?villaId=${VILLA}&status=${s}&limit=1`,
          ),
        ].sort(),
      ),
    );
    const pending = within(status).getByRole("tab", { name: /^Bekliyor/ });
    await waitFor(() => expect(pending.textContent).toMatch(/^Bekliyor\d+$/));
    fireEvent.click(pending);
    // Varsayılan sayfa boyutu 50.
    await waitFor(() =>
      expect(
        calls.some(
          (c) => c.path === `/reservations?villaId=${VILLA}&status=pending&offset=0&limit=50`,
        ),
      ).toBe(true),
    );
    fireEvent.change(screen.getByLabelText("Sayfa başına"), { target: { value: "100" } });
    await waitFor(() =>
      expect(
        calls.some((c) => c.path.includes("status=pending") && c.path.includes("limit=100")),
      ).toBe(true),
    );
  });

  it("sütun sırası: Kod, Görsel, Villa, Misafir, Tarih, Ödenen, Toplam (durum sütunu yok, satır rengi); ödenen tutar ve villa görseli", async () => {
    mockApi({
      ...routes(),
      "GET /reservations": {
        body: {
          items: [
            {
              ...reservation({ paidTryMinor: 1_200_000 }),
              villaCoverUrl: "https://media.test/kapak-320.webp",
            },
            { ...reservation({ id: "r2", code: "REZ-2", paidTryMinor: 0 }), villaCoverUrl: null },
          ],
          total: 2,
        },
      },
    });
    renderAt("/rezervasyonlar");
    fireEvent.click(await screen.findByRole("button", { name: "Tablo" }));
    const table = await screen.findByRole("table");
    await within(table).findByText("REZ-2");
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["Kod", "Görsel", "Villa", "Misafir", "Tarih", "Ödenen", "Toplam"]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows[0]!.querySelector(".cell-thumb img")?.getAttribute("src")).toBe(
      "https://media.test/kapak-320.webp",
    );
    expect(within(rows[0]!).getByText("₺12.000,00")).toBeTruthy();
    // Kapak yoksa villanın baş harfi; ödenen 0 soluk
    expect(rows[1]!.querySelector(".cell-thumb")?.textContent).toBe("V");
    expect(rows[1]!.querySelector(".cell-money.is-zero")?.textContent).toBe("₺0,00");
    // Durum satır renginde; ekran okuyucu için kod hücresinde ayrıca yazılı
    expect(rows[0]!.className).toContain("row-st-pending");
    expect(within(rows[0]!).getByText(/durum: Bekliyor/)).toBeTruthy();
  });

  it("villa adı, konaklama, durum ve tutar satırda (kalan süre yok); kod bağlantısı detaya gider", async () => {
    mockApi(routes());
    renderAt("/rezervasyonlar");
    fireEvent.click(await screen.findByRole("button", { name: "Tablo" }));
    const cell = await screen.findByRole("cell", { name: "Ayşe Yılmaz" });
    const row = cell.closest("tr")!;
    expect(within(row).getByText("Villa Mavi")).toBeTruthy();
    expect(within(row).getByText("5 gece")).toBeTruthy();
    expect(within(row).getByText(/durum: Bekliyor/)).toBeTruthy();
    expect(within(row).queryByText(/kaldı/)).toBeNull(); // 48 saat kuralı kaldırıldı
    expect(within(row).getByText("₺50.000,00")).toBeTruthy();
    expect(within(row).getByRole("link", { name: "REZ-1001" }).getAttribute("href")).toBe(
      "/rezervasyonlar/11111111-1111-4111-8111-111111111111",
    );
  });

  it("satıra tıklayınca önizleme paneli açılmadan doğrudan detay sayfasına gidilir", async () => {
    mockApi(routes());
    const router = renderAt("/rezervasyonlar");
    fireEvent.click(await screen.findByRole("button", { name: "Tablo" }));
    fireEvent.click(await screen.findByRole("cell", { name: "Ayşe Yılmaz" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(
        "/rezervasyonlar/11111111-1111-4111-8111-111111111111",
      ),
    );
    expect(screen.queryByRole("link", { name: "Detayı aç" })).toBeNull();
  });

  it("tüm filtreler tek satırda; arama Enter ile uygulanır, villa adıyla aranır, tümü temizlenir", async () => {
    const calls = mockApi(routes());
    const router = renderAt("/rezervasyonlar?status=confirmed&source=public");
    const box = await screen.findByRole("searchbox", { name: "Ara" });
    fireEvent.change(box, { target: { value: "REZ-1" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(router.state.location.search).toMatchObject({ search: "REZ-1" }));
    expect((screen.getByLabelText("Kaynak") as HTMLSelectElement).value).toBe("public");
    expect(screen.getByRole("tab", { name: /^Onaylı/ }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByLabelText("Başlangıç")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Filtreleri temizle" }));
    await waitFor(() => expect(router.state.location.search).toEqual({}));
    expect(calls.some((c) => c.path.includes("search=REZ-1"))).toBe(true);
    expect(screen.queryByRole("button", { name: "Filtreleri temizle" })).toBeNull();
    // Villa adıyla arama.
    const villa = screen.getByRole("combobox", { name: "Villa" });
    fireEvent.change(villa, { target: { value: "ma" } });
    const opt = (await screen.findAllByRole("option"))[0]!;
    fireEvent.click(opt);
    await waitFor(() => expect(router.state.location.search).toMatchObject({ villaId: VILLA }));
  });

  it("kart görünümü: onaylı kaydın geceleri ışıklı, bekleyen sönük; ödeme durumu ve kısayollar", async () => {
    mockApi({
      ...routes(),
      "GET /reservations": {
        body: {
          items: [
            reservation({
              status: "confirmed",
              paidTryMinor: 2_000_000,
              phone: "+90 555 111 22 33",
              villaBedrooms: 3,
            }),
            reservation({
              id: "22222222-2222-4222-8222-222222222222",
              code: "REZ-2",
              guestName: "Mehmet Kaya",
              paidTryMinor: 0,
              phone: "0555 111 22 33",
            }),
          ],
          total: 2,
        },
      },
    });
    renderAt("/rezervasyonlar");
    const first = (await screen.findByRole("link", { name: /Ayşe Yılmaz/ })).closest("article")!;
    expect(first.className).toContain("rl-confirmed");
    expect(await within(first).findByText("Villa Mavi")).toBeTruthy();
    expect(within(first).getByText("Onaylı")).toBeTruthy();
    expect(within(first).getByText("₺50.000")).toBeTruthy();
    expect(within(first).getByText("₺20.000 ödendi, ₺30.000 bakiye")).toBeTruthy();
    expect(first.querySelector(".villa-scene.is-dark")).toBeNull();
    expect(within(first).getByRole("link", { name: "WhatsApp" }).getAttribute("href")).toBe(
      "https://wa.me/905551112233",
    );
    const second = screen.getByRole("link", { name: /Mehmet Kaya/ }).closest("article")!;
    expect(second.className).toContain("rl-pending");
    expect(second.querySelector(".villa-scene.is-dark")).toBeTruthy();
    expect(within(second).getByText("Ödeme alınmadı")).toBeTruthy();
    // Ülke kodu yok: WhatsApp bağlantısı verilmez, arama verilir.
    expect(within(second).queryByRole("link", { name: "WhatsApp" })).toBeNull();
    expect(within(second).getByRole("link", { name: "Ara" }).getAttribute("href")).toBe(
      "tel:05551112233",
    );
  });

  it("konaklamanın bugüne göre yeri; onaysız kayıtta konaklıyor denmez", () => {
    const stay = (status: "confirmed" | "pending", today: string) =>
      stayMoment({ status, checkIn: "2027-06-04", checkOut: "2027-06-09" }, today);
    expect(stay("confirmed", "2027-06-01")).toBe("Girişe 3 gün");
    expect(stay("confirmed", "2027-06-03")).toBe("Giriş yarın");
    expect(stay("confirmed", "2027-06-04")).toBe("Bugün giriş");
    expect(stay("confirmed", "2027-06-06")).toBe("Şu an konaklıyor");
    expect(stay("confirmed", "2027-06-09")).toBe("Bugün çıkış");
    expect(stay("confirmed", "2027-06-10")).toBe("Tarihi geçti");
    expect(stay("pending", "2027-06-06")).toBe("Giriş tarihi geçti");
  });
});
