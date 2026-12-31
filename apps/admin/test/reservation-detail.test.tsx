import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ReservationDetail } from "../src/features/reservations/types.ts";
import { ALL, me, mockApi, renderAt } from "./harness.tsx";
import { reservation } from "./fixtures.ts";

/* T5.2 — Rezervasyon detayı: yeni düzen, korunan işlemler ve izinler (yalnız taklit API). */

afterEach(() => cleanup());

const ID = "11111111-1111-4111-8111-111111111111";
const detail = (o: Partial<ReservationDetail> = {}): ReservationDetail => ({
  ...reservation(),
  villa: { id: "v", realTitle: "Villa Mavi" },
  statusHistory: [
    {
      id: "h1",
      fromStatus: null,
      toStatus: "pending",
      reason: null,
      changedAt: "2026-11-20T10:00:00Z",
      changedByUserId: null,
    },
  ],
  ...o,
});

const FULL = [...ALL, "reservations.confirm_payment", "reservations.cancel"];

describe("rezervasyon detayı", () => {
  it("başlık, konaklama özeti, tutarlar, ödeme durumu, misafir ve geçmiş görünür", async () => {
    mockApi({ "GET /me": { body: me(FULL) }, [`GET /reservations/${ID}`]: { body: detail() } });
    renderAt(`/rezervasyonlar/${ID}`);
    expect(await screen.findByRole("heading", { level: 1, name: "REZ-1001" })).toBeTruthy();
    expect(screen.getAllByText("Bekliyor").length).toBeGreaterThan(0);
    expect(screen.queryByText("Kısmi ödendi")).toBeNull(); // ödeme etiketi başlıkta yok
    expect(screen.queryByRole("heading", { name: "Durum geçmişi" })).toBeNull();
    expect(screen.getByText("10")).toBeTruthy(); // giriş günü
    expect(screen.getByText("15")).toBeTruthy(); // çıkış günü
    expect(screen.getAllByText("Villa Mavi").length).toBeGreaterThan(0);
    // Ödeme: toplam / alınan / kalan + yapılacak–yapılmış tablosu (yalnız bilgi)
    const odeme = screen.getByRole("heading", { name: "Ödeme" }).closest("section")!;
    expect(within(odeme).getByText("Kalan")).toBeTruthy();
    expect(
      within(odeme)
        .getByRole("progressbar", { name: "Tahsil edilen oran" })
        .getAttribute("aria-valuenow"),
    ).toBe("20");
    const table = within(odeme).getByRole("table");
    expect(within(table).getByRole("columnheader", { name: "Yapılacak" })).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: "Yapılmış" })).toBeTruthy();
    const onRow = within(table).getByRole("row", { name: /^Ön ödeme/ });
    expect(
      within(onRow)
        .getAllByRole("cell")
        .map((c) => c.textContent),
    ).toEqual(["₺15.000,00", "₺10.000,00"]);
    expect(within(table).getByRole("row", { name: /^Kapıda ödeme/ })).toBeTruthy();
    // Fiyat: yalnız dolu kalemler
    const fiyat = screen.getByRole("heading", { name: "Fiyat" }).closest("section")!;
    expect(within(fiyat).getByText("Konaklama Ücreti (5 gece)")).toBeTruthy();
    expect(within(fiyat).queryByText("Uygulanan indirim")).toBeNull();
    expect(within(fiyat).getByText("Toplam")).toBeTruthy();
    // Misafir: ad, iletişim bağlantıları, oluşturma bilgisi
    expect(screen.getByText("Ayşe Yılmaz")).toBeTruthy();
    expect(screen.getByText(/^Misafir siteden gönderdi/)).toBeTruthy();
    // Bilgi sayfası: tahsilat kartı ve giriş alanı yok
    expect(screen.queryByRole("heading", { name: "Tahsilat" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: /^Yapılmış/ })).toBeNull();
    expect(screen.queryByText("Ödeme defteri")).toBeNull();
    expect(screen.queryByText(/otomatik reddedilir/)).toBeNull();
  });

  it("bekleyen talepte tüm işlemler; iptal penceresi gerekçe ister ve aynı isteği gönderir", async () => {
    const calls = mockApi({
      "GET /me": { body: me(FULL) },
      [`GET /reservations/${ID}`]: { body: detail() },
      [`POST /reservations/${ID}/status`]: { body: {} },
    });
    renderAt(`/rezervasyonlar/${ID}`);
    const bar = await screen.findByLabelText("Rezervasyon işlemleri");
    for (const n of ["Onayla", "Reddet", "İptal et", "Düzenle", "Rezervasyon belgesi"])
      expect(within(bar).getByRole(n === "Düzenle" ? "link" : "button", { name: n })).toBeTruthy();
    fireEvent.click(within(bar).getByRole("button", { name: "İptal et" }));
    const dlg = await screen.findByRole("dialog", { name: "İptal et" });
    fireEvent.click(within(dlg).getByRole("button", { name: "İptal et" }));
    expect(await within(dlg).findByText(/Gerekçe zorunlu/)).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    fireEvent.change(within(dlg).getByLabelText(/^Gerekçe/), {
      target: { value: "Misafir talebi" },
    });
    fireEvent.click(within(dlg).getByRole("button", { name: "İptal et" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "POST")).toMatchObject({
        path: `/reservations/${ID}/status`,
        body: { to: "cancelled", reason: "Misafir talebi" },
      }),
    );
  });

  it("izin yoksa işlem düğmeleri görünmez (yalnız belge)", async () => {
    mockApi({
      "GET /me": { body: me(["reservations.view"]) },
      [`GET /reservations/${ID}`]: { body: detail() },
    });
    renderAt(`/rezervasyonlar/${ID}`);
    const bar = await screen.findByLabelText("Rezervasyon işlemleri");
    expect(
      within(bar)
        .getAllByRole("button")
        .map((b) => b.textContent?.trim()),
    ).toEqual(["Rezervasyon belgesi"]);
    expect(within(bar).queryByRole("link", { name: "Düzenle" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Kayıt ekle" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Süreyi uzat" })).toBeNull();
  });

  it("onay: ayrı pencere yok; alınan tutar 0 iken Onayla kapalı; doğrudan durum isteği gönderilir", async () => {
    mockApi({
      "GET /me": { body: me(FULL) },
      [`GET /reservations/${ID}`]: {
        body: detail({
          paidTryMinor: 0,
          prepaymentPaidTryMinor: 0,
          payment: { state: "unpaid", balanceMinor: 5_000_000 },
        }),
      },
    });
    renderAt(`/rezervasyonlar/${ID}`);
    let bar = await screen.findByLabelText("Rezervasyon işlemleri");
    expect(
      (within(bar).getByRole("button", { name: "Onayla" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.getByText(/Ödeme gelince tutarını yazın/)).toBeTruthy();
    cleanup();
    const calls = mockApi({
      "GET /me": { body: me(FULL) },
      [`GET /reservations/${ID}`]: { body: detail() },
      [`POST /reservations/${ID}/status`]: { body: {} },
    });
    renderAt(`/rezervasyonlar/${ID}`);
    bar = await screen.findByLabelText("Rezervasyon işlemleri");
    fireEvent.click(within(bar).getByRole("button", { name: "Onayla" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "POST")).toMatchObject({
        path: `/reservations/${ID}/status`,
        body: { to: "confirmed" },
      }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("ödeme talebi gönderilir; bilgi sayfasında tahsilat kaydı yapılmaz", async () => {
    const calls = mockApi({
      "GET /me": { body: me(FULL) },
      [`GET /reservations/${ID}`]: { body: detail() },
      [`POST /reservations/${ID}/payment-request`]: {
        body: { template: "reservation.bank_details" },
      },
    });
    renderAt(`/rezervasyonlar/${ID}`);
    await screen.findByText("Ayşe Yılmaz");
    expect(screen.queryByRole("button", { name: "Kalanı doldur" })).toBeNull();
    expect(screen.queryByRole("button", { name: /ön ödemeyi doldur/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Ödeme talebi gönder" }));
    await waitFor(() =>
      expect(calls.some((c) => c.path === `/reservations/${ID}/payment-request`)).toBe(true),
    );
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("dövizli rezervasyonda orijinal toplam (GBP) ve sabitlenen kur gösterilir; TL'de gösterilmez", async () => {
    mockApi({
      "GET /me": { body: me(FULL) },
      [`GET /reservations/${ID}`]: {
        body: detail({
          quoteCurrency: "GBP",
          exchangeRate: "66.28000000",
          accommodationOriginalMinor: 4_000_000,
          cleaningOriginalMinor: null,
          cleaningCurrency: null,
        }),
      },
    });
    renderAt(`/rezervasyonlar/${ID}`);
    const fx = await screen.findByRole("group", { name: "Rezervasyon anındaki döviz bilgisi" });
    expect(within(fx).getByText("40.000 GBP")).toBeTruthy();
    expect(within(fx).getByText("Orijinal Toplam")).toBeTruthy();
    expect(within(fx).getByText("1 GBP = 66,28 TL")).toBeTruthy();
    expect(within(fx).getByText("Rezervasyon anında sabitlendi")).toBeTruthy();
    expect(within(fx).queryByText("Orijinal Temizlik")).toBeNull();
    cleanup();
    mockApi({
      "GET /me": { body: me(FULL) },
      [`GET /reservations/${ID}`]: { body: detail() },
    });
    renderAt(`/rezervasyonlar/${ID}`);
    await screen.findByRole("heading", { level: 1, name: "REZ-1001" });
    expect(screen.queryByText("Rezervasyon anında sabitlendi")).toBeNull();
  });

  it("döviz şeridi: dövizli havuz ısıtma ve depozito da gösterilir; TL fiyatlı villada yalnız dövizli depozito (kur satırı yok)", async () => {
    mockApi({
      "GET /me": { body: me(FULL) },
      [`GET /reservations/${ID}`]: {
        body: detail({
          quoteCurrency: "GBP",
          exchangeRate: "66.28010000",
          accommodationOriginalMinor: 32_000,
          cleaningOriginalMinor: 6_000,
          cleaningCurrency: "GBP",
          poolHeatingOriginalMinor: 20_000,
          poolHeatingCurrency: "GBP",
          depositOriginalMinor: 50_000,
          depositCurrency: "GBP",
        }),
      },
    });
    renderAt(`/rezervasyonlar/${ID}`);
    let fx = await screen.findByRole("group", { name: "Rezervasyon anındaki döviz bilgisi" });
    for (const t of [
      "320 GBP",
      "60 GBP",
      "Orijinal Havuz Isıtma",
      "200 GBP",
      "Depozito",
      "500 GBP",
      "iade edilir",
      "1 GBP = 66,2801 TL",
    ])
      expect(within(fx).getByText(t)).toBeTruthy();
    cleanup();
    // TL fiyatlı villa, EUR depozito; havuz ısıtma seçilmemiş (döviz tutarı yok)
    mockApi({
      "GET /me": { body: me(FULL) },
      [`GET /reservations/${ID}`]: {
        body: detail({
          quoteCurrency: "TRY",
          exchangeRate: null,
          accommodationOriginalMinor: 5_000_000,
          poolHeatingOriginalMinor: null,
          poolHeatingCurrency: null,
          depositOriginalMinor: 30_000,
          depositCurrency: "EUR",
        }),
      },
    });
    renderAt(`/rezervasyonlar/${ID}`);
    fx = await screen.findByRole("group", { name: "Rezervasyon anındaki döviz bilgisi" });
    expect(within(fx).getByText("300 EUR")).toBeTruthy();
    expect(within(fx).queryByText("Orijinal Toplam")).toBeNull(); // TL fiyat: döviz toplamı yok
    expect(within(fx).queryByText("Kur")).toBeNull();
    expect(within(fx).queryByText("Orijinal Havuz Isıtma")).toBeNull();
  });

  it("onaylı kayıtta ödeme tablosu görünür; ödeme talebi yok, paylaşım bağlantısı var", async () => {
    mockApi({
      "GET /me": { body: me(FULL) },
      [`GET /reservations/${ID}`]: { body: detail({ status: "confirmed" }) },
    });
    renderAt(`/rezervasyonlar/${ID}`);
    await screen.findByRole("heading", { level: 1, name: "REZ-1001" });
    expect(screen.getByRole("row", { name: /^Kapıda ödeme/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ödeme talebi gönder" })).toBeNull();
    expect(screen.getByRole("button", { name: "Yeni bağlantı" })).toBeTruthy();
  });

  it("iptal edilmiş kayıtta 'Yeniden aç' görünür, onay/iptal görünmez", async () => {
    mockApi({
      "GET /me": { body: me(FULL) },
      [`GET /reservations/${ID}`]: { body: detail({ status: "cancelled" }) },
    });
    renderAt(`/rezervasyonlar/${ID}`);
    const bar = await screen.findByLabelText("Rezervasyon işlemleri");
    expect(within(bar).getByRole("button", { name: "Yeniden aç" })).toBeTruthy();
    expect(within(bar).queryByRole("button", { name: "Onayla" })).toBeNull();
    expect(within(bar).queryByRole("button", { name: "İptal et" })).toBeNull();
    // İptal edilmiş kayıtta ödeme bölümleri gösterilmez
    expect(screen.queryByRole("heading", { name: "Tahsilat" })).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("fiyat dökümü toplanınca toplamı verir: konaklama indirimsiz, dönem indirimi ayrı satırda düşülür", async () => {
    mockApi({
      "GET /me": { body: me(FULL) },
      [`GET /reservations/${ID}`]: {
        body: detail({
          accommodationTryMinor: 1_590_722,
          discountAmountTryMinor: 397_681,
          cleaningTryMinor: 397_681,
          poolHeatingRequested: true,
          poolHeatingTryMinor: 994_202,
          ownerDiscountTryMinor: 200_000,
          totalTryMinor: 2_782_605,
        }),
      },
    });
    renderAt(`/rezervasyonlar/${ID}`);
    const fiyat = (await screen.findByRole("heading", { name: "Fiyat" })).closest("section")!;
    const rows = [...fiyat.querySelectorAll(".receipt-line")].map((el) => [
      el.querySelector("dt")?.textContent,
      el.querySelector("dd")?.textContent,
    ]);
    expect(rows).toEqual([
      ["Konaklama Ücreti (5 gece)", "₺19.884,03"],
      ["Temizlik Ücreti", "₺3.976,81"],
      ["Havuz Isıtma Ücreti", "₺9.942,02"],
      ["Özel indirim (emlak sahibi)", "−₺2.000,00"],
      ["Dönem indirimi", "−₺3.976,81"],
      ["Toplam", "₺27.826,05"],
    ]);
  });

  it("özel indirim satırları fiyat dökümünde görünür (yoksa görünmez)", async () => {
    mockApi({
      "GET /me": { body: me(FULL) },
      [`GET /reservations/${ID}`]: {
        body: detail({ ownerDiscountTryMinor: 200_000, companyDiscountTryMinor: 100_000 }),
      },
    });
    renderAt(`/rezervasyonlar/${ID}`);
    const fiyat = (await screen.findByRole("heading", { name: "Fiyat" })).closest("section")!;
    expect(within(fiyat).getByText("Özel indirim (emlak sahibi)")).toBeTruthy();
    expect(within(fiyat).getByText("−₺2.000,00")).toBeTruthy();
    expect(within(fiyat).getByText("Özel indirim (firma)")).toBeTruthy();
    cleanup();
    mockApi({ "GET /me": { body: me(FULL) }, [`GET /reservations/${ID}`]: { body: detail() } });
    renderAt(`/rezervasyonlar/${ID}`);
    await screen.findByRole("heading", { name: "Fiyat" });
    expect(screen.queryByText(/^Özel indirim/)).toBeNull();
  });

  it("silme: yalnız iptal/reddedilmiş kayıtta 'Sil'; onay penceresiyle DELETE gönderilir ve listeye dönülür", async () => {
    mockApi({ "GET /me": { body: me(FULL) }, [`GET /reservations/${ID}`]: { body: detail() } });
    renderAt(`/rezervasyonlar/${ID}`);
    let bar = await screen.findByLabelText("Rezervasyon işlemleri");
    expect(within(bar).queryByRole("button", { name: "Sil" })).toBeNull(); // bekleyen: önce iptal
    cleanup();
    const calls = mockApi({
      "GET /me": { body: me(FULL) },
      [`GET /reservations/${ID}`]: { body: detail({ status: "cancelled" }) },
      [`DELETE /reservations/${ID}`]: { status: 204 },
      "GET /reservations": { body: { items: [], total: 0, limit: 20, offset: 0 } },
    });
    renderAt(`/rezervasyonlar/${ID}`);
    bar = await screen.findByLabelText("Rezervasyon işlemleri");
    fireEvent.click(within(bar).getByRole("button", { name: "Sil" }));
    const dlg = await screen.findByRole("dialog", { name: "Rezervasyonu sil" });
    expect(within(dlg).getByText(/geri alınamaz/)).toBeTruthy();
    expect(calls.some((c) => c.method === "DELETE")).toBe(false); // onaysız istek yok
    fireEvent.click(within(dlg).getByRole("button", { name: "Kalıcı olarak sil" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "DELETE")?.path).toBe(`/reservations/${ID}`),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    cleanup();
    // İptal yetkisi yoksa Sil görünmez
    mockApi({
      "GET /me": { body: me(ALL.filter((p) => p !== "reservations.cancel")) },
      [`GET /reservations/${ID}`]: { body: detail({ status: "cancelled" }) },
    });
    renderAt(`/rezervasyonlar/${ID}`);
    bar = await screen.findByLabelText("Rezervasyon işlemleri");
    expect(within(bar).queryByRole("button", { name: "Sil" })).toBeNull();
  });

  it("iptal edilmiş kayıtta iptal gerekçesi gösterilir", async () => {
    mockApi({
      "GET /me": { body: me(FULL) },
      [`GET /reservations/${ID}`]: {
        body: detail({
          status: "cancelled",
          statusHistory: [
            {
              id: "h2",
              fromStatus: "pending",
              toStatus: "cancelled",
              reason: "Misafir vazgeçti",
              changedAt: "2026-11-21T10:00:00Z",
              changedByUserId: "u1",
            },
          ],
        }),
      },
    });
    renderAt(`/rezervasyonlar/${ID}`);
    expect(await screen.findByText("İptal gerekçesi: Misafir vazgeçti")).toBeTruthy();
  });

  it("misafire WhatsApp ve arama; gelen ödeme bağlantısı doğrudan ödeme adımını açar", async () => {
    mockApi({
      "GET /me": { body: me(FULL) },
      [`GET /reservations/${ID}`]: {
        body: detail({ paidTryMinor: 0, prepaymentPaidTryMinor: 0 }),
      },
    });
    renderAt(`/rezervasyonlar/${ID}`);
    const nav = await screen.findByRole("navigation", { name: "Misafirle iletişim" });
    expect(within(nav).getByRole("link", { name: "WhatsApp" }).getAttribute("href")).toBe(
      "https://wa.me/905321112233",
    );
    expect(screen.getByText("+90 532 111 22 33")).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Gelen ödemeyi yaz" }));
    expect(await screen.findByRole("heading", { name: "Ödeme ve tahsilat" })).toBeTruthy();
  });

  it("rezervasyon belgesi misafirin dilindedir", async () => {
    mockApi({
      "GET /me": { body: me(FULL) },
      [`GET /reservations/${ID}`]: { body: detail() },
      [`GET /reservations/${ID}/voucher`]: {
        body: {
          code: "REZ-1001",
          status: "pending",
          locale: "de",
          villaTitle: "Villa Blau",
          checkIn: "2026-12-10",
          checkOut: "2026-12-15",
          nights: 5,
          guestName: "Ayşe Yılmaz",
          guests: 4,
          showPayment: true,
          totalMinor: 5_000_000,
          paidMinor: 1_000_000,
          balanceMinor: 4_000_000,
          depositMinor: null,
        },
      },
    });
    renderAt(`/rezervasyonlar/${ID}`);
    fireEvent.click(await screen.findByRole("button", { name: "Rezervasyon belgesi" }));
    const dlg = await screen.findByRole("dialog", { name: "Rezervasyon belgesi" });
    expect(await within(dlg).findByText("Buchungsübersicht")).toBeTruthy();
    expect(within(dlg).getByText("Bestätigung ausstehend")).toBeTruthy();
    expect(within(dlg).getByText("10. Dezember 2026")).toBeTruthy();
    expect(within(dlg).getByText("5 Nächte")).toBeTruthy();
    expect(within(dlg).queryByText(/Kaution/)).toBeNull();
  });
});
