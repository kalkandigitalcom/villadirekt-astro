import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ALL, me, mockApi, renderAt } from "./harness.tsx";

/* T8 — Yönetim ekranlarının yeni düzeni (yalnız taklit API; gerçek kullanıcı/rol/ayar değiştirilmez). */

afterEach(() => cleanup());

const U = (i: number) => `00000000-0000-4000-8000-00000000000${i}`;
const role = { id: U(8), key: "op", name: "Operasyon" };
const user = (i: number, o = {}) => ({
  id: U(i),
  email: `u${i}@x.test`,
  fullName: `Kişi ${i}`,
  isActive: true,
  isSuperAdmin: false,
  totpEnabled: true,
  invitationPending: false,
  lastLoginAt: null,
  roles: [role],
  ...o,
});

describe("kullanıcılar", () => {
  it("durum sekmeleri, özet, avatar ve rol çipleri; sekme API'ye gider", async () => {
    const calls = mockApi({
      "GET /me": { body: me([...ALL, "users.view", "users.create"]) },
      "GET /users": {
        body: [
          user(1, { isSuperAdmin: true }),
          user(2, { invitationPending: true, totpEnabled: false }),
        ],
      },
    });
    renderAt("/kullanicilar");
    expect(await screen.findByText("Kişi 1")).toBeTruthy();
    expect(screen.getByText("Davet bekliyor")).toBeTruthy();
    expect(screen.getByText("Davet bekleyen").closest("div")?.textContent).toContain("1");
    expect(screen.getAllByText("Operasyon").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole("button", { name: "Kullanıcı davet et" })).toBeTruthy();
    const tabs = screen.getByRole("tablist", { name: "Durum" });
    fireEvent.click(within(tabs).getByRole("tab", { name: /^Pasif/ }));
    await waitFor(() => expect(calls.some((c) => c.path.includes("status=inactive"))).toBe(true));
  });

  it("detay: güvenlik listesi ve modüle göre gruplu etkin izinler; kendi hesabında işlem yok", async () => {
    mockApi({
      "GET /me": { body: me([...ALL, "users.view", "users.update", "users.reset_credentials"]) },
      "GET /users/*": {
        body: {
          ...user(2, { totpEnabled: false }),
          createdAt: "2026-01-01T00:00:00Z",
          overrides: [],
          effectivePermissions: ["reservations.view", "reservations.create", "villas.view"],
        },
      },
    });
    renderAt(`/kullanicilar/${U(2)}`);
    expect(await screen.findByText("2FA kurulmadı")).toBeTruthy();
    const groups = screen.getByText("Etkin izinler (3)").closest("section") as HTMLElement;
    expect(within(groups).getByRole("heading", { name: /reservations 2/ })).toBeTruthy();
    expect(within(groups).getByRole("heading", { name: /villas 1/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Şifre sıfırlama gönder" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Düzenle" })).toBeTruthy();
  });
});

describe("davet", () => {
  const invite = (emailed: boolean) => ({
    link: "https://panel.test/davet#gizli-kod",
    expiresAt: "2026-12-27T10:00:00Z",
    emailed,
  });
  const detail = (o: object = {}) => ({
    ...user(2, { invitationPending: true, totpEnabled: false, ...o }),
    createdAt: "2026-01-01T00:00:00Z",
    overrides: [],
    effectivePermissions: [],
  });

  it("bekleyen davet: bağlantı oluşturulur; WhatsApp ve e-posta metni bağlantıyı eksiksiz taşır", async () => {
    const calls = mockApi({
      "GET /me": { body: me([...ALL, "users.view", "users.create", "users.reset_credentials"]) },
      "GET /users/*": { body: detail() },
      "POST /users/*/invite": { body: invite(false) },
    });
    renderAt(`/kullanicilar/${U(2)}`);
    fireEvent.click(await screen.findByRole("button", { name: "Davet bağlantısı oluştur" }));
    expect(((await screen.findByLabelText("Davet bağlantısı")) as HTMLInputElement).value).toBe(
      invite(false).link,
    );
    expect(calls.some((c) => c.path === `/users/${U(2)}/invite`)).toBe(true);
    expect(screen.getByText(/E-posta gönderimi henüz açık değil/)).toBeTruthy();
    const wa = screen.getByRole("link", { name: "WhatsApp ile gönder" }) as HTMLAnchorElement;
    expect(new URL(wa.href).searchParams.get("text")).toContain(invite(false).link);
    const mail = screen.getByRole("link", { name: /Kendi e-postanızla/ }) as HTMLAnchorElement;
    expect(decodeURIComponent(mail.href)).toContain(invite(false).link);
    // Şifresi olmayan hesapta şifre sıfırlama anlamsız.
    expect(screen.queryByRole("button", { name: "Şifre sıfırlama gönder" })).toBeNull();
  });

  it("yeni davet: oluşturunca bağlantı aynı pencerede gösterilir", async () => {
    mockApi({
      "GET /me": { body: me([...ALL, "users.view", "users.create"]) },
      "GET /users": { body: [] },
      "GET /roles": { body: [] },
      "POST /users": { status: 201, body: { ...detail(), invite: invite(true) } },
    });
    renderAt("/kullanicilar");
    fireEvent.click(await screen.findByRole("button", { name: "Kullanıcı davet et" }));
    fireEvent.click(await screen.findByRole("button", { name: "Davet oluştur" }));
    expect(await screen.findByLabelText("Davet bağlantısı")).toBeTruthy();
    expect(screen.getByText(/e-postayla da gönderiliyor/)).toBeTruthy();
  });
});

