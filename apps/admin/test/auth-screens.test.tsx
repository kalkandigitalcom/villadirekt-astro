import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiError, me, mockApi, never, renderAt } from "./harness.tsx";

/*
 * T3 — Oturum dışı ekranların yeni görünümü. Akışlar (istek sırası, gövdeler, yönlendirme) önceki sürümle
 * aynı kalmalı; burada hem yeni düzen hem de korunan davranış denetlenir.
 */

vi.mock("qrcode", () => ({
  default: { toDataURL: async () => "data:image/png;base64,iVBORw0KGgo=" },
}));

const noSession = { "GET /me": apiError(401, "Oturum yok", "UNAUTHENTICATED") };

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

function fillLogin() {
  fireEvent.change(screen.getByLabelText(/^E-posta/), { target: { value: "a@example.test" } });
  fireEvent.change(screen.getByLabelText(/^Şifre/), { target: { value: "cok-gizli-sifre" } });
  fireEvent.click(screen.getByRole("button", { name: "Devam" }));
}

describe("giriş ekranı", () => {
  it("düz metin marka, tema seçici, başlık ve adım göstergesi", async () => {
    mockApi(noSession);
    renderAt("/giris");
    expect(await screen.findByRole("heading", { name: "Tekrar hoş geldiniz" })).toBeTruthy();
    const brand = screen.getByText("KALKAN DIGITAL");
    expect(brand.querySelector("svg, img")).toBeNull();
    expect(screen.getByRole("radiogroup", { name: "Görünüm" })).toBeTruthy();
    const steps = screen.getByRole("list", { name: "Giriş adımları" });
    expect(within(steps).getByText("Şifre").closest("li")?.getAttribute("aria-current")).toBe(
      "step",
    );
    expect(screen.getByRole("link", { name: "Şifremi unuttum" }).getAttribute("href")).toBe(
      "/sifremi-unuttum",
    );
    expect(screen.getByLabelText("Beni hatırla")).toBeTruthy();
  });

  it("sahne dekoratiftir: WebGL yoksa tuval eklenmez, form ve alt bilgi çalışır", async () => {
    mockApi(noSession);
    renderAt("/giris");
    await screen.findByRole("heading", { name: "Tekrar hoş geldiniz" });
    const scene = document.querySelector(".auth-bg");
    expect(scene?.getAttribute("aria-hidden")).toBe("true");
    expect(scene?.querySelector("canvas")).toBeNull();
    expect(screen.getByRole("link", { name: "kalkandigital.com" }).getAttribute("href")).toBe(
      "https://kalkandigital.com",
    );
  });

  it("şifre → doğrulama kodu akışı aynı istekleri gönderir ve panele döner", async () => {
    const calls = mockApi({
      ...noSession,
      "POST /auth/login": { body: { next: "totp" } },
      "POST /auth/totp/verify": { body: { me: me() } },
      "GET /reports/dashboard": never,
    });
    const router = renderAt("/giris");
    await screen.findByRole("heading", { name: "Tekrar hoş geldiniz" });
    fillLogin();
    expect(await screen.findByRole("heading", { name: "İki adımlı doğrulama" })).toBeTruthy();
    expect(calls.find((c) => c.path === "/auth/login")?.body).toEqual({
      email: "a@example.test",
      password: "cok-gizli-sifre",
      rememberMe: false,
    });
    const steps = screen.getByRole("list", { name: "Giriş adımları" });
    expect(within(steps).getByText("Doğrulama").closest("li")?.getAttribute("aria-current")).toBe(
      "step",
    );
    fireEvent.change(screen.getByLabelText(/^Doğrulama kodu/), { target: { value: " 123456 " } });
    fireEvent.click(screen.getByRole("button", { name: "Giriş yap" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    expect(calls.find((c) => c.path === "/auth/totp/verify")?.body).toEqual({ code: "123456" });
  });

  it("kurtarma kodu seçeneği etiketi ve gönderilen alanı değiştirir", async () => {
    const calls = mockApi({
      ...noSession,
      "POST /auth/login": { body: { next: "totp" } },
      "POST /auth/totp/verify": apiError(401, "Kod geçersiz"),
    });
    renderAt("/giris");
    await screen.findByRole("heading", { name: "Tekrar hoş geldiniz" });
    fillLogin();
    await screen.findByLabelText(/^Doğrulama kodu/);
    fireEvent.click(screen.getByRole("button", { name: "Kurtarma kodu kullan" }));
    expect(screen.getByText("Kurtarma kodlarınızdan birini girin.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Kurtarma kodu/), {
      target: { value: "ABCD-EFGH-IJ" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Giriş yap" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(calls.find((c) => c.path === "/auth/totp/verify")?.body).toEqual({
      recoveryCode: "ABCD-EFGH-IJ",
    });
  });

  it("çok fazla denemede (429) açıklayıcı hata gösterir", async () => {
    mockApi({ ...noSession, "POST /auth/login": apiError(429, "Too many") });
    renderAt("/giris");
    await screen.findByRole("heading", { name: "Tekrar hoş geldiniz" });
    fillLogin();
    expect((await screen.findByRole("alert")).textContent).toContain("Çok fazla deneme");
  });

  it("boş form gönderilmez, istek atılmaz", async () => {
    const calls = mockApi(noSession);
    renderAt("/giris");
    await screen.findByRole("heading", { name: "Tekrar hoş geldiniz" });
    fireEvent.click(screen.getByRole("button", { name: "Devam" }));
    expect((await screen.findByRole("alert")).textContent).toBe("E-posta ve şifre girin.");
    expect(calls.some((c) => c.path === "/auth/login")).toBe(false);
  });

  it("2FA kurulumu: QR, elle anahtar, doğrulama ve kurtarma kodları", async () => {
    const calls = mockApi({
      ...noSession,
      "POST /auth/login": { body: { next: "totp_setup" } },
      "POST /auth/totp/setup": { body: { secret: "JBSWY3DPEHPK3PXP", otpauthUri: "otpauth://x" } },
      "POST /auth/totp/enable": {
        body: { me: me(), recoveryCodes: ["AAAA-BBBB-CC", "DDDD-EEEE-FF"] },
      },
    });
    renderAt("/giris");
    await screen.findByRole("heading", { name: "Tekrar hoş geldiniz" });
    fillLogin();
    expect(
      await screen.findByRole("heading", { name: "İki adımlı doğrulamayı kurun" }),
    ).toBeTruthy();
    expect(screen.getByAltText("2FA kurulum QR kodu")).toBeTruthy();
    expect(screen.getByText("JBSWY3DPEHPK3PXP")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Uygulamadaki 6 haneli kod/), {
      target: { value: "654321" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Doğrula ve etkinleştir" }));
    const list = await screen.findByRole("list", { name: "Kurtarma kodları" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(calls.find((c) => c.path === "/auth/totp/enable")?.body).toEqual({ code: "654321" });
    expect(screen.getByRole("button", { name: "Kaydettim, devam et" })).toBeTruthy();
  });
});

describe("şifremi unuttum", () => {
  it("bağlantı ister, hesabın varlığını açıklamayan mesaj gösterir", async () => {
    const calls = mockApi({ ...noSession, "POST /auth/password-reset/request": { status: 204 } });
    renderAt("/sifremi-unuttum");
    expect(await screen.findByRole("heading", { name: "Şifre sıfırlama" })).toBeTruthy();
    expect(screen.getByText("KALKAN DIGITAL")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^E-posta/), { target: { value: "x@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Bağlantı gönder" }));
    expect((await screen.findByRole("status")).textContent).toContain("Bu adres kayıtlıysa");
    expect(calls.find((c) => c.path === "/auth/password-reset/request")?.body).toEqual({
      email: "x@example.test",
    });
    expect(screen.getByRole("link", { name: /Girişe dön/ }).getAttribute("href")).toBe("/giris");
  });
});

describe("davet ve şifre yenileme", () => {
  it("davet: şifreler uyuşmazsa istek atılmaz; uyuşunca token ile kabul edilir", async () => {
    window.history.replaceState(null, "", "/davet#davet-tokeni");
    const calls = mockApi({ ...noSession, "POST /auth/invite/accept": { status: 204 } });
    renderAt("/davet");
    expect(await screen.findByRole("heading", { name: "Hesabınızı oluşturun" })).toBeTruthy();
    const [pw, pw2] = [screen.getByLabelText(/^Yeni şifre \*$/), screen.getByLabelText(/tekrar/)];
    fireEvent.change(pw!, { target: { value: "uzun-bir-sifre-123" } });
    fireEvent.change(pw2!, { target: { value: "baska-sifre-1234" } });
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Şifreler aynı değil.");
    expect(calls.some((c) => c.path === "/auth/invite/accept")).toBe(false);
    fireEvent.change(pw2!, { target: { value: "uzun-bir-sifre-123" } });
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    expect((await screen.findByRole("status")).textContent).toContain("Şifreniz kaydedildi");
    expect(screen.queryByText("Bağlantı geçersiz veya eksik.")).toBeNull();
    expect(calls.find((c) => c.path === "/auth/invite/accept")?.body).toEqual({
      token: "davet-tokeni",
      newPassword: "uzun-bir-sifre-123",
    });
    expect(screen.getByRole("link", { name: "Giriş yap" }).getAttribute("href")).toBe("/giris");
    // Güvenlik: token başarıdan sonra adres satırından silinir.
    expect(window.location.hash).toBe("");
  });

  it("şifre yenileme: başarıdan sonra mesaj görünür, token adresten silinir", async () => {
    window.history.replaceState(null, "", "/sifre-sifirla#yenileme-tokeni");
    const calls = mockApi({ ...noSession, "POST /auth/password-reset/confirm": { status: 204 } });
    renderAt("/sifre-sifirla");
    await screen.findByRole("heading", { name: "Yeni şifre belirleyin" });
    fireEvent.change(screen.getByLabelText(/^Yeni şifre \*$/), {
      target: { value: "uzun-bir-sifre-123" },
    });
    fireEvent.change(screen.getByLabelText(/tekrar/), { target: { value: "uzun-bir-sifre-123" } });
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    expect((await screen.findByRole("status")).textContent).toContain("Şifreniz kaydedildi");
    expect(screen.queryByText("Bağlantı geçersiz veya eksik.")).toBeNull();
    expect(calls.filter((c) => c.path === "/auth/password-reset/confirm")).toHaveLength(1);
    expect(calls.find((c) => c.path === "/auth/password-reset/confirm")?.body).toEqual({
      token: "yenileme-tokeni",
      newPassword: "uzun-bir-sifre-123",
    });
    expect(window.location.hash).toBe("");
    expect(window.location.pathname).toBe("/sifre-sifirla");
  });

  it("şifre yenileme: token yoksa geçersiz bağlantı uyarısı, form yok", async () => {
    mockApi(noSession);
    renderAt("/sifre-sifirla");
    expect(await screen.findByRole("heading", { name: "Yeni şifre belirleyin" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("Bağlantı geçersiz veya eksik.");
    expect(screen.queryByLabelText(/^Yeni şifre/)).toBeNull();
  });

  it("şifre yenileme: sunucu doğrulama hatalarını gösterir", async () => {
    window.history.replaceState(null, "", "/sifre-sifirla#yenileme-tokeni");
    const calls = mockApi({
      ...noSession,
      "POST /auth/password-reset/confirm": apiError(400, "Geçersiz", "VALIDATION", [
        { path: ["newPassword"], message: "Şifre çok kısa." },
      ]),
    });
    renderAt("/sifre-sifirla");
    await screen.findByRole("heading", { name: "Yeni şifre belirleyin" });
    fireEvent.change(screen.getByLabelText(/^Yeni şifre \*$/), { target: { value: "kisa" } });
    fireEvent.change(screen.getByLabelText(/tekrar/), { target: { value: "kisa" } });
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Şifre çok kısa.");
    expect(calls.find((c) => c.path === "/auth/password-reset/confirm")?.body).toEqual({
      token: "yenileme-tokeni",
      newPassword: "kisa",
    });
  });
});
