import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Availability, Quote } from "../src/lib/api.ts";
import BookingWidget from "../src/islands/BookingWidget.tsx";

/**
 * Takvim + canlı teklif adası (jsdom, sahte API). Tutar yalnız sunucudan gelir; istemci tutar göndermez.
 */
const availability: Availability = {
  villaId: "v1",
  from: "2027-06-01",
  to: "2028-06-01",
  today: "2027-06-01",
  busy: [{ checkIn: "2027-06-10", checkOut: "2027-06-15" }],
  unpriced: [],
  rules: { minNights: 3, orphanRuleEnabled: true, maxNights: 30 },
};
const view = {
  currency: "TRY" as const,
  accommodationMinor: 1_800_000,
  discountMinor: 0,
  cleaningMinor: 150_000,
  poolHeatingMinor: 0,
  totalMinor: 1_950_000,
  prepaymentMinor: 390_000,
  remainingMinor: 1_560_000,
  depositMinor: 500_000,
};
const bookable: Quote = {
  bookable: true,
  nights: 4,
  reasons: [],
  poolHeatingOffered: true,
  breakdown: {
    segments: [
      {
        checkIn: "2027-06-20",
        checkOut: "2027-06-23",
        nights: 3,
        currency: "TRY",
        nightlyMinor: 400_000,
        baseNightlyMinor: null,
      },
      {
        checkIn: "2027-06-23",
        checkOut: "2027-06-24",
        nights: 1,
        currency: "TRY",
        nightlyMinor: 600_000,
        baseNightlyMinor: null,
      },
    ],
    exchangeRates: [],
  },
  prepayment: view,
  fullPayment: view,
};
const notBookable: Quote = {
  bookable: false,
  nights: 4,
  reasons: [{ code: "UNAVAILABLE", message: "Seçilen tarihlerde villa müsait değil." }],
  poolHeatingOffered: false,
  breakdown: null,
  prepayment: null,
  fullPayment: null,
};

type Handler = (body: Record<string, unknown> | null) => { status: number; body?: unknown };
let quoteHandler: Handler;
let availabilityStatus = 200;
const quoteBodies: Record<string, unknown>[] = [];

