import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { reservation, VILLA } from "./fixtures.ts";
import { ALL, me, mockApi, renderAt, villasLoaded, pickVilla } from "./harness.tsx";

/* T5.3 — Rezervasyon oluşturma/düzenleme: yeni düzen; gönderilen gövde önceki sürümle aynı (taklit API). */

afterEach(() => cleanup());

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
const base = (extra = {}) => ({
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
    body: {
      available: true,
      violations: [],
      prepayment: snap,
      fullPayment: snap,
      prepaymentRateBp: 3000,
    },
  },
  ...extra,
});

const step = (name: RegExp) =>
  fireEvent.click(
    within(screen.getByRole("navigation", { name: "Form adımları" })).getByRole("button", { name }),
  );

/** Düğmeli seçim: seçili olanın yazısı / birini seçme. */
const chosen = (group: string) =>
  screen.getByRole("group", { name: group }).querySelector('[aria-pressed="true"]')?.textContent;
const choose = (group: string, option: string) =>
  fireEvent.click(
    within(screen.getByRole("group", { name: group })).getByRole("button", { name: option }),
  );

describe("rezervasyon formu — adımlı düzen", () => {
  it("üç adım; özet şeridi yok; adımlar arası veri korunur; gönderilen gövde değişmedi (+ misafir listesi)", async () => {
    const calls = mockApi(
      base({
        "POST /reservations": { body: reservation({ id: "99999999-9999-4999-8999-999999999999" }) },
      }),
    );
    renderAt("/rezervasyonlar/yeni");
    await villasLoaded();
    const nav = screen.getByRole("navigation", { name: "Form adımları" });
    expect(
      within(nav)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual([
      expect.stringContaining("Bilgi"),
      expect.stringContaining("Fiyatlandırma"),
      expect.stringContaining("İndirim"),
    ]);
    expect(nav.querySelectorAll(".is-done").length).toBe(0);
    expect(screen.queryByRole("region", { name: "Rezervasyon özeti" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Rezervasyon bilgileri" })).toBeTruthy();
    expect(screen.getByText("Değişiklik yok")).toBeTruthy();
    await pickVilla();
    fireEvent.change(screen.getByLabelText(/^Giriş/), { target: { value: "2027-08-10" } });
    fireEvent.change(screen.getByLabelText(/^Çıkış/), { target: { value: "2027-08-14" } });
    // Müsait tarihlerde Bilgi adımında ek durum satırı yok (yalnız sorun varsa gösterilir)
    expect(screen.queryByText("Tarihler müsait")).toBeNull();
    expect(screen.getByText("Kaydedilmemiş değişiklik")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Ad soyad/), { target: { value: "Ayşe Yılmaz" } });
    fireEvent.change(screen.getByLabelText(/^Telefon/), { target: { value: "+905339998877" } });
    fireEvent.change(screen.getByLabelText(/^Yetişkin/), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText(/^Çocuk/), { target: { value: "1" } });
    expect(screen.queryByLabelText(/^İkinci telefon/)).toBeNull();
    // ülke listeden; Türkiye seçilince 81 il listelenir
    const country = screen.getByLabelText(/^Ülke/) as HTMLSelectElement;
    expect(country.tagName).toBe("SELECT");
    expect((screen.getByLabelText(/^Şehir/) as HTMLSelectElement).disabled).toBe(true);
    fireEvent.change(country, { target: { value: "Türkiye" } });
    const city = screen.getByLabelText(/^Şehir/) as HTMLSelectElement;
    expect(city.tagName).toBe("SELECT");
    expect(city.options.length).toBe(82); // "Seçiniz…" + 81 il
    fireEvent.change(city, { target: { value: "Antalya" } });
    fireEvent.change(screen.getByLabelText(/^Bizim not/), {
      target: { value: "Komisyon %10 konuşuldu" },
    });
    fireEvent.change(screen.getByLabelText(/^Misafir listesi/), {
      target: { value: "Ayşe Yılmaz\n\n  Can Yılmaz " },
    });
    expect(nav.querySelectorAll(".is-done").length).toBe(1);
    // İleri → Fiyatlandırma: fiyat dökümü ve ödeme alanları
    fireEvent.click(screen.getByRole("button", { name: "İleri" }));
    expect(screen.getByRole("heading", { name: "Fiyatlandırma" })).toBeTruthy();
    expect(chosen("Ödeme tercihi")).toBe("Ön ödeme");
    const val = (l: RegExp) => (screen.getByLabelText(l) as HTMLInputElement).value;
    await waitFor(() => expect(val(/^Toplam Tutar(?!.*Hariç)/)).toBe("20.000,00"));
    expect(val(/^Yapılacak ön ödeme/)).toBe("6.000,00");
    expect((screen.getByLabelText(/^Toplam Tutar(?!.*Hariç)/) as HTMLInputElement).readOnly).toBe(
      true,
    );
    expect(screen.queryByLabelText(/^Yapılmış ön ödeme/)).toBeNull(); // yalnız düzenlemede
    expect(screen.queryByText("Rezervasyon anında sabitlendi")).toBeNull(); // TL rezervasyonda döviz şeridi yok
    expect(screen.queryByLabelText(/^Ad soyad/)).toBeNull(); // yalnız seçili adım görünür
    // Geri → Bilgi: veriler korunmuş
    fireEvent.click(screen.getByRole("button", { name: "Geri" }));
    expect((screen.getByLabelText(/^Ad soyad/) as HTMLInputElement).value).toBe("Ayşe Yılmaz");
    expect((screen.getByLabelText(/^Çocuk/) as HTMLInputElement).value).toBe("1");
    expect((screen.getByLabelText(/^Şehir/) as HTMLSelectElement).value).toBe("Antalya");
    // Fiyatlandırma: villada havuz ısıtma ve temizlik yok → havuz kutucuğu ve temizlik alanı yok;
    // kurallar sağlanıyor → kural aşma bölümü yok
    step(/Fiyatlandırma/);
    expect(screen.queryByLabelText("Havuz Isıtma Ücreti")).toBeNull();
    expect(screen.queryByLabelText(/^Temizlik Ücreti$/)).toBeNull();
    expect(screen.queryByLabelText(/kuralı uygulama/)).toBeNull();
    expect(screen.queryByRole("heading", { name: "Konaklama kuralları" })).toBeNull();
    // İndirim (son adım; kayıt burada): dönem indirimi + rezervasyona özel indirim
    step(/İndirim/);
    expect(screen.getByRole("heading", { name: "Rezervasyona özel indirim" })).toBeTruthy();
    expect(chosen("İndirimi kim karşılıyor?")).toBe("İndirim yok");
    // Kayıt yalnız son adımda (Fiyatlandırma)
    expect(screen.queryByRole("button", { name: "İleri" })).toBeNull();
    step(/İndirim/);
    fireEvent.click(screen.getByRole("button", { name: "Rezervasyonu oluştur" }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === "POST" && c.path === "/reservations")).toBe(true),
    );
    expect(calls.find((c) => c.method === "POST" && c.path === "/reservations")?.body).toEqual({
      villaId: VILLA,
      checkIn: "2027-08-10",
      checkOut: "2027-08-14",
      poolHeating: false,
      guestName: "Ayşe Yılmaz",
      phone: "+905339998877",
      phone2: null,
      email: null,
      identityNumber: null,
      country: "Türkiye",
      city: "Antalya",
      address: null,
      guests: 3,
      children: 1,
      guestNames: ["Ayşe Yılmaz", "Can Yılmaz"],
      note: null,
      internalNote: "Komisyon %10 konuşuldu",
      paymentPreference: "prepayment",
      paymentMethodId: null,
      prepaymentAmount: null,
      locale: "tr",
      overrideStayRules: false,
      specialDiscount: { owner: "0.00", company: "0.00" },
    });
  });

  it("Enter/İleri son adım dışında kayıt göndermez, bir sonraki adıma geçer", async () => {
    const calls = mockApi(base());
    renderAt("/rezervasyonlar/yeni");
    await villasLoaded();
    fireEvent.submit(screen.getByLabelText(/^Ad soyad/).closest("form")!);
    expect(screen.getByRole("heading", { name: "Fiyatlandırma" })).toBeTruthy();
    expect(calls.some((c) => c.method === "POST" && c.path === "/reservations")).toBe(false);
  });

  it("dolu tarih ve kural ihlali: Bilgi adımında tek satır, fiyat adımında ayrıntı (tekrarsız)", async () => {
    mockApi(
      base({
        "POST /reservations/quote": {
          body: {
            available: false,
            violations: [{ code: "MIN_NIGHTS", message: "En az 5 gece" }],
            prepayment: snap,
            fullPayment: snap,
            prepaymentRateBp: 3000,
          },
        },
      }),
    );
    renderAt("/rezervasyonlar/yeni");
    await villasLoaded();
    await pickVilla();
    fireEvent.change(screen.getByLabelText(/^Giriş/), { target: { value: "2027-08-10" } });
    fireEvent.change(screen.getByLabelText(/^Çıkış/), { target: { value: "2027-08-12" } });
    expect(await screen.findByText("Tarihler dolu")).toBeTruthy(); // Bilgi adımında tek satır uyarı
    step(/Fiyatlandırma/);
    expect(await screen.findByText("Seçilen tarihler dolu.")).toBeTruthy();
    expect(screen.getByText("En az 5 gece")).toBeTruthy();
    expect(screen.queryByText("Tarihler müsait")).toBeNull();
  });

  it("rezervasyon özel fiyatı yok: Fiyatlandırma adımında özel fiyat bölümü görünmez", async () => {
    mockApi(base());
    renderAt("/rezervasyonlar/yeni");
    await villasLoaded();
    step(/Fiyatlandırma/);
    expect(screen.queryByRole("heading", { name: "Özel fiyat" })).toBeNull();
    expect(screen.queryByLabelText(/^Özel fiyat uygula/)).toBeNull();
  });

  it("sunucu alan hatası: ilgili adıma döner, alan hatası ve adım işareti görünür", async () => {
    mockApi(
      base({
        "POST /reservations": {
          status: 400,
          body: {
            error: {
              code: "VALIDATION_FAILED",
              message: "Misafir bilgileri geçersiz.",
              issues: [{ path: "phone", message: "Telefon uluslararası biçimde olmalı (+90…)" }],
            },
          },
        },
      }),
    );
    renderAt("/rezervasyonlar/yeni");
    await villasLoaded();
    step(/Fiyatlandırma/);
    step(/İndirim/);
    fireEvent.click(screen.getByRole("button", { name: "Rezervasyonu oluştur" }));
    expect(await screen.findByText("Telefon uluslararası biçimde olmalı (+90…)")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Rezervasyon bilgileri" })).toBeTruthy();
    const nav = screen.getByRole("navigation", { name: "Form adımları" });
    expect(within(nav).getByRole("button", { name: /Bilgi.*hata var/ })).toBeTruthy();
  });

  it("kaydedilmemiş değişiklikle sayfadan çıkarken onay sorulur; 'Formda kal' sayfada tutar", async () => {
    mockApi(base({ "GET /reservations": { body: { items: [], total: 0, limit: 25, offset: 0 } } }));
    const router = renderAt("/rezervasyonlar/yeni");
    await villasLoaded();
    fireEvent.change(screen.getByLabelText(/^Ad soyad/), { target: { value: "Deneme" } });
    fireEvent.click(document.querySelector("a.back-link")!);
    const dlg = await screen.findByRole("dialog", { name: "Kaydedilmemiş değişiklikler var" });
    fireEvent.click(within(dlg).getByRole("button", { name: "Formda kal" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(router.state.location.pathname).toBe("/rezervasyonlar/yeni");
    expect((screen.getByLabelText(/^Ad soyad/) as HTMLInputElement).value).toBe("Deneme");
  });

  it("düzenleme: mevcut değerlerle (misafir listesi dahil) açılır; revizyon gönderilir, değişmeyen ödeme alanları gönderilmez", async () => {
    const ID = "11111111-1111-4111-8111-111111111111";
    const calls = mockApi(
      base({
        [`GET /reservations/${ID}`]: {
          body: {
            ...reservation({
              revision: 7,
              guestNames: ["Ayşe Yılmaz", "Ali Yılmaz"],
              phone2: "+905330001122",
              country: "Almanya",
              city: "Köln",
              guests: 4,
              children: 1,
              internalNote: "Eski not",
              identityNumber: "(kayıtlı)",
            }),
            villa: null,
            statusHistory: [],
            ledger: [],
          },
        },
        [`PUT /reservations/${ID}`]: { body: reservation() },
      }),
    );
    renderAt(`/rezervasyonlar/${ID}/duzenle`);
    expect(await screen.findByDisplayValue("Ayşe Yılmaz")).toBeTruthy();
    expect((screen.getByLabelText(/^Misafir listesi/) as HTMLTextAreaElement).value).toBe(
      "Ayşe Yılmaz\nAli Yılmaz",
    );
    expect((screen.getByLabelText(/^Yetişkin/) as HTMLInputElement).value).toBe("3");
    expect((screen.getByLabelText(/^Çocuk/) as HTMLInputElement).value).toBe("1");
    expect((screen.getByLabelText(/^Ülke/) as HTMLSelectElement).value).toBe("Almanya");
    // Türkiye dışı ülkede şehir listeden aranır (listede yoksa yazılır)
    const cityIn = screen.getByRole("combobox", { name: /^Şehir/ }) as HTMLInputElement;
    expect(cityIn.value).toBe("Köln");
    fireEvent.change(cityIn, { target: { value: "hamb" } });
    // Ülke dosyası ilk kez yüklenirken yavaş olabilir: geniş bekleme süresi.
    fireEvent.click(await screen.findByRole("option", { name: "Hamburg" }, { timeout: 5000 }));
    expect(cityIn.value).toBe("Hamburg");
    fireEvent.change(cityIn, { target: { value: "Köln" } }); // serbest yazım da geçerli
    expect(cityIn.value).toBe("Köln");
    expect((screen.getByLabelText(/^Bizim not/) as HTMLTextAreaElement).value).toBe("Eski not");
    // Kayıtlı kimlik gösterilmez: alan boş, soluk "kayıtlı" yazısı; boş bırakılınca null gider (korunur)
    const idIn = screen.getByLabelText(/^TC kimlik/) as HTMLInputElement;
    expect(idIn.value).toBe("");
    expect(idIn.placeholder).toBe("•••••• (kayıtlı)");
    expect(screen.getByText("Değiştirmek için yeni numara yazın.")).toBeTruthy();
    step(/Fiyatlandırma/);
    step(/İndirim/);
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const putBody = calls.find((c) => c.method === "PUT")?.body as Record<string, unknown>;
    // Alınan tutar ve durum değişmedi: gönderilmez. Kayıtlı ön ödeme otomatikle aynı: elle tutar yok.
    expect(putBody).not.toHaveProperty("paidAmount");
    expect(putBody).not.toHaveProperty("status");
    expect(putBody).not.toHaveProperty("repriced");
    expect(putBody).not.toHaveProperty("customPrice");
    expect(putBody).toMatchObject({
      expectedRevision: 7,
      prepaymentAmount: null,
      guestName: "Ayşe Yılmaz",
      villaId: VILLA,
      guestNames: ["Ayşe Yılmaz", "Ali Yılmaz"], // mevcut liste korunur (silinmez)
      phone2: "+905330001122", // formda yok; kayıtlı değer korunur
      guests: 4,
      children: 1,
      country: "Almanya",
      city: "Köln",
      internalNote: "Eski not",
    });
    expect(putBody["identityNumber"]).toBeNull(); // boş = sunucuda kayıtlı numara korunur
  });

  it("listede olmayan eski ülke/şehir değeri '(kayıtlı)' olarak korunur; ülke değişince şehir sıfırlanır", async () => {
    const ID = "11111111-1111-4111-8111-111111111111";
    mockApi(
      base({
        [`GET /reservations/${ID}`]: {
          body: {
            ...reservation({ country: "Turkey", city: "Kas" }),
            villa: null,
            statusHistory: [],
            ledger: [],
          },
        },
      }),
    );
    renderAt(`/rezervasyonlar/${ID}/duzenle`);
    const country = (await screen.findByLabelText(/^Ülke/)) as HTMLSelectElement;
    expect(country.value).toBe("Turkey");
    expect(within(country).getByRole("option", { name: "Turkey (kayıtlı)" })).toBeTruthy();
    fireEvent.change(country, { target: { value: "Türkiye" } });
    expect((screen.getByLabelText(/^Şehir/) as HTMLSelectElement).value).toBe("");
  });

  it("çocuk sayısı sunucu hatası Bilgi adımında, çocuk alanının altında görünür", async () => {
    mockApi(
      base({
        "POST /reservations": {
          status: 400,
          body: {
            error: {
              code: "VALIDATION_FAILED",
              message: "Misafir bilgileri geçersiz.",
              issues: [
                {
                  path: "children",
                  message: "Çocuk sayısı toplam kişiden az olmalı (en az 1 yetişkin)",
                },
              ],
            },
          },
        },
      }),
    );
    renderAt("/rezervasyonlar/yeni");
    await villasLoaded();
    step(/Fiyatlandırma/);
    step(/İndirim/);
    fireEvent.click(screen.getByRole("button", { name: "Rezervasyonu oluştur" }));
    expect(
      await screen.findByText("Çocuk sayısı toplam kişiden az olmalı (en az 1 yetişkin)"),
    ).toBeTruthy();
    expect(screen.getByLabelText(/^Çocuk/).getAttribute("aria-invalid")).toBe("true");
  });

  it("fiyatlandırma: tutar özeti salt okunur; ön ödeme otomatik, elle değiştirilebilir, otomatiğe döner; tamamı", async () => {
    // Ön ödeme = (toplam − temizlik − havuz) × %30, tam TL: (19.500,50 − 1.500,50) × 0,30 = 5.400,00
    const pre = {
      ...snap,
      accommodationTryMinor: 1_800_000, // indirim düşülmüş (sunucu: toplam = konaklama + temizlik + havuz)
      discountAmountTryMinor: 200_000,
      cleaningTryMinor: 150_050,
      totalTryMinor: 1_950_050,
      prepaymentTryMinor: 540_000,
      remainingTryMinor: 1_410_050,
      depositTryMinor: 500_000,
    };
    const full = { ...pre, prepaymentTryMinor: 1_950_050, remainingTryMinor: 0 };
    const calls = mockApi(
      base({
        "POST /reservations/quote": {
          body: {
            available: true,
            violations: [],
            prepayment: pre,
            fullPayment: full,
            prepaymentRateBp: 3000,
          },
        },
        "POST /reservations": { body: reservation() },
      }),
    );
    renderAt("/rezervasyonlar/yeni");
    await villasLoaded();
    await pickVilla();
    fireEvent.change(screen.getByLabelText(/^Giriş/), { target: { value: "2027-08-10" } });
    fireEvent.change(screen.getByLabelText(/^Çıkış/), { target: { value: "2027-08-16" } });
    fireEvent.change(screen.getByLabelText(/^Ad soyad/), { target: { value: "Ayşe Yılmaz" } });
    fireEvent.change(screen.getByLabelText(/^Telefon/), { target: { value: "+905339998877" } });
    step(/Fiyatlandırma/);
    const val = (l: RegExp) => (screen.getByLabelText(l) as HTMLInputElement).value;
    await waitFor(() => expect(val(/^Toplam Tutar(?!.*Hariç)/)).toBe("19.500,50"));
    expect(screen.getByRole("heading", { name: "Tutar özeti" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Ödeme ve tahsilat" })).toBeTruthy();
    expect(screen.queryByLabelText(/^İndirim$/)).toBeNull(); // indirim yalnız İndirim adımında
    step(/İndirim/);
    expect(val(/^Dönem indirimi/)).toBe("2.000,00");
    step(/Fiyatlandırma/);
    expect(val(/^Yapılacak ön ödeme/)).toBe("5.400,00");
    expect(val(/^Yapılacak kapıda ödeme/)).toBe("14.100,50");
    expect(screen.getByText("Konaklamanın %30 kadarı, otomatik.")).toBeTruthy();
    // Eski iki alan ve tavsiye alanları yok
    expect(screen.queryByLabelText(/^Yapılmış/)).toBeNull();
    expect(screen.queryByLabelText(/^Tavsiye Edilen/)).toBeNull();
    expect(val(/^Temizlik Ücreti$/)).toBe("1.500,50");
    expect(screen.queryByLabelText(/^Havuz Isıtma Ücreti$/)).toBeNull(); // havuz ısıtma 0: dökümde yok
    // Dinamik başlıklar: temizlik var → "Toplam Tutar (Temizlik Ücreti Dahil)" / "Konaklama Tutarı (Temizlik Ücreti Hariç)"
    expect(val(/^Toplam Tutar \(Temizlik Ücreti Dahil\)/)).toBe("19.500,50");
    expect(val(/^Konaklama Tutarı \(Temizlik Ücreti Hariç\)/)).toBe("18.000,00");
    expect(val(/^Hasar depozitosu/)).toBe("5.000,00");
    expect(screen.getByText(/Hasar olmadığı takdirde iade edilir/)).toBeTruthy();
    // Kur alanı yok (dövizli rezervasyonda kur yukarıdaki şeritte)
    expect(screen.queryByLabelText(/^Kur$/)).toBeNull();
    for (const l of [/^Toplam Tutar(?!.*Hariç)/, /^Yapılacak kapıda ödeme/]) {
      expect((screen.getByLabelText(l) as HTMLInputElement).readOnly).toBe(true);
    }
    // Elle ön ödeme: kalan yeniden hesaplanır; "Otomatik ön ödemeyi doldur" otomatiğe döndürür
    expect(screen.queryByRole("button", { name: "Otomatik ön ödemeyi doldur" })).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Yapılacak ön ödeme/), { target: { value: "7.000" } });
    expect(val(/^Yapılacak kapıda ödeme/)).toBe("12.500,50");
    fireEvent.click(screen.getByRole("button", { name: "Otomatik ön ödemeyi doldur" }));
    expect(val(/^Yapılacak ön ödeme/)).toBe("5.400,00");
    // Geçersiz elle tutar uyarılır
    fireEvent.change(screen.getByLabelText(/^Yapılacak ön ödeme/), { target: { value: "abc" } });
    expect(screen.getByText("Geçerli bir tutar girin (ör. 1.500,50).")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Yapılacak ön ödeme/), {
      target: { value: "6.250,50" },
    });
    // Tamamı: şimdi ödenecek = toplam (salt okunur), girişte 0
    choose("Ödeme tercihi", "Tamamı");
    expect(val(/^Yapılacak ön ödeme/)).toBe("19.500,50");
    expect((screen.getByLabelText(/^Yapılacak ön ödeme/) as HTMLInputElement).readOnly).toBe(true);
    expect(val(/^Yapılacak kapıda ödeme/)).toBe("0,00");
    // Adımlar arası geçişte tercih ve elle tutar korunur
    step(/Bilgi/);
    step(/Fiyatlandırma/);
    expect(chosen("Ödeme tercihi")).toBe("Tamamı");
    choose("Ödeme tercihi", "Ön ödeme");
    expect(val(/^Yapılacak ön ödeme/)).toBe("6.250,50");
    step(/Fiyatlandırma/);
    step(/İndirim/);
    fireEvent.click(screen.getByRole("button", { name: "Rezervasyonu oluştur" }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === "POST" && c.path === "/reservations")).toBe(true),
    );
    expect(
      calls.find((c) => c.method === "POST" && c.path === "/reservations")?.body,
    ).toMatchObject({
      paymentPreference: "prepayment",
      prepaymentAmount: "6250.50", // elle girilen tutar korunur
    });
  });

  it("fiyatlandırmada havuz ısıtma yalnız villada o tarihlerde sunuluyorsa, temizlik yalnız ücreti varsa görünür", async () => {
    const withExtras = { ...snap, cleaningTryMinor: 150_000, poolHeatingTryMinor: 0 };
    mockApi(
      base({
        "POST /reservations/quote": {
          body: {
            available: true,
            violations: [],
            prepayment: withExtras,
            fullPayment: withExtras,
            prepaymentRateBp: 3000,
            poolHeatingOffered: true,
          },
        },
      }),
    );
    renderAt("/rezervasyonlar/yeni");
    await villasLoaded();
    await pickVilla();
    fireEvent.change(screen.getByLabelText(/^Giriş/), { target: { value: "2027-08-10" } });
    fireEvent.change(screen.getByLabelText(/^Çıkış/), { target: { value: "2027-08-14" } });
    step(/Fiyatlandırma/);
    expect(await screen.findByLabelText("Havuz Isıtma Ücreti")).toBeTruthy();
    expect(screen.getByText("İşaretlenirse ücrete eklenir")).toBeTruthy(); // ₺0,00 yazmaz
    await waitFor(() =>
      expect((screen.getByLabelText(/^Temizlik Ücreti$/) as HTMLInputElement).value).toBe(
        "1.500,00",
      ),
    );
    cleanup();
    // Isıtma bu tarihlerde sunulmuyor, temizlik ücreti var: yalnız temizlik
    mockApi(
      base({
        "POST /reservations/quote": {
          body: {
            available: true,
            violations: [],
            prepayment: withExtras,
            fullPayment: withExtras,
            prepaymentRateBp: 3000,
            poolHeatingOffered: false,
          },
        },
      }),
    );
    renderAt("/rezervasyonlar/yeni");
    await villasLoaded();
    await pickVilla();
    fireEvent.change(screen.getByLabelText(/^Giriş/), { target: { value: "2027-08-10" } });
    fireEvent.change(screen.getByLabelText(/^Çıkış/), { target: { value: "2027-08-14" } });
    step(/Fiyatlandırma/);
    expect(await screen.findByLabelText(/^Temizlik Ücreti$/)).toBeTruthy();
    expect(screen.queryByLabelText("Havuz Isıtma Ücreti")).toBeNull();
  });

  it("konaklama kuralı bozulursa kural aşma kutucuğu görünür ve işaretlenince gönderilir", async () => {
    const calls = mockApi(
      base({
        "POST /reservations/quote": {
          body: {
            available: true,
            violations: [{ code: "MIN_STAY", message: "Bu villada en az 5 gece konaklanır." }],
            prepayment: snap,
            fullPayment: snap,
            prepaymentRateBp: 3000,
          },
        },
        "POST /reservations": { body: reservation() },
      }),
    );
    renderAt("/rezervasyonlar/yeni");
    await villasLoaded();
    await pickVilla();
    fireEvent.change(screen.getByLabelText(/^Giriş/), { target: { value: "2027-08-10" } });
    fireEvent.change(screen.getByLabelText(/^Çıkış/), { target: { value: "2027-08-12" } });
    fireEvent.change(screen.getByLabelText(/^Ad soyad/), { target: { value: "Ayşe Yılmaz" } });
    fireEvent.change(screen.getByLabelText(/^Telefon/), { target: { value: "+905339998877" } });
    // Bilgi adımında tek satırlık uyarı, ayrıntı ve kutucuk Fiyatlandırma'da
    expect(await screen.findByText(/villanın konaklama kuralına uymuyor/)).toBeTruthy();
    step(/Fiyatlandırma/);
    const sec = (await screen.findByRole("heading", { name: "Konaklama kuralları" })).closest(
      "section",
    )!;
    expect(within(sec).getByText("Bu villada en az 5 gece konaklanır.")).toBeTruthy();
    fireEvent.click(within(sec).getByLabelText("Bu rezervasyon için kuralı uygulama"));
    step(/Fiyatlandırma/);
    step(/İndirim/);
    fireEvent.click(screen.getByRole("button", { name: "Rezervasyonu oluştur" }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === "POST" && c.path === "/reservations")).toBe(true),
    );
    expect(
      calls.find((c) => c.method === "POST" && c.path === "/reservations")?.body,
    ).toMatchObject({ overrideStayRules: true });
  });

  it("tutar başlıkları dinamik: havuz ısıtma da varsa 'Temizlik ve Havuz Isıtma Ücreti Dahil / Hariç'; hiçbiri yoksa 'Toplam Tutar' ve 'Konaklama Tutarı'", async () => {
    const pool = {
      ...snap,
      accommodationTryMinor: 1_800_000,
      cleaningTryMinor: 150_000,
      poolHeatingTryMinor: 120_000,
      totalTryMinor: 2_070_000,
    };
    mockApi(
      base({
        "POST /reservations/quote": {
          body: {
            available: true,
            violations: [],
            prepayment: pool,
            fullPayment: pool,
            prepaymentRateBp: 3000,
            poolHeatingOffered: true,
          },
        },
      }),
    );
    renderAt("/rezervasyonlar/yeni");
    await villasLoaded();
    await pickVilla();
    fireEvent.change(screen.getByLabelText(/^Giriş/), { target: { value: "2027-08-10" } });
    fireEvent.change(screen.getByLabelText(/^Çıkış/), { target: { value: "2027-08-14" } });
    step(/Fiyatlandırma/);
    const val = (l: RegExp) => (screen.getByLabelText(l) as HTMLInputElement).value;
    await waitFor(() =>
      expect(val(/^Toplam Tutar \(Temizlik ve Havuz Isıtma Ücreti Dahil\)/)).toBe("20.700,00"),
    );
    expect(val(/^Konaklama Tutarı \(Temizlik ve Havuz Isıtma Ücreti Hariç\)/)).toBe("18.000,00");
    cleanup();
    // Temizlik ve havuz ısıtma yok: düz başlıklar (iki tutar aynı)
    mockApi(base());
    renderAt("/rezervasyonlar/yeni");
    await villasLoaded();
    await pickVilla();
    fireEvent.change(screen.getByLabelText(/^Giriş/), { target: { value: "2027-08-10" } });
    fireEvent.change(screen.getByLabelText(/^Çıkış/), { target: { value: "2027-08-14" } });
    step(/Fiyatlandırma/);
    await waitFor(() => expect(val(/^Toplam Tutar$/)).toBe("20.000,00"));
    expect(val(/^Konaklama Tutarı$/)).toBe("20.000,00");
  });

  it("elle ön ödeme kayıtta gönderilir", async () => {
    const calls = mockApi(base({ "POST /reservations": { body: reservation() } }));
    renderAt("/rezervasyonlar/yeni");
    await villasLoaded();
    await pickVilla();
    fireEvent.change(screen.getByLabelText(/^Giriş/), { target: { value: "2027-08-10" } });
    fireEvent.change(screen.getByLabelText(/^Çıkış/), { target: { value: "2027-08-14" } });
    step(/Fiyatlandırma/);
    await waitFor(() =>
      expect((screen.getByLabelText(/^Yapılacak ön ödeme/) as HTMLInputElement).value).toBe(
        "6.000,00",
      ),
    );
    fireEvent.change(screen.getByLabelText(/^Yapılacak ön ödeme/), {
      target: { value: "8.000,50" },
    });
    step(/Fiyatlandırma/);
    step(/İndirim/);
    fireEvent.click(screen.getByRole("button", { name: "Rezervasyonu oluştur" }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === "POST" && c.path === "/reservations")).toBe(true),
    );
    expect(
      calls.find((c) => c.method === "POST" && c.path === "/reservations")?.body,
    ).toMatchObject({ prepaymentAmount: "8000.50" });
  });

  it("özel indirim: emlak sahibi kapıda ödemeden, firma ön ödemeden düşer; sınır aşımı İndirim adımında engellenir", async () => {
    const calls = mockApi(base({ "POST /reservations": { body: reservation() } }));
    renderAt("/rezervasyonlar/yeni");
    await villasLoaded();
    await pickVilla();
    fireEvent.change(screen.getByLabelText(/^Giriş/), { target: { value: "2027-08-10" } });
    fireEvent.change(screen.getByLabelText(/^Çıkış/), { target: { value: "2027-08-14" } });
    step(/Fiyatlandırma/);
    await waitFor(() =>
      expect((screen.getByLabelText(/^Yapılacak ön ödeme/) as HTMLInputElement).value).toBe(
        "6.000,00",
      ),
    );
    step(/İndirim/);
    const val = (l: RegExp) => (screen.getByLabelText(l) as HTMLInputElement).value;
    expect(screen.queryByLabelText(/^Emlak sahibi indirimi/)).toBeNull();
    choose("İndirimi kim karşılıyor?", "İkisi birlikte");
    fireEvent.change(screen.getByLabelText(/^Emlak sahibi indirimi/), {
      target: { value: "1.000" },
    });
    fireEvent.change(screen.getByLabelText(/^Firma indirimi/), { target: { value: "500" } });
    expect(val(/^Toplam özel indirim/)).toBe("1.500,00");
    // 20.000 toplam, 6.000 ön ödeme, 14.000 kapıda → 18.500 / 5.500 / 13.000
    expect(val(/^Toplam tutar$/)).toBe("18.500,00");
    expect(val(/^Yapılacak ön ödeme$/)).toBe("5.500,00");
    expect(val(/^Yapılacak kapıda ödeme$/)).toBe("13.000,00");
    // Fiyatlandırma adımı da indirimli tutarları gösterir
    step(/Fiyatlandırma/);
    expect(val(/^Toplam Tutar(?!.*Hariç)/)).toBe("18.500,00");
    expect(val(/^Yapılacak ön ödeme/)).toBe("5.500,00");
    // Sınır: firma indirimi ön ödemeyi (6.000) aşamaz
    step(/İndirim/);
    fireEvent.change(screen.getByLabelText(/^Firma indirimi/), { target: { value: "6.000,01" } });
    expect(
      screen.getByText("Firma indirimi en fazla ön ödeme kadar olabilir (6.000,00 TL)"),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Rezervasyonu oluştur" }));
    expect(calls.some((c) => c.method === "POST" && c.path === "/reservations")).toBe(false);
    fireEvent.change(screen.getByLabelText(/^Firma indirimi/), { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: "Rezervasyonu oluştur" }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === "POST" && c.path === "/reservations")).toBe(true),
    );
    expect(
      calls.find((c) => c.method === "POST" && c.path === "/reservations")?.body,
    ).toMatchObject({
      specialDiscount: { owner: "1000.00", company: "500.00" },
      prepaymentAmount: null,
    });
  });

  it("özel indirimli kayıt düzenlenirken indirimsiz tabandan hesaplanır; elle ön ödeme tabana çevrilir", async () => {
    const ID = "11111111-1111-4111-8111-111111111111";
    const calls = mockApi(
      base({
        [`GET /reservations/${ID}`]: {
          body: {
            // Kayıtlı: taban 50.000 toplam / 15.000 ön ödeme; özel indirim emlak 2.000 + firma 1.000
            ...reservation({
              totalTryMinor: 4_700_000,
              prepaymentTryMinor: 1_400_000,
              remainingTryMinor: 3_300_000,
              ownerDiscountTryMinor: 200_000,
              companyDiscountTryMinor: 100_000,
            }),
            autoPrepaymentTryMinor: 1_500_000,
            prepaymentRateBp: 3000,
            villa: null,
            statusHistory: [],
          },
        },
        [`PUT /reservations/${ID}`]: { body: reservation() },
      }),
    );
    renderAt(`/rezervasyonlar/${ID}/duzenle`);
    await screen.findByLabelText(/^Ad soyad/);
    step(/İndirim/);
    const val = (l: RegExp) => (screen.getByLabelText(l) as HTMLInputElement).value;
    expect(chosen("İndirimi kim karşılıyor?")).toBe("İkisi birlikte");
    expect(val(/^Emlak sahibi indirimi/)).toBe("2.000,00");
    expect(val(/^Firma indirimi/)).toBe("1.000,00");
    expect(val(/^Toplam tutar$/)).toBe("47.000,00");
    expect(val(/^Yapılacak ön ödeme$/)).toBe("14.000,00"); // otomatik (elle değil)
    // Elle ön ödeme 12.000 → sunucuya taban 13.000 (12.000 + firma 1.000) gider
    step(/Fiyatlandırma/);
    fireEvent.change(screen.getByLabelText(/^Yapılacak ön ödeme/), {
      target: { value: "12.000" },
    });
    step(/İndirim/);
    expect(val(/^Yapılacak ön ödeme$/)).toBe("12.000,00");
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")?.body).toMatchObject({
      prepaymentAmount: "13000.00",
      specialDiscount: { owner: "2000.00", company: "1000.00" },
    });
  });

  it("düzenleme: kayıtlı tutarlar ve kur korunur; alınan tutar, ödeme durumu ve onay (alınan 0 iken engellenir)", async () => {
    const ID = "11111111-1111-4111-8111-111111111111";
    const calls = mockApi(
      base({
        "GET /me": { body: me([...ALL, "reservations.confirm_payment"]) },
        [`GET /reservations/${ID}`]: {
          body: {
            ...reservation({
              paidTryMinor: 0,
              prepaymentPaidTryMinor: 0,
              quoteCurrency: "EUR",
              exchangeRate: "30.0000",
              accommodationOriginalMinor: 150_000,
              cleaningOriginalMinor: 5_050,
              cleaningCurrency: "EUR",
              payment: { state: "unpaid", balanceMinor: 5_000_000 },
            }),
            villa: null,
            statusHistory: [],
          },
        },
        [`PUT /reservations/${ID}`]: { body: reservation() },
      }),
    );
    renderAt(`/rezervasyonlar/${ID}/duzenle`);
    await screen.findByLabelText(/^Ad soyad/);
    step(/Fiyatlandırma/);
    const val = (l: RegExp) => (screen.getByLabelText(l) as HTMLInputElement).value;
    // Teklif 20.000 TL dönse de tarih/villa değişmediği için kayıtlı 50.000 TL ve kayıtlı kur gösterilir
    await waitFor(() => expect(val(/^Toplam Tutar(?!.*Hariç)/)).toBe("50.000,00"));
    expect(screen.queryByLabelText(/^Kur$/)).toBeNull();
    // Dövizli rezervasyon: rezervasyon anındaki döviz toplamı ve sabitlenen kur
    const fx = screen.getByRole("group", { name: "Rezervasyon anındaki döviz bilgisi" });
    expect(within(fx).getByText("Rezervasyon anında sabitlendi")).toBeTruthy();
    expect(within(fx).getByText("Orijinal Toplam")).toBeTruthy();
    expect(within(fx).getByText("1.500 EUR")).toBeTruthy();
    expect(within(fx).getByText("Orijinal Temizlik")).toBeTruthy();
    expect(within(fx).getByText("50,5 EUR")).toBeTruthy();
    expect(within(fx).getByText("1 EUR = 30,00 TL")).toBeTruthy();
    expect(screen.getByText(/Kayıtlı tutarlar ve kur korunur/)).toBeTruthy();
    expect(val(/^Yapılacak ön ödeme/)).toBe("15.000,00");
    // Tahsilat
    expect(screen.getByRole("heading", { name: "Ödeme ve tahsilat" })).toBeTruthy();
    expect(val(/^Yapılmış ön ödeme/)).toBe("0,00");
    expect(val(/^Yapılmış kapıda ödeme/)).toBe("0,00");
    expect(screen.queryByLabelText(/^Ödeme defteri/)).toBeNull();
    // Onay: alınan tutar 0 iken engellenir
    choose("Durum", "Onaylandı");
    expect(
      screen.getAllByText(
        "Ödeme alınmadan rezervasyon onaylanamaz. Önce 'Yapılmış ön ödeme' ya da 'Yapılmış kapıda ödeme' alanını doldurun.",
      ).length,
    ).toBeGreaterThan(0);
    // Hızlı doldurma: yapılacak ön ödeme ve kalan kapıda ödeme
    fireEvent.click(screen.getByRole("button", { name: "Yapılacak ön ödemeyi doldur" }));
    expect(val(/^Yapılmış ön ödeme/)).toBe("15.000,00");
    fireEvent.click(screen.getByRole("button", { name: "Kalanı doldur" }));
    expect(val(/^Yapılmış kapıda ödeme/)).toBe("35.000,00");
    expect(screen.queryByText("Toplam alınan")).toBeNull();
    step(/Fiyatlandırma/);
    step(/İndirim/);
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const body = calls.find((c) => c.method === "PUT")?.body as Record<string, unknown>;
    expect(body).toMatchObject({
      prepaymentPaid: "15000.00",
      onArrivalPaid: "35000.00",
      status: "confirmed",
      prepaymentAmount: null,
    });
    expect(body).not.toHaveProperty("customPrice");
  });

  it("düzenleme: onay yetkisi yoksa alınan tutar ve durum değiştirilemez", async () => {
    const ID = "11111111-1111-4111-8111-111111111111";
    mockApi(
      base({
        [`GET /reservations/${ID}`]: {
          body: { ...reservation(), villa: null, statusHistory: [] },
        },
      }),
    );
    renderAt(`/rezervasyonlar/${ID}/duzenle`);
    await screen.findByLabelText(/^Ad soyad/);
    step(/Fiyatlandırma/);
    expect((screen.getByLabelText(/^Yapılmış ön ödeme/) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText(/^Yapılmış kapıda ödeme/) as HTMLInputElement).disabled).toBe(
      true,
    );
    expect(
      (
        within(screen.getByRole("group", { name: "Durum" })).getByRole("button", {
          name: "Onaylandı",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(screen.queryByRole("button", { name: "Kalanı doldur" })).toBeNull();
  });

  it("düzenleme: onaylı kayıtta yapılacak ön ödeme salt okunur; iptal edilmiş kayıtta ödeme bölümü yok", async () => {
    const ID = "11111111-1111-4111-8111-111111111111";
    const calls = mockApi(
      base({
        "GET /me": { body: me([...ALL, "reservations.confirm_payment"]) },
        [`GET /reservations/${ID}`]: {
          body: {
            ...reservation({
              status: "confirmed",
              paidTryMinor: 1_500_000,
            }),
            villa: null,
            statusHistory: [],
          },
        },
        [`PUT /reservations/${ID}`]: { body: reservation() },
      }),
    );
    renderAt(`/rezervasyonlar/${ID}/duzenle`);
    await screen.findByLabelText(/^Ad soyad/);
    step(/Fiyatlandırma/);
    expect((screen.getByLabelText(/^Yapılacak ön ödeme/) as HTMLInputElement).readOnly).toBe(true);
    expect(chosen("Durum")).toBe("Onaylandı");
    step(/İndirim/);
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")?.body).not.toHaveProperty("clearCustomPrice");
    cleanup();
    mockApi(
      base({
        [`GET /reservations/${ID}`]: {
          body: { ...reservation({ status: "cancelled" }), villa: null, statusHistory: [] },
        },
      }),
    );
    renderAt(`/rezervasyonlar/${ID}/duzenle`);
    await screen.findByLabelText(/^Ad soyad/);
    step(/Fiyatlandırma/);
    expect(screen.getByText(/ödeme bilgileri gösterilmez/)).toBeTruthy();
    expect(screen.queryByLabelText(/^Alınan tutar/)).toBeNull();
    expect(screen.queryByRole("group", { name: "Ödeme tercihi" })).toBeNull();
  });

  it("düzenlemede her adımdan kaydedilir; villa kapasitesi aşılınca uyarır ama engellemez", async () => {
    const ID = "11111111-1111-4111-8111-111111111111";
    const calls = mockApi(
      base({
        [`GET /reservations/${ID}`]: {
          body: { ...reservation({ guests: 6 }), villa: null, statusHistory: [] },
        },
        [`PUT /reservations/${ID}`]: { body: reservation() },
      }),
    );
    renderAt(`/rezervasyonlar/${ID}/duzenle`);
    await screen.findByLabelText(/^Ad soyad/);
    await villasLoaded();
    expect(screen.queryByText(/Bu villa 6 kişilik/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Bir çocuk artır" }));
    expect(screen.getByText(/Bu villa 6 kişilik, siz 7 kişi/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")?.body).toMatchObject({ guests: 7, children: 1 });
  });
});
