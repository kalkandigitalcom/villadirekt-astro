import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Quote } from "../src/lib/api.ts";
import { placeOptions } from "../src/lib/countries.ts";
import { composePhone } from "../src/lib/phone.ts";
import BookingRequestForm from "../src/islands/BookingRequestForm.tsx";

/** Talep formu (jsdom, sahte API): doğrulama, mükerrer koruma, fiyat değişimi onayı, hata durumları, sonuç. */
const view = (total: number) => ({
  currency: "TRY" as const,
  accommodationMinor: total - 100_000,
  discountMinor: 0,
  cleaningMinor: 100_000,
  poolHeatingMinor: 0,
  totalMinor: total,
  prepaymentMinor: 400_000,
  remainingMinor: total - 400_000,
  depositMinor: null,
});
const quoteOf = (total: number): Quote => ({
  bookable: true,
  nights: 4,
  reasons: [],
  poolHeatingOffered: false,
  breakdown: {
    segments: [
      {
        checkIn: "2027-06-01",
        checkOut: "2027-06-05",
        nights: 4,
        currency: "TRY",
        nightlyMinor: (total - 100_000) / 4,
        baseNightlyMinor: null,
      },
    ],
    exchangeRates: [],
  },
  prepayment: view(total),
  fullPayment: { ...view(total), remainingMinor: 0 },
});

type Reply = { status: number; body?: unknown } | "network";
let reservationReplies: Reply[] = [];
let quoteReply: Quote = quoteOf(2_100_000);
const sent: Record<string, unknown>[] = [];
const assign = vi.fn();