beforeEach(() => {
  quoteBodies.length = 0;
  availabilityStatus = 200;
  quoteHandler = () => ({ status: 200, body: bookable });
  window.history.replaceState(null, "", "/tr/villa/deniz");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      if (input.includes("/availability"))
        return new Response(JSON.stringify(availability), { status: availabilityStatus });
      if (input.endsWith("/quote")) {
        const body = JSON.parse(String(init?.body ?? "null")) as Record<string, unknown>;
        quoteBodies.push(body);
        const r = quoteHandler(body);
        return new Response(r.body ? JSON.stringify(r.body) : null, { status: r.status });
      }
      return new Response(null, { status: 404 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const props = (
  initial: Partial<{
    checkIn: string | null;
    checkOut: string | null;
    guests: number | null;
    poolHeating: boolean;
  }> = {},
) => ({
  locale: "tr",
  villaId: "v1",
  villaSlug: "deniz",
  maxGuests: 6,
  minNights: 3,
  bookingPath: "/tr/rezervasyon-talebi",
  initial: { checkIn: null, checkOut: null, guests: null, poolHeating: false, ...initial },
});

/** Takvim açılır pencerede: sayfadaki "Tarih seç" düğmesi açar. */
async function openCal() {
  await waitFor(() => expect(document.documentElement.dataset["bookingReady"]).toBe("1"));
  act(() => void window.dispatchEvent(new Event("villa:open-dates")));
}
/** Alt çubuktaki seçim özeti: fiyat hazırsa pencerenin ikinci adımını (döküm) açar. */
const openStay = () => fireEvent.click(document.querySelector(".bkbar-stay")!);
/** Tutar hem alt çubukta hem pencerede yazar. */
const findTotal = async (text: string) => (await screen.findAllByText(text))[0];

describe("takvim + canlı teklif", () => {
  it("aramadan gelen tarihlerle açılır, sunucu teklifini gösterir; istemci tutar göndermez; CTA seçimi taşır", async () => {
    render(
      <BookingWidget {...props({ checkIn: "2027-06-20", checkOut: "2027-06-24", guests: 4 })} />,
    );
    expect(await findTotal("₺19.500")).toBeTruthy();
    const bar = document.querySelector(".bkbar")!;
    expect(bar.textContent).toContain("4 kişi");
    openStay();
    // Döküm: "Rezervasyon detayları" (gece fiyatı × gece = satır tutarı, temizlik) ve "Ödeme".
    const details = screen.getByRole("region", { name: "Rezervasyon detayları" });
    expect(details.textContent).toContain("₺4.000 × 3 Gece");
    expect(details.textContent).toContain("₺12.000");
    expect(details.textContent).toContain("Temizlik ücreti");
    const pay = screen.getByRole("region", { name: "Ödeme" });
    expect(pay.textContent).toContain("Ön ödeme₺3.900");
    expect(pay.textContent).toContain("Girişte kalan₺15.600");
    expect(pay.textContent).toContain("Toplam tutar₺19.500");
    expect(screen.getByText(/Hasar depozitosu: ₺5.000/)).toBeTruthy();
    expect(quoteBodies[0]).toEqual({
      villaId: "v1",
      checkIn: "2027-06-20",
      checkOut: "2027-06-24",
      guests: 4,
      poolHeating: false,
    });
    for (const body of quoteBodies)
      expect(Object.keys(body).some((k) => /minor|total|price|amount/i.test(k))).toBe(false);
    const cta = screen.getAllByRole("link", { name: "Ön rezervasyon talebi gönder" })[0]!;
    expect(cta.getAttribute("href")).toBe(
      "/tr/rezervasyon-talebi?villa=deniz&checkIn=2027-06-20&checkOut=2027-06-24&guests=4",
    );
    expect(window.location.search).toBe("?checkIn=2027-06-20&checkOut=2027-06-24&guests=4");
  });

  it("takvimden seçim: dolu gün seçilemez (neden okunur); geçerli giriş ve çıkış teklif ister", async () => {
    render(<BookingWidget {...props()} />);
    await openCal();
    const day12 = await screen.findByRole("button", { name: /12 Haziran 2027.*dolu/ });
    expect(day12.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(day12);
    expect(screen.getByText("Seçilen aralıkta dolu geceler var.")).toBeTruthy();
    expect(quoteBodies).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: /^20 Haziran 2027/ }));
    expect(screen.getByText("Çıkış tarihini seçin")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^21 Haziran 2027/ }));
    expect(screen.getByText("Bu tarihten en az 3 gece seçmelisiniz.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^24 Haziran 2027/ }));
    await waitFor(() =>
      expect(quoteBodies.at(-1)).toMatchObject({ checkIn: "2027-06-20", checkOut: "2027-06-24" }),
    );
    expect(await findTotal("₺19.500")).toBeTruthy();
  });

  it("çapraz günler: çıkış günü (sol üst dolu) giriş olur, giriş günü (sağ alt dolu) olmaz; açıklama ve ad", async () => {
    render(<BookingWidget {...props()} />);
    await openCal();
    const out = await screen.findByRole("button", {
      name: /^15 Haziran 2027.*önceki konaklamanın çıkış günü, aynı gün giriş yapılabilir/,
    });
    expect(out.getAttribute("aria-disabled")).toBeNull();
    expect(out.className).toContain("split-out");
    expect(out.getAttribute("title")).toBe(
      "önceki konaklamanın çıkış günü, aynı gün giriş yapılabilir",
    );
    const arrival = screen.getByRole("button", {
      name: /^10 Haziran 2027.*sonraki konaklamanın giriş günü, giriş yapılamaz/,
    });
    expect(arrival.className).toContain("split-in");
    expect(arrival.getAttribute("aria-disabled")).toBe("true");
    const full = screen.getByRole("button", { name: /^14 Haziran 2027.*dolu/ });
    expect(full.className).not.toMatch(/split-/);
    expect(screen.getByRole("button", { name: /^20 Haziran 2027/ }).className).not.toMatch(
      /split-/,
    );
    const legend = document.querySelector(".cal-legend")!.textContent!;
    for (const t of [
      "Müsait",
      "Dolu",
      "Çıkış günü · giriş yapılabilir",
      "Giriş günü · yalnız çıkış",
      "Seçili",
    ])
      expect(legend).toContain(t);
    expect(document.querySelectorAll(".cal-tag")).toHaveLength(0);
    fireEvent.click(out);
    expect(screen.getByText("Çıkış tarihini seçin")).toBeTruthy();
    // seçilince çapraz kalkar (seçim rengi öne çıkar); anlamı adında kalır
    expect(out.className).not.toMatch(/split-/);
    expect(out.getAttribute("aria-label")).toContain("giriş günü");
    fireEvent.click(screen.getByRole("button", { name: /^18 Haziran 2027/ }));
    await waitFor(() =>
      expect(quoteBodies.at(-1)).toMatchObject({ checkIn: "2027-06-15", checkOut: "2027-06-18" }),
    );
  });

  it("fiyatı tanımlanmamış gün 'dolu' değil, ayrı durumda gösterilir; temizle düğmesi yer ayırır", async () => {
    const unpriced = availability.unpriced as { checkIn: string; checkOut: string }[];
    unpriced.push({ checkIn: "2027-06-25", checkOut: "2027-06-28" });
    try {
      const { container } = render(<BookingWidget {...props()} />);
      await openCal();
      const day26 = await screen.findByRole("button", {
        name: "26 Haziran 2027 Cumartesi, fiyat tanımlanmamış, rezervasyona kapalı",
      });
      expect(day26.getAttribute("aria-disabled")).toBe("true");
      expect(day26.className).toContain("night-unpriced");
      expect(day26.className).not.toContain("night-booked");
      const day12 = screen.getByRole("button", { name: /^12 Haziran 2027 .*, dolu$/ });
      expect(day12.className).toContain("night-booked");
      fireEvent.click(day26);
      expect(screen.getByText("Bu tarihler için henüz fiyat tanımlı değil.")).toBeTruthy();
      const legend = container.querySelector(".cal-legend")!.textContent;
      expect(legend).toContain("Dolu");
      expect(legend).toContain("Kapalı (fiyat tanımlanmamış)");
      // Pencerenin "Temizle" düğmesi seçim yokken kapalı; seçimden sonra seçimi temizler.
      const clear = screen.getByRole("button", { name: "Temizle" }) as HTMLButtonElement;
      expect(clear.disabled).toBe(true);
      fireEvent.click(screen.getByRole("button", { name: /^20 Haziran 2027/ }));
      expect(clear.disabled).toBe(false);
      fireEvent.click(clear);
      expect(screen.getByText("Giriş tarihini seçin")).toBeTruthy();
    } finally {
      unpriced.length = 0;
    }
  });

  it("tarih veya kişi değişince teklif yenilenir", async () => {
    render(
      <BookingWidget {...props({ checkIn: "2027-06-20", checkOut: "2027-06-24", guests: 2 })} />,
    );
    await findTotal("₺19.500");
    openStay();
    fireEvent.click(screen.getByRole("button", { name: "Kişi sayısını artır" }));
    await waitFor(() => expect(quoteBodies.at(-1)).toMatchObject({ guests: 3 }));
    quoteHandler = () => ({
      status: 200,
      body: { ...bookable, prepayment: { ...view, totalMinor: 2_400_000 } },
    });
    fireEvent.click(screen.getByRole("button", { name: "Geri" }));
    fireEvent.click(screen.getByRole("button", { name: /^20 Haziran 2027/ })); // seçim tamamken baştan
    fireEvent.click(screen.getByRole("button", { name: /^25 Haziran 2027/ }));
    expect(await findTotal("₺24.000")).toBeTruthy();
  });

  it("uygun değilse tutar yok, nedenler gösterilir, CTA kapalı", async () => {
    quoteHandler = () => ({ status: 200, body: notBookable });
    render(<BookingWidget {...props({ checkIn: "2027-06-20", checkOut: "2027-06-24" })} />);
    const alert = await screen.findByText("Bu tarihler için rezervasyon yapılamıyor:");
    expect(
      within(alert.parentElement as HTMLElement).getByText(
        "Seçilen tarihlerde villa müsait değil.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/Toplam/)).toBeNull();
    // Talep bağlantısı yok; düğme tarih penceresini açar.
    expect(screen.queryByRole("link", { name: "Ön rezervasyon talebi gönder" })).toBeNull();
  });

  it("teklif hatası ve hız sınırı anlaşılır; tekrar dene çalışır", async () => {
    quoteHandler = () => ({ status: 503 });
    render(<BookingWidget {...props({ checkIn: "2027-06-20", checkOut: "2027-06-24" })} />);
    expect(await screen.findByText(/Fiyat şu an hesaplanamadı/)).toBeTruthy();
    quoteHandler = () => ({ status: 429 });
    fireEvent.click(screen.getByRole("button", { name: "Tekrar dene" }));
    expect(await screen.findByText(/Çok sık istek/)).toBeTruthy();
    quoteHandler = () => ({ status: 200, body: bookable });
    fireEvent.click(screen.getByRole("button", { name: "Tekrar dene" }));
    expect(await findTotal("₺19.500")).toBeTruthy();
  });

  it("takvim yüklenemezse hata ve tekrar dene", async () => {
    availabilityStatus = 500;
    render(<BookingWidget {...props()} />);
    await openCal();
    expect(await screen.findByText(/Takvim şu an yüklenemedi/)).toBeTruthy();
    availabilityStatus = 200;
    fireEvent.click(screen.getByRole("button", { name: "Tekrar dene" }));
    expect((await screen.findAllByRole("grid")).length).toBeGreaterThan(0);
  });

  it("havuz ısıtma yalnız sunulduğunda; istenirse teklife eklenir", async () => {
    render(<BookingWidget {...props({ checkIn: "2027-06-20", checkOut: "2027-06-24" })} />);
    await findTotal("₺19.500");
    openStay();
    const box = (await screen.findByLabelText("Havuz ısıtma ekle")) as HTMLInputElement;
    fireEvent.click(box);
    await waitFor(() => expect(quoteBodies.at(-1)).toMatchObject({ poolHeating: true }));
  });

  it("klavye: oklar ve PageDown odağı taşır, Enter seçer", async () => {
    render(<BookingWidget {...props()} />);
    await openCal();
    await screen.findAllByRole("grid");
    const start = screen.getByRole("button", { name: /^1 Haziran 2027/ });
    expect(start.getAttribute("tabindex")).toBe("0");
    start.focus();
    fireEvent.keyDown(start, { key: "ArrowRight" });
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-day")).toBe("2027-06-02"),
    );
    fireEvent.keyDown(document.activeElement as Element, { key: "PageDown" });
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-day")).toBe("2027-07-02"),
    );
    expect(screen.getByRole("grid", { name: /Temmuz 2027/ })).toBeTruthy();
  });
});

describe("alt çubuk ve tarih penceresi", () => {
  it("fiyat satırından açılınca takvim o dönemin ayını gösterir", async () => {
    render(<BookingWidget {...props()} />);
    await openCal();
    await screen.findAllByRole("grid");
    act(
      () =>
        void window.dispatchEvent(
          new CustomEvent("villa:open-dates", { detail: { from: "2027-09-16" } }),
        ),
    );
    expect(screen.getByRole("grid", { name: /Eylül 2027/ })).toBeTruthy();
  });

  it("adreste #rezervasyon varsa pencere kendiliğinden açılır", async () => {
    window.history.replaceState(null, "", "/tr/villa/deniz#rezervasyon");
    render(<BookingWidget {...props()} />);
    await waitFor(() => expect(document.querySelector("dialog")!.hasAttribute("open")).toBe(true));
    expect(window.location.hash).toBe("");
  });

  it("alt çubuk gizli başlar; pencere 2 adım, gün altında gecelik fiyat; sayfadaki 'Tarih seç' açar", async () => {
    availability.nightly = [
      { checkIn: "2027-06-01", checkOut: "2027-07-01", nightlyMinor: 400_000 },
    ];
    try {
      render(<BookingWidget {...props()} />);
      // Tarih seçilmeden ve bilgi kartı ekrandayken alt çubuk gizlidir.
      expect(document.querySelector(".bkbar")!.className).not.toContain("is-on");
      await openCal();
      expect(await screen.findByText("Ne zaman geliyorsunuz?")).toBeTruthy();
      expect(screen.getByText("Adım 1 / 2")).toBeTruthy();
      const day20 = await screen.findByRole("button", { name: /^20 Haziran 2027/ });
      expect(day20.querySelector(".cal-price")?.textContent).toBe("₺4.000");
      // En düşük gecelik + en az gece pencerenin altında
      expect(screen.getByText("En az 3 gece")).toBeTruthy();
      const next = screen.getByRole("button", { name: /İleri/ }) as HTMLButtonElement;
      expect(next.disabled).toBe(true);
      fireEvent.click(day20);
      fireEvent.click(screen.getByRole("button", { name: /^24 Haziran 2027/ }));
      expect(next.disabled).toBe(false);
      fireEvent.click(next);
      expect(screen.getByText("Kaç kişi geliyorsunuz?")).toBeTruthy();
      expect(screen.getByText("Adım 2 / 2")).toBeTruthy();
      const go = await screen.findAllByRole("link", { name: /Ön rezervasyon talebi gönder/ });
      expect(go[0]?.getAttribute("href")).toContain("checkIn=2027-06-20");
    } finally {
      delete availability.nightly;
    }
  });
});
