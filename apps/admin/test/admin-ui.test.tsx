import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { activity } from "../src/features/dashboard/data.ts";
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
  it("kartlar: durum, rol ve kendi hesabı; süzme ve rolde arama; bekleyen davete listeden bağlantı", async () => {
    const calls = mockApi({
      "GET /me": { body: me([...ALL, "users.view", "users.create"]) },
      "GET /users": {
        body: [
          user(1, { isSuperAdmin: true }),
          user(2, { invitationPending: true, totpEnabled: false }),
          user(3, { isActive: false, roles: [{ id: U(7), key: "ed", name: "Editör" }] }),
        ],
      },
      "POST /users/*/invite": {
        body: {
          link: "https://panel.test/davet#x",
          expiresAt: "2027-01-01T10:00:00Z",
          emailed: false,
        },
      },
    });
    renderAt("/kullanicilar");
    const card = async (name: string) =>
      within((await screen.findByRole("link", { name })).closest("li") as HTMLElement);
    expect((await card("Kişi 1")).getByText("Aktif")).toBeTruthy();
    expect((await card("Kişi 1")).getByText("Super Admin")).toBeTruthy();
    expect((await card("Kişi 3")).getByText("Kapalı")).toBeTruthy();
    expect(calls.some((c) => c.path.includes("status=all"))).toBe(true);
    fireEvent.change(screen.getByLabelText("Ara"), { target: { value: "editor" } });
    await waitFor(() => expect(screen.queryByText("Kişi 1")).toBeNull());
    expect(screen.getByText("Kişi 3")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Ara"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /^Davet bekliyor/ }));
    await waitFor(() => expect(screen.queryByText("Kişi 3")).toBeNull());
    fireEvent.click(
      (await card("Kişi 2")).getByRole("button", { name: /Davet bağlantısı gönder/ }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Davet bağlantısı oluştur" }));
    expect(await screen.findByLabelText("Davet bağlantısı")).toBeTruthy();
  });

  it("kişi sayfası: yapabildikleri Türkçe ve bölümlere göre; hesap kapatma onay ister", async () => {
    const calls = mockApi({
      "GET /me": {
        body: me([
          ...ALL,
          "users.view",
          "users.update",
          "users.deactivate",
          "users.reset_credentials",
        ]),
      },
      "GET /users/*": {
        body: {
          ...user(2, { totpEnabled: false }),
          createdAt: "2026-01-01T00:00:00Z",
          overrides: [
            {
              permission: "villas.delete",
              effect: "deny",
              reason: "Yeni başladı",
              expiresAt: null,
              grantedBy: null,
            },
          ],
          effectivePermissions: ["villas.view", "reservations.view", "reservations.create"],
        },
      },
      "POST /users/*/deactivate": { body: {} },
    });
    renderAt(`/kullanicilar/${U(2)}`);
    expect(await screen.findByText("Telefon kodu kurulmadı")).toBeTruthy();
    const can = within(screen.getByRole("region", { name: "Neler yapabilir" }));
    expect(can.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "Villalar",
      "Rezervasyonlar",
    ]);
    expect(can.getByText("Rezervasyon oluşturma")).toBeTruthy();
    expect(screen.getByText(/Kapatıldı:/).textContent).toContain("Villa silme");
    expect(screen.queryByText(/villas\.|reservations\./)).toBeNull();
    expect(screen.getByRole("button", { name: "Şifre sıfırlama gönder" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Düzenle" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hesabı kapat" }));
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    const dlg = await screen.findByRole("dialog", { name: "Hesap kapatılsın mı?" });
    fireEvent.click(within(dlg).getByRole("button", { name: "Hesabı kapat" }));
    await waitFor(() =>
      expect(calls.some((c) => c.path === `/users/${U(2)}/deactivate`)).toBe(true),
    );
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
  const roles = [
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
      key: "on_buro",
      name: "Editör",
      description: "İçerik",
      isSystem: false,
      grantsAll: false,
      permissions: ["content.view", "content.update", "villas.view"],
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
  ];

  it("kartlar bölümleri Türkçe ayırır; Super Admin'e işlem yok, kullanıcısı olan rol silinemez", async () => {
    mockApi({
      "GET /me": { body: me([...ALL, "roles.view", "roles.update", "roles.delete"]) },
      "GET /roles": { body: roles },
    });
    renderAt("/roller");
    const card = within((await screen.findByText("Editör")).closest("li") as HTMLElement);
    expect(card.getByText("Çalıştığı bölümler").parentElement?.textContent).toContain("İçerik");
    expect(card.getByText("Yalnız gördükleri").parentElement?.textContent).toContain("Villalar");
    const sa = within(screen.getByText("Super Admin").closest("li") as HTMLElement);
    expect(sa.queryAllByRole("button")).toHaveLength(0);
    const del = screen.getAllByRole("button", { name: "Sil" }) as HTMLButtonElement[];
    expect(del.map((d) => d.disabled)).toEqual([true, false]);
  });

  it("yeni rol: iç ad kendiliğinden üretilir; hazır düzey ve tek tek seçim; işlem izni görmeyi de açar", async () => {
    const calls = mockApi({
      "GET /me": { body: me([...ALL, "roles.view", "roles.create"]) },
      "GET /roles": { body: roles },
      "POST /roles": { status: 201, body: {} },
    });
    renderAt("/roller");
    fireEvent.click(await screen.findByRole("button", { name: "Yeni rol" }));
    const dlg = within(await screen.findByRole("dialog", { name: "Yeni rol" }));
    fireEvent.change(dlg.getByLabelText("Rolün adı"), { target: { value: "Ön Büro" } });
    const mod = (name: string) => within(dlg.getByRole("region", { name }));
    fireEvent.click(mod("Rezervasyonlar").getByRole("button", { name: "Yalnız görür" }));
    fireEvent.click(mod("Misafir yorumları").getByRole("button", { name: "Hepsi" }));
    const villas = mod("Villalar");
    fireEvent.click(villas.getByRole("button", { name: "Villalar: tek tek seç" }));
    fireEvent.click(villas.getByLabelText("Villa düzenleme"));
    expect((villas.getByLabelText("Villaları görme") as HTMLInputElement).checked).toBe(true);
    expect(villas.getByText("2/5 seçili")).toBeTruthy();
    fireEvent.click(dlg.getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    const body = calls.find((c) => c.method === "POST")?.body as {
      key: string;
      name: string;
      permissions: string[];
    };
    expect(body).toMatchObject({ key: "on_buro_2", name: "Ön Büro" });
    expect([...body.permissions].sort()).toEqual([
      "reservations.view",
      "reviews.approve",
      "reviews.delete",
      "reviews.view",
      "villas.update",
      "villas.view",
    ]);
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
  it("okunur liste: kişi adı, peş peşe aynı işlem tek satır; süzgeçler API'ye gider; ayrıntı Türkçe", async () => {
    const photo = (n: number) => ({
      ...ev,
      id: `f${n}`,
      action: "villa.image.added",
      entityType: "villas",
      entityId: U(5),
      entityTitle: "Deniz Villa",
      changedFields: null,
      before: null,
      after: null,
    });
    const calls = mockApi({
      "GET /me": { body: me([...ALL, "audit.view"]) },
      "GET /audit-events": {
        body: [
          {
            ...ev,
            actorName: "Ayşe",
            before: { maxStayNights: 45, zzz: 1 },
            after: { maxStayNights: 60, zzz: 2 },
          },
          photo(1),
          photo(2),
          photo(3),
        ],
      },
      "GET /audit-events/actors": { body: [{ id: U(1), name: "Ayşe" }] },
    });
    renderAt("/denetim");
    expect(await screen.findByText("Ayarlar değişti")).toBeTruthy();
    expect(screen.getByRole("heading", { name: /^Bugün/ })).toBeTruthy();
    expect(screen.queryByText("settings.update")).toBeNull();
    expect(screen.getAllByText("Villaya fotoğraf eklendi")).toHaveLength(1);
    expect(screen.getByText("3 kez")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Kullanıcı ve yetki" }));
    await waitFor(() =>
      expect(calls.some((c) => decodeURIComponent(c.path).includes("action=user.,authz."))).toBe(
        true,
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Yalnız silinenler" }));
    await waitFor(() => expect(calls.some((c) => c.path.includes("deleted=1"))).toBe(true));
    fireEvent.click(await screen.findByRole("button", { name: /Ayarlar değişti/ }));
    const row = (await screen.findByText("En uzun konaklama (gece)")).closest("li") as HTMLElement;
    expect(row.textContent).toContain("45");
    expect(row.textContent).toContain("60");
    // Adı bilinmeyen alan gizlenmez, sayısı söylenir; ham kayıt ayrıca durur.
    expect(screen.getByText("Ayrıca 1 teknik alan değişti.")).toBeTruthy();
    expect(screen.getByText("Teknik kayıt")).toBeTruthy();
  });

  it("sunucunun yazdığı her işlemin Türkçe adı var", () => {
    const dir = join(import.meta.dirname, "../../api/src");
    const files = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) =>
      f.endsWith(".ts"),
    );
    const found = new Set<string>();
    for (const f of files)
      for (const m of readFileSync(join(dir, f), "utf8").matchAll(
        /action:[^,;]*?((?:"[a-z_]+(?:\.[a-z_]+)+"[^",;]*)+),/g,
      ))
        for (const a of m[1]!.matchAll(/"([a-z_]+(?:\.[a-z_]+)+)"/g)) found.add(a[1]!);
    expect(found.size).toBeGreaterThan(80);
    expect([...found].filter((a) => activity({ ...ev, action: a }).label === a)).toEqual([]);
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
    expect(
      within(nav)
        .getByRole("tab", { name: /Site bilgileri/ })
        .getAttribute("aria-selected"),
    ).toBe("true");
    expect(within(nav).queryByRole("tab", { name: /Ödeme yöntemleri/ })).toBeNull();
    expect(await screen.findByText(/Son kayıt:/)).toBeTruthy();
  });

  it("profil: oturum cihaz adı, uzunluk göstergesi; mevcut oturum kapatılamaz", async () => {
    const calls = mockApi({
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
      "DELETE /me/sessions/*": { status: 204, body: null },
    });
    renderAt("/profil");
    expect(await screen.findByText("Mac, Chrome")).toBeTruthy();
    expect(screen.getByText("Şu an bu cihazdasınız")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Yeni şifre"), { target: { value: "kisa" } });
    expect(screen.getByText("8 karakter daha")).toBeTruthy();
    // Çıkış yaptırma: önce sorar, yalnız öteki oturumu kapatır
    expect(screen.queryByRole("button", { name: "Mac, Chrome: çıkış yaptır" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "iPhone, Safari: çıkış yaptır" }));
    const ask = await screen.findByRole("dialog", {
      name: "iPhone, Safari cihazından çıkış yapılsın mı?",
    });
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(within(ask).getByRole("button", { name: "Çıkış yaptır" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "DELETE")).toHaveLength(1));
  });

  it("profil: kurtarma kodları yalnız 6 haneli kodla alınır ve bir kez gösterilir", async () => {
    const calls = mockApi({
      "GET /me": { body: me() },
      "GET /me/sessions": { body: [] },
      "POST /me/recovery-codes": { body: { recoveryCodes: ["aaaa-1111", "bbbb-2222"] } },
    });
    renderAt("/profil");
    fireEvent.click(await screen.findByRole("button", { name: "Yeni kurtarma kodu al" }));
    const submit = screen.getByRole("button", {
      name: "Yeni kodları oluştur",
    }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Telefonunuzdaki 6 haneli kod"), {
      target: { value: "123 456" },
    });
    fireEvent.click(submit);
    const list = await screen.findByRole("list", { name: "Kurtarma kodları" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ code: "123456" });
    fireEvent.click(screen.getByRole("button", { name: "Kaydettim, kapat" }));
    expect(screen.queryByText("aaaa-1111")).toBeNull();
  });
});