beforeEach(() => {
  sent.length = 0;
  reservationReplies = [];
  assign.mockReset();
  vi.stubGlobal("location", { ...window.location, assign });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      if (input.endsWith("/quote"))
        return new Response(JSON.stringify(quoteReply), { status: 200 });
      sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      const r = reservationReplies.shift() ?? {
        status: 201,
        body: { checkPath: "/tr/rezervasyon-kontrol#TOKEN123" },
      };
      if (r === "network") throw new TypeError("network");
      return new Response(r.body ? JSON.stringify(r.body) : null, { status: r.status });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const props = {
  locale: "tr",
  villa: { id: "v1", title: "Deniz Villa", maxGuests: 6 },
  stay: { checkIn: "2027-06-01", checkOut: "2027-06-05", guests: 4, poolHeating: false },
  quote: quoteOf(2_100_000),
  legal: {
    privacy: { title: "KVKK Aydınlatma Metni", path: "/tr/kvkk" },
    terms: { title: "Kiralama Koşulları", path: "/tr/kosullar" },
  },
  places: placeOptions("tr"),
  methods: [
    { id: "m1", type: "bank_transfer" as const, name: "Havale / EFT" },
    { id: "m2", type: "credit_card" as const, name: null },
    { id: "m3", type: "paypal" as const, name: null },
  ],
  days: {
    in: { day: "1", month: "Haziran 2027", weekday: "Salı" },
    out: { day: "5", month: "Haziran 2027", weekday: "Cumartesi" },
  },
  villaHref: "/tr/villa/deniz-villa",
};

function fillValid() {
  fireEvent.change(screen.getByLabelText(/^Ad soyad/), { target: { value: "Ayşe Yılmaz" } });
  fireEvent.change(screen.getByLabelText(/^TC Kimlik/), { target: { value: "12345678901" } });
  fireEvent.change(screen.getByLabelText(/^Telefon/), { target: { value: "0532 123 45 67" } });
  fireEvent.click(screen.getByRole("radio", { name: "Kredi kartı" }));
  fireEvent.change(screen.getByLabelText(/^E-posta/), { target: { value: "ayse@example.com" } });
  fireEvent.click(screen.getByRole("checkbox", { name: /KVKK Aydınlatma Metni okudum/ }));
  fireEvent.click(
    screen.getByRole("checkbox", { name: /Kiralama Koşulları okudum ve kabul ediyorum/ }),
  );
}
const submit = () =>
  fireEvent.click(screen.getByRole("button", { name: /Rezervasyon talebini gönder|Gönderiliyor/ }));

describe("rezervasyon talep formu", () => {
  it("sunucu özeti ve yasal bağlantılar görünür; ödeme alınmadığı açıkça yazılır; bot tuzağı gizli", () => {
    render(<BookingRequestForm {...props} />);
    expect(screen.getAllByText("₺21.000").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "KVKK Aydınlatma Metni" }).getAttribute("href")).toBe(
      "/tr/kvkk",
    );
    expect(screen.getByText(/şimdi ödeme alınmaz/)).toBeTruthy();
    expect(screen.getByRole("radio", { name: "PayPal" })).toBeTruthy();
    const hp = document.querySelector<HTMLInputElement>('input[name="website"]');
    expect(hp?.tabIndex).toBe(-1);
    expect(hp?.closest("[aria-hidden='true']")).not.toBeNull();
  });

  it("boş gönderim: alan hataları, istek yok, odak ilk hatalı alanda", () => {
    render(<BookingRequestForm {...props} />);
    submit();
    expect(screen.getAllByText("Bu alan zorunlu.").length).toBeGreaterThanOrEqual(4);
    expect(screen.getAllByText("Devam etmek için onaylamanız gerekir.")).toHaveLength(2);
    expect(sent).toHaveLength(0);
    expect(document.activeElement?.getAttribute("name")).toBe("fullName");
    fireEvent.change(screen.getByLabelText(/^E-posta/), { target: { value: "x@y" } });
    submit();
    expect(screen.getByText("Geçerli bir e-posta adresi girin.")).toBeTruthy();
    expect(screen.getByText("Bir ödeme yöntemi seçin.")).toBeTruthy();
  });

  it("başarılı gönderim: tutar alanı yalnız onaylanan toplam; çift tıklama tek istek; sonuç sayfasına gider", async () => {
    render(<BookingRequestForm {...props} />);
    fillValid();
    fireEvent.click(screen.getByRole("radio", { name: /Tamamını ödemek/ }));
    fireEvent.change(screen.getByLabelText(/^Şehir/), { target: { value: "İzmir" } });
    fireEvent.click(screen.getByRole("button", { name: "Misafir azalt" }));
    fireEvent.change(screen.getByLabelText("3. misafir"), { target: { value: " Ali Yılmaz " } });
    submit();
    submit();
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith("/tr/rezervasyon-kontrol?talep=alindi#TOKEN123"),
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      villaId: "v1",
      checkIn: "2027-06-01",
      checkOut: "2027-06-05",
      guestName: "Ayşe Yılmaz",
      email: "ayse@example.com",
      phone: "+905321234567",
      identityNumber: "12345678901",
      country: "Türkiye",
      city: "İzmir",
      address: null,
      guests: 3,
      guestNames: ["Ali Yılmaz"],
      paymentMethodId: "m2",
      paymentPreference: "full_payment",
      privacyAcknowledged: true,
      termsAccepted: true,
      expectedTotalMinor: 2_100_000,
      website: "",
      locale: "tr",
    });
    expect(sent[0]?.["requestKey"]).toMatch(/^[0-9a-f-]{36}$/);
    const priceKeys = Object.keys(sent[0] ?? {}).filter((k) => /minor|total|price|amount/i.test(k));
    expect(priceKeys).toEqual(["expectedTotalMinor"]);
  });

  it("sunucu alan hatası ilgili alanda gösterilir", async () => {
    reservationReplies = [
      {
        status: 400,
        body: {
          error: {
            code: "VALIDATION_FAILED",
            message: "Geçersiz istek.",
            issues: [{ path: "email", message: "Geçerli bir e-posta adresi girin" }],
          },
        },
      },
    ];
    render(<BookingRequestForm {...props} />);
    fillValid();
    submit();
    expect(await screen.findByText("Geçerli bir e-posta adresi girin")).toBeTruthy();
    expect(screen.getByLabelText(/^E-posta/).getAttribute("aria-invalid")).toBe("true");
  });

  it("fiyat değişti: yeni teklif gösterilir, aynı anahtarla yeni tutar onaylanarak gönderilir", async () => {
    reservationReplies = [
      {
        status: 409,
        body: {
          error: {
            code: "CONFLICT",
            message: "Fiyat güncellendi.",
            issues: [{ path: "expectedTotalMinor", message: "Toplam tutar değişti" }],
          },
        },
      },
    ];
    quoteReply = quoteOf(2_300_000);
    render(<BookingRequestForm {...props} />);
    fillValid();
    submit();
    expect(await screen.findByText(/Fiyat güncellendi. Yeni toplam: ₺23.000/)).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();
    submit();
    await waitFor(() => expect(assign).toHaveBeenCalled());
    expect(sent.map((b) => b["expectedTotalMinor"])).toEqual([2_100_000, 2_300_000]);
    expect(sent[0]?.["requestKey"]).toBe(sent[1]?.["requestKey"]);
    quoteReply = quoteOf(2_100_000);
  });

  it("dolu tarih (409), hız sınırı (429) ve ağ hatası anlaşılır; ağ hatasından sonra aynı anahtarla tekrar", async () => {
    reservationReplies = [
      { status: 409, body: { error: { code: "CONFLICT", message: "Seçilen tarihler dolu." } } },
      { status: 429, body: { error: { code: "RATE_LIMITED", message: "x" } } },
      "network",
    ];
    render(<BookingRequestForm {...props} />);
    fillValid();
    submit();
    expect(await screen.findByText("Seçilen tarihler dolu.")).toBeTruthy();
    submit();
    expect(await screen.findByText(/Çok sayıda talep gönderildi/)).toBeTruthy();
    submit();
    expect(await screen.findByText(/aynı talep iki kez oluşmaz/)).toBeTruthy();
    submit();
    await waitFor(() => expect(assign).toHaveBeenCalled());
    expect(new Set(sent.map((b) => b["requestKey"])).size).toBe(1);
  });
});

describe("telefon ve ülke listesi", () => {
  it.each([
    ["49", "0151 23456789", "+4915123456789"],
    ["49", "+43 660 1234567", "+436601234567"],
    ["90", "90 532 123 45 67", "+905321234567"],
    ["90", "532 123 45", null],
    ["44", "07700 900123", "+447700900123"],
    ["39", "06 1234 5678", "+390612345678"],
    ["49", "", null],
  ])("+%s %s → %s", (dial, raw, expected) => {
    expect(composePhone(dial, raw)).toBe(expected);
  });
  it("Almanca sitede ülke adı Almanca görünür, Türkçe ad kaydedilir", () => {
    const p = placeOptions("de");
    expect(p.countries[0]).toEqual({ value: "Almanya", label: "Deutschland" });
    expect(p.homeDial).toBe("DE");
    expect(new Set(p.countries.map((c) => c.value)).size).toBe(p.countries.length);
  });
});
