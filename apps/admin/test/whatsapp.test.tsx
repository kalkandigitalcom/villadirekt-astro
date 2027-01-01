import type { WhatsappRequestRow } from "@villa/contracts";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ALL, me, mockApi, renderAt } from "./harness.tsx";

/* WhatsApp kapatmaları: mesaj ve okunan tarih yan yana, onay, toplu onay, tarih düzeltme, grup eşleştirme, kilit. */

const V = "11111111-1111-4111-8111-111111111111";
const row = (id: string, x: Partial<WhatsappRequestRow> = {}): WhatsappRequestRow => ({
  id,
  villaId: V,
  villaTitle: "Villa Mavi",
  groupName: "Villa Mavi doluluk",
  sender: "Deneme Turizm",
  body: "5-10 temmuz kapatalım",
  sentAt: "2027-01-01T10:00:00.000Z",
  kind: "close",
  status: "pending",
  firstNight: "2027-07-05",
  checkOut: "2027-07-10",
  nights: 5,
  sure: true,
  calendar: "free",
  canUndo: false,
  pasted: false,
  decidedAt: null,
  decidedBy: null,
  ...x,
});
const setup = {
  messages: 3,
  devices: [
    {
      id: "d1",
      name: "Ofis",
      kind: "mac",
      lastSeenAt: new Date(Date.now() - 2 * 3_600_000),
      online: false,
    },
  ],
  groups: [
    { id: "g1", name: "Mavi grup", villaId: null, villaTitle: null, suggestedVillaId: V },
    { id: "g2", name: "Aile", villaId: null, villaTitle: null, suggestedVillaId: null },
  ],
};
const PERMS = [...ALL, "availability.create", "availability.update", "availability.delete"];
const routes = (items: WhatsappRequestRow[], extra = {}) => ({
  "GET /me": { body: me(PERMS) },
  "GET /villas/options": { body: { items: [{ id: V, realTitle: "Villa Mavi", title: null }] } },
  "GET /whatsapp/setup": { body: setup },
  "GET /whatsapp/requests": {
    body: { items, total: items.length, counts: { pending: items.length, done: 0, ignored: 0 } },
  },
  ...extra,
});
const rows = () => within(screen.getByRole("list", { name: "Mesajlar" })).getAllByRole("listitem");

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("WhatsApp kapatmaları", () => {
  it("mesaj ve tarih yan yana; onay o tarihi gönderir; sessiz cihaz uyarılır", async () => {
    const calls = mockApi(
      routes([row("a")], { "POST /whatsapp/requests/a/apply": { body: { ok: true } } }),
    );
    renderAt("/whatsapp-kapatmalari");
    await screen.findByRole("list", { name: "Mesajlar" });
    expect(within(rows()[0]!).getByText("5-10 temmuz kapatalım")).toBeTruthy();
    expect(screen.getByText("5 – 10 Temmuz 2027")).toBeTruthy();
    expect(screen.getByText(/5 gece, .* çıkış günü/)).toBeTruthy();
    expect(await screen.findByText(/son ses 2 saat önce geldi, açık olduğuna bakın/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Takvimi kapat/ }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "POST")?.body).toEqual({
        action: "close",
        firstNight: "2027-07-05",
        checkOut: "2027-07-10",
      }),
    );
  });

  it("toplu onaya yalnız tarihi açık kapatmalar girer; çakışan ve belirsiz tek tıkla kapanmaz", async () => {
    const calls = mockApi(
      routes(
        [
          row("a"),
          row("b"),
          row("c", { calendar: "reservation" }),
          row("d", { kind: "unclear", firstNight: null, checkOut: null, nights: null }),
          row("e", { kind: "open", calendar: "closed" }),
          row("f", { kind: "option" }),
          row("g", { sure: false }),
        ],
        { "POST /whatsapp/requests/apply-all": { body: { applied: 1, left: 1 } } },
      ),
    );
    renderAt("/whatsapp-kapatmalari");
    fireEvent.click(await screen.findByRole("button", { name: "Tarihi açık 2 kapatmayı onayla" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "POST")?.body).toEqual({ ids: ["a", "b"] }),
    );
    expect(await screen.findByText(/1 tanesi çakıştığı için bekliyor/)).toBeTruthy();
    for (const i of [2, 3])
      expect(within(rows()[i]!).queryByRole("button", { name: /Takvimi kapat/ })).toBeNull();
    // Açma tek tıkla olmaz, önce pencere
    fireEvent.click(within(rows()[4]!).getByRole("button", { name: /Yeniden aç/ }));
    expect(
      within(await screen.findByRole("dialog")).getByText(/hemen rezervasyon yapabilir/),
    ).toBeTruthy();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it("yapıştırılan silinir, gruptan gelen silinemez; zaten kapalıysa öyle yazar", async () => {
    const calls = mockApi(
      routes([row("a", { pasted: true, status: "applied" }), row("b", { status: "dismissed" })], {
        "DELETE /whatsapp/requests/a": { status: 204 },
      }),
    );
    renderAt("/whatsapp-kapatmalari");
    expect(await screen.findByText(/Zaten kapalıydı, takvim değişmedi/)).toBeTruthy();
    expect(within(rows()[1]!).queryByRole("button", { name: /^Sil/ })).toBeNull();
    fireEvent.click(within(rows()[0]!).getByRole("button", { name: /^Sil/ }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Sil" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
  });

  it("grup önerilen villayla bağlanır; anahtar bir kez gösterilir", async () => {
    const calls = mockApi(
      routes([], {
        "PUT /whatsapp/groups/g1": { body: { ok: true } },
        "POST /whatsapp/devices": { status: 201, body: { id: "d2", name: "x", token: "vwa_abc" } },
      }),
    );
    renderAt("/whatsapp-kapatmalari?bolum=baglanti");
    fireEvent.click(await screen.findByRole("button", { name: /Villa Mavi ile bağla/ }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ villaId: V }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Telefon ekle" }));
    fireEvent.click(await screen.findByRole("button", { name: "Anahtar oluştur" }));
    expect(await screen.findByText("vwa_abc")).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({ kind: "phone" });
    expect(
      screen.getByRole("link", { name: "Android programını indirin" }).getAttribute("href"),
    ).toBe("/takvim-baglantisi.apk");
  });

  it("açıklama gizlenince gizli kalır, yeniden açılabilir", async () => {
    mockApi(routes([row("a")]));
    renderAt("/whatsapp-kapatmalari");
    fireEvent.click(await screen.findByRole("button", { name: "Anladım, gizle" }));
    expect(screen.queryByText("Takvimi tek tek kapatmayın")).toBeNull();
    cleanup();
    mockApi(routes([row("a")]));
    renderAt("/whatsapp-kapatmalari");
    fireEvent.click(await screen.findByRole("button", { name: "Nasıl çalışır?" }));
    expect(screen.getByText("Kullanırken bilmeniz gerekenler")).toBeTruthy();
  });

  it("panele dönülünce yeni mesaj sayfa yenilenmeden gelir", async () => {
    const calls = mockApi(routes([row("a")]));
    renderAt("/whatsapp-kapatmalari");
    await screen.findByRole("list", { name: "Mesajlar" });
    const n = () => calls.filter((c) => c.path.startsWith("/whatsapp/requests")).length;
    const before = n();
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(n()).toBeGreaterThan(before));
  });

  it("cihaz yokken gruplar ve mesajlar onayla silinir", async () => {
    const calls = mockApi(
      routes([], {
        "GET /whatsapp/setup": { body: { ...setup, devices: [] } },
        "DELETE /whatsapp/data": { status: 204 },
      }),
    );
    renderAt("/whatsapp-kapatmalari?bolum=baglanti");
    fireEvent.click(await screen.findByRole("button", { name: "Grupları ve mesajları sil" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText(/kapalı kalır/)).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Sil" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
  });

  it("açıkken menüde açık kilit durur", async () => {
    mockApi(routes([]));
    renderAt("/whatsapp-kapatmalari");
    const link = await screen.findByRole("link", { name: "WhatsApp Kapatmaları" });
    expect(link.querySelector(".nav-lock.is-open")).toBeTruthy();
  });

  it("kilitliyken menüde kilit işaretiyle durur, sayfa tanıtımı gösterir ve istek atmaz", async () => {
    const calls = mockApi(
      routes([], {
        "GET /me": {
          body: {
            ...me(PERMS),
            whatsappCalendar: { allowed: false, enabled: false, whatsapp: null },
          },
        },
      }),
    );
    renderAt("/whatsapp-kapatmalari");
    fireEvent.click(await screen.findByRole("button", { name: "Nasıl açtırırım?" }));
    expect(screen.getByText("Bu özellik ücretlidir")).toBeTruthy();
    expect(screen.queryByText("Kullanırken bilmeniz gerekenler")).toBeNull();
    expect(
      screen.getByRole("link", { name: /WhatsApp Kapatmaları.*kilitli, ücretli özellik/ }),
    ).toBeTruthy();
    expect(calls.some((c) => c.path.startsWith("/whatsapp"))).toBe(false);
  });
});
