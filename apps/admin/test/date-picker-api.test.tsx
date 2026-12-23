import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { longTr } from "../src/lib/dates.ts";
import { VILLA } from "./fixtures.ts";
import { ALL, me, mockApi, renderAt, villasLoaded, pickVilla } from "./harness.tsx";

/*
 * Ortak tarih seçici entegrasyonu: tarihi TAKVİMDEN seçince API'ye giden değerler, önceki yerel
 * <input type="date|datetime-local"> ile gönderilenle birebir aynı olmalı (biçim + saat dilimi).
 * Yalnız taklit API; gerçek kayıt yok.
 */

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-22T09:00:00Z")); // bugün: 22 Kasım 2026
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const day = (iso: string) => screen.getByRole("button", { name: new RegExp(`^${longTr(iso)}`) });
const onayla = () => fireEvent.click(screen.getByRole("button", { name: "Onayla" }));

const snap = {
  accommodationTryMinor: 2_000_000,
  discountAmountTryMinor: null,
  cleaningTryMinor: 0,
  poolHeatingTryMinor: 0,
  totalTryMinor: 2_000_000,
  prepaymentTryMinor: 600_000,
  remainingTryMinor: 1_400_000,
  depositTryMinor: null,
  exchangeRate: null,
  quoteCurrency: "TRY",
};

describe("tarih seçiciden giden API değerleri değişmedi", () => {
  it("rezervasyon formu: takvimden giriş/çıkış → teklif isteği 'YYYY-MM-DD'", async () => {
    const calls = mockApi({
      "GET /me": { body: me([...ALL, "reservations.create"]) },
      "GET /villas/options": {
        body: {
          items: [
            {
              id: VILLA,
              realTitle: "Villa Mavi",
              title: "Mavi",
              isActive: true,
              deletedAt: null,
              maxGuests: 6,
            },
          ],
        },
      },
      "GET /payments/methods": { body: { items: [] } },
      "POST /reservations/quote": {
        body: { available: true, violations: [], prepayment: snap, fullPayment: snap },
      },
    });
    renderAt("/rezervasyonlar/yeni");
    await villasLoaded();
    await pickVilla();
    fireEvent.click(screen.getByRole("button", { name: /Takvimi aç — Giriş ve Çıkış/ }));
    fireEvent.click(day("2026-12-28"));
    fireEvent.click(screen.getByRole("button", { name: "Sonraki ay" })); // Aralık–Ocak görünümü
    fireEvent.click(day("2027-01-02")); // yıl sınırını geçen aralık
    expect(screen.getByText(/· 5 gece/)).toBeTruthy();
    onayla();
    await waitFor(() => expect(calls.some((c) => c.path === "/reservations/quote")).toBe(true));
    const q = calls.filter((c) => c.path === "/reservations/quote").at(-1);
    expect(q?.body).toMatchObject({
      villaId: VILLA,
      checkIn: "2026-12-28",
      checkOut: "2027-01-02",
    });
    expect((screen.getByLabelText(/^Giriş/, { selector: "input" }) as HTMLInputElement).value).toBe(
      "28.12.2026",
    );
  });

  it("rezervasyon listesi: aralık filtresi → from/to sorgusu; filtre etkin", async () => {
    const calls = mockApi({
      "GET /me": { body: me() },
      "GET /villas/options": { body: { items: [] } },
      "GET /reservations": { body: { items: [], total: 0, limit: 25, offset: 0 } },
    });
    renderAt("/rezervasyonlar");
    fireEvent.click(await screen.findByRole("button", { name: /Takvimi aç — Başlangıç ve Bitiş/ }));
    fireEvent.click(day("2026-11-24"));
    fireEvent.click(day("2026-12-05"));
    onayla();
    await waitFor(() =>
      expect(
        calls.some(
          (c) =>
            c.path.startsWith("/reservations?") &&
            c.path.includes("from=2026-11-24") &&
            c.path.includes("to=2026-12-05"),
        ),
      ).toBe(true),
    );
    expect(screen.getByRole("button", { name: "Filtreleri temizle" })).toBeTruthy();
  });

  it("paylaşım listesi: son geçerlilik günü takvimden → expiresAt = yerel gün sonu (önceki hesapla aynı)", async () => {
    const calls = mockApi({
      "GET /me": { body: me() },
      "GET /shared-lists": { body: { items: [] } },
      "GET /villas/options": {
        body: { items: [{ id: VILLA, realTitle: "Deniz Villa", title: null, isActive: true }] },
      },
      "POST /shared-lists": {
        status: 201,
        body: { id: "l1", token: "t", path: "/tr/villa-listesi/t", url: "https://x/t" },
      },
    });
    renderAt("/paylasim-listeleri");
    fireEvent.click(await screen.findByRole("button", { name: "Yeni liste" }));
    fireEvent.click(await screen.findByLabelText("Deniz Villa"));
    fireEvent.click(screen.getByRole("button", { name: /Takvimi aç — Son geçerlilik günü/ }));
    fireEvent.click(day("2026-11-30"));
    onayla();
    fireEvent.click(screen.getByRole("button", { name: /Oluştur/ }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === "POST" && c.path === "/shared-lists")).toBe(true),
    );
    const body = calls.find((c) => c.method === "POST" && c.path === "/shared-lists")?.body as {
      expiresAt: string;
    };
    expect(body.expiresAt).toBe(new Date("2026-11-30T23:59:59").toISOString());
  });
});