describe("roller", () => {
  it("rol kartları: sistem/tüm izin rozetleri, sayılar; kullanıcısı olan rol silinemez", async () => {
    mockApi({
      "GET /me": { body: me([...ALL, "roles.view", "roles.update", "roles.delete"]) },
      "GET /roles": {
        body: [
          {
            id: U(7),
            key: "sa",
            name: "Super Admin",
            description: null,
            isSystem: true,
            grantsAll: true,
            permissions: [],
            userCount: 1,
          },
          {
            id: U(8),
            key: "ed",
            name: "Editör",
            description: "İçerik",
            isSystem: false,
            grantsAll: false,
            permissions: ["content.view", "content.update"],
            userCount: 2,
          },
          {
            id: U(9),
            key: "bos",
            name: "Boş",
            description: null,
            isSystem: false,
            grantsAll: false,
            permissions: [],
            userCount: 0,
          },
        ],
      },
    });
    renderAt("/roller");
    expect(await screen.findByText("Editör")).toBeTruthy();
    expect(screen.getByText("Tüm izinler")).toBeTruthy();
    expect(screen.getByRole("button", { name: "İncele" })).toBeTruthy();
    const del = screen.getAllByRole("button", { name: "Sil" }) as HTMLButtonElement[];
    expect(del).toHaveLength(2);
    expect(del[0]?.disabled).toBe(true);
    expect(del[1]?.disabled).toBe(false);
  });
});

describe("denetim", () => {
  const ev = {
    id: "e1",
    createdAt: new Date().toISOString(),
    actorEmail: "a@x.test",
    action: "settings.update",
    entityType: "settings",
    entityId: null,
    entityTitle: null,
    changedFields: ["maxStayNights"],
    before: { maxStayNights: 45 },
    after: { maxStayNights: 60 },
    ip: "203.0.113.1",
  };
  it("gün gruplu liste, ham işlem kodu görünür; hızlı filtre önek gönderir; detay panelde önce/sonra", async () => {
    const calls = mockApi({
      "GET /me": { body: me([...ALL, "audit.view"]) },
      "GET /audit-events": { body: [ev] },
    });
    renderAt("/denetim");
    expect(await screen.findByText("settings.update")).toBeTruthy();
    expect(screen.getByRole("heading", { name: /^Bugün/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Rezervasyon" }));
    await waitFor(() =>
      expect(calls.some((c) => c.path.includes("action=reservation."))).toBe(true),
    );
    fireEvent.click(await screen.findByRole("button", { name: /settings\.update/ }));
    const diff = await screen.findByRole("table");
    expect(within(diff).getByText("maxStayNights")).toBeTruthy();
    expect(within(diff).getByText("45")).toBeTruthy();
    expect(within(diff).getByText("60")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Önce" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Sonra" })).toBeTruthy();
  });
});

describe("ayarlar ve profil", () => {
  it("ayarlar: dikey bölüm menüsü izne göre; ödeme izni yoksa ödeme bölümleri görünmez", async () => {
    mockApi({
      "GET /me": { body: me(["settings.view"]) },
      "GET /settings": {
        body: {
          updatedAt: "2026-11-20T10:00:00.000Z",
          translations: [],
          defaultLocale: "tr",
          multilingualEnabled: false,
          prepaymentPercent: 30,
          maxStayNights: 60,
          orphanGapRuleEnabled: false,
          heroEnabled: false,
          watermarkEnabled: false,
        },
      },
      "GET /settings/locales": {
        body: { defaultLocale: "tr", items: [{ code: "tr", isEnabled: true, sortOrder: 0 }] },
      },
    });
    renderAt("/ayarlar");
    const nav = await screen.findByRole("navigation", { name: "Ayar bölümleri" });
    expect(within(nav).getByRole("tab", { name: /Genel/ }).getAttribute("aria-selected")).toBe(
      "true",
    );
    expect(within(nav).queryByRole("tab", { name: /Ödeme yöntemleri/ })).toBeNull();
    expect(await screen.findByText(/Son kayıt:/)).toBeTruthy();
  });

  it("profil: oturum cihaz adı, uzunluk göstergesi; mevcut oturum kapatılamaz", async () => {
    mockApi({
      "GET /me": { body: me() },
      "GET /me/sessions": {
        body: [
          {
            id: U(1),
            current: true,
            createdAt: "x",
            lastUsedAt: "2026-11-20T10:00:00Z",
            expiresAt: "x",
            ip: "1.1.1.1",
            userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0 Safari/537.36",
          },
          {
            id: U(2),
            current: false,
            createdAt: "x",
            lastUsedAt: "2026-11-19T10:00:00Z",
            expiresAt: "x",
            ip: null,
            userAgent:
              "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Version/18.1 Mobile Safari/604.1",
          },
        ],
      },
    });
    renderAt("/profil");
    expect(await screen.findByText(/Chrome · macOS/)).toBeTruthy();
    expect(screen.getByText(/Safari · iOS/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Kapat" })).toHaveLength(1);
    fireEvent.change(screen.getByLabelText("Yeni şifre"), { target: { value: "kisa" } });
    expect(screen.getByText("8 karakter daha")).toBeTruthy();
    expect(screen.getByText("2 açık oturum")).toBeTruthy();
  });
});
