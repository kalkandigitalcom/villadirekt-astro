import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ContactForm from "../src/islands/ContactForm.tsx";
import OfferRequestForm from "../src/islands/OfferRequestForm.tsx";

/**
 * Faz 8.5 — iletişim ve teklif al formları (jsdom, sahte API): istemci doğrulaması ve odak, sunucu hatalarının
 * alanlara eşlenmesi, çift tıklama, ağ hatasında aynı anahtarla tekrar, başarı ekranı (form kapanır), dil ve KVKK.
 */
type Reply = { status: number; body?: unknown } | "network" | Promise<never>;
let replies: Reply[] = [];
const sent: { url: string; body: Record<string, unknown> }[] = [];

beforeEach(() => {
  sent.length = 0;
  replies = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      sent.push({ url: input, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      const r = replies.shift() ?? { status: 201, body: { id: "x", received: true } };
      if (r === "network") throw new TypeError("network");
      if (r instanceof Promise) return r;
      return new Response(r.body ? JSON.stringify(r.body) : null, { status: r.status });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const privacy = { title: "KVKK Aydınlatma Metni", path: "/tr/kvkk" };
const input = (name: string) => document.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const type = (name: string, value: string) => fireEvent.change(input(name), { target: { value } });
const check = (name: string) => fireEvent.click(input(name));
const submit = (label: RegExp) => fireEvent.click(screen.getByRole("button", { name: label }));

describe("iletişim formu", () => {
  const renderContact = (locale = "tr") =>
    render(<ContactForm locale={locale} privacy={privacy} sourcePage="/tr/iletisim" />);

  it("boş gönderim: zorunlular, e-posta/telefondan biri, KVKK; odak ilk hatalı alanda; istek yok", () => {
    renderContact();
    submit(/Mesajı gönder/);
    expect(sent).toHaveLength(0);
    expect(input("fullName").getAttribute("aria-invalid")).toBe("true");
    expect(input("email").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("E-posta veya telefondan en az birini girin.")).toBeTruthy();
    expect(document.activeElement).toBe(input("fullName"));
    expect(input("privacy").getAttribute("aria-invalid")).toBe("true");
    // telefon girilince "en az biri" uyarısı kalkar
    type("phone", "+90 532 111 22 33");
    expect(screen.queryByText("E-posta veya telefondan en az birini girin.")).toBeNull();
  });

  it("kısa mesaj ve geçersiz e-posta uyarısı; KVKK bağlantısı yeni sekmede", () => {
    renderContact();
    type("fullName", "Ali Can");
    type("email", "ali@");
    type("message", "kısa");
    check("privacy");
    submit(/Mesajı gönder/);
    expect(screen.getByText("Geçerli bir e-posta adresi girin.")).toBeTruthy();
    expect(screen.getByText("Mesajınız en az 10 karakter olmalı.")).toBeTruthy();
    const link = screen.getByRole("link", { name: "KVKK Aydınlatma Metni" });
    expect(link.getAttribute("target")).toBe("_blank");
    expect(sent).toHaveLength(0);
  });

  it("başarı: gövde (dil, KVKK, kaynak sayfa, anahtar), çift tıklamada tek istek, form kapanır", async () => {
    let release: (r: Response) => void = () => undefined;
    replies = [new Promise<never>((res) => (release = res as never))];
    renderContact();
    type("fullName", "Ali Can");
    type("email", "ali@example.com");
    type("message", "Ağustos için bilgi almak istiyorum.");
    check("privacy");
    submit(/Mesajı gönder/);
    fireEvent.click(screen.getByRole("button", { name: /Gönderiliyor/ }));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe("/api/public/v1/contact-messages");
    expect(sent[0]!.body).toMatchObject({
      fullName: "Ali Can",
      email: "ali@example.com",
      phone: null,
      locale: "tr",
      privacyAcknowledged: true,
      sourcePage: "/tr/iletisim",
      website: "",
    });
    expect(sent[0]!.body["requestKey"]).toMatch(/^[0-9a-f-]{36}$/);
    release(new Response(JSON.stringify({ id: "m1", received: true }), { status: 201 }));
    const done = await screen.findByRole("status");
    expect(done.textContent).toContain("Mesajınız alındı");
    expect(done.textContent).toContain("ali@example.com");
    expect(screen.queryByRole("button", { name: /Mesajı gönder/ })).toBeNull();
  });

  it("ağ hatası: anlaşılır uyarı, aynı anahtarla tekrar; 429 ve 409 mesajları", async () => {
    replies = [
      "network",
      { status: 429 },
      { status: 409, body: { error: { message: "Form şu an online alınamıyor." } } },
    ];
    renderContact();
    type("fullName", "Ali Can");
    type("phone", "+90 532 111 22 33");
    type("message", "Ağustos için bilgi almak istiyorum.");
    check("privacy");
    submit(/Mesajı gönder/);
    expect(await screen.findByText(/Gönderilemedi/)).toBeTruthy();
    submit(/Mesajı gönder/);
    expect(await screen.findByText(/Çok sayıda talep/)).toBeTruthy();
    submit(/Mesajı gönder/);
    expect(await screen.findByText("Form şu an online alınamıyor.")).toBeTruthy();
    expect(new Set(sent.map((s) => s.body["requestKey"])).size).toBe(1);
  });

  it("sunucu alan hatası alanın altına; İngilizce arayüz", async () => {
    replies = [
      {
        status: 400,
        body: {
          error: {
            message: "Telefon geçersiz.",
            issues: [{ path: "phone", message: "Telefon uluslararası biçimde olmalı (+90…)" }],
          },
        },
      },
    ];
    renderContact("en");
    type("fullName", "Ali Can");
    type("phone", "05321112233");
    type("message", "I would like some information please.");
    check("privacy");
    submit(/Send message/);
    expect(await screen.findByText("Telefon uluslararası biçimde olmalı (+90…)")).toBeTruthy();
    expect(input("phone").getAttribute("aria-invalid")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(input("phone")));
    expect(sent[0]!.body["locale"]).toBe("en");
  });
});

describe("teklif al formu", () => {
  const renderOffer = (locale = "tr") =>
    render(
      <OfferRequestForm
        locale={locale}
        today="2027-05-01"
        privacy={privacy}
        currency={locale === "tr" ? "TRY" : "EUR"}
        regions={[
          { value: "Kaş", label: "Kaş" },
          { value: "Kalkan", label: "Kalkan" },
        ]}
        types={[{ value: "Muhafazakâr", label: "Muhafazakâr" }]}
        features={[{ value: "Isıtmalı havuz", label: "Isıtmalı havuz" }]}
      />,
    );
  const fillContact = () => {
    type("fullName", "Deniz Yıldız");
    type("phone", "+90 532 111 22 33");
    type("email", "deniz@example.com");
    check("privacy");
  };

  it("e-posta ve KVKK zorunlu; tarihler birlikte; bütçe sırası; kart seçimleri gösterir", () => {
    renderOffer();
    fireEvent.click(screen.getByRole("button", { name: /Tarih seçin/ }));
    const day = (name: RegExp) =>
      fireEvent.click(
        screen.getAllByRole("button", { name }).find((b) => !b.hasAttribute("disabled"))!,
      );
    day(/^10 Mayıs 2027/);
    type("budgetMin", "9.000");
    expect(input("budgetMin").value).toBe("9000");
    type("budgetMax", "100");
    submit(/Teklif talebini gönder/);
    expect(sent).toHaveLength(0);
    expect(screen.getByText("Giriş ve çıkış tarihini birlikte girin.")).toBeTruthy();
    expect(screen.getByText("En fazla değeri en az değerden küçük olamaz.")).toBeTruthy();
    expect(input("email").getAttribute("aria-invalid")).toBe("true");
    expect(input("privacy").getAttribute("aria-invalid")).toBe("true");
    day(/^15 Mayıs 2027/);
    expect(screen.queryByText("Giriş ve çıkış tarihini birlikte girin.")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Kalkan" }));
    const card = screen.getByRole("complementary").textContent ?? "";
    expect(card).toMatch(/10.*15 May/);
    expect(card).toContain("Kalkan");
  });

  it("başarı: tercihler adlarıyla, bütçe tam sayı, boş tarih null; form kapanır ve e-posta adresi gösterilir", async () => {
    renderOffer();
    for (const n of ["Yetişkin sayısını artır", "Çocuk sayısını artır"])
      for (let i = 0; i < 2; i++) fireEvent.click(screen.getByRole("button", { name: n }));
    type("budgetMin", "5000");
    fireEvent.click(screen.getByRole("checkbox", { name: "Kalkan" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Isıtmalı havuz" }));
    type("note", "Deniz manzaralı");
    fillContact();
    submit(/Teklif talebini gönder/);
    await screen.findByRole("status");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe("/api/public/v1/offer-requests");
    expect(sent[0]!.body).toMatchObject({
      fullName: "Deniz Yıldız",
      email: "deniz@example.com",
      startDate: null,
      endDate: null,
      adults: 4,
      children: 2,
      budgetMin: 5000,
      budgetMax: null,
      budgetCurrency: "TRY",
      regionTokens: ["Kalkan"],
      villaTypeTokens: [],
      featureTokens: ["Isıtmalı havuz"],
      note: "Deniz manzaralı",
      privacyAcknowledged: true,
      locale: "tr",
    });
    expect(screen.getByRole("status").textContent).toContain("deniz@example.com");
    expect(screen.queryByRole("button", { name: /Teklif talebini gönder/ })).toBeNull();
  });

  it("İngilizce: varsayılan para birimi EUR, metinler İngilizce", () => {
    renderOffer("en");
    expect(screen.getByRole("button", { name: "Send offer request" })).toBeTruthy();
    expect(input("budgetCurrency").value).toBe("EUR");
  });
});
