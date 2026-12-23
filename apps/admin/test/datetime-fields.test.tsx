import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DateTimeField } from "../src/components/date-picker.tsx";
import { longTr } from "../src/lib/dates.ts";
import { me, mockApi, renderAt } from "./harness.tsx";

/*
 * Tarih + saat alanları: saat girilmeden değer üretilmez (varsayılan 00:00 yok), alan tamamlanmamış
 * sayılır ve API'ye istek gitmez. Saat girilince gönderilen değer eski datetime-local hesabıyla aynıdır.
 * Alanlar ayrı ayrı: blog yayın tarihi, özel izin bitişi. Yalnız taklit API.
 */

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-22T09:00:00Z"));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const day = (iso: string) => screen.getByRole("button", { name: new RegExp(`^${longTr(iso)}`) });

describe("DateTimeField — tamamlanmamış alan", () => {
  it("tarih seçilip saat girilmezse '' iletir, tamamlanmamış bildirir ve hata gösterir; saat girilince değer", () => {
    const change = vi.fn();
    const inc = vi.fn();
    function T() {
      const [v, setV] = useState("");
      return (
        <DateTimeField
          label="Bitiş"
          value={v}
          onChange={(x) => (setV(x), change(x))}
          onIncomplete={inc}
        />
      );
    }
    render(<T />);
    const time = screen.getByLabelText("Bitiş — saat") as HTMLInputElement;
    expect(time.disabled).toBe(true); // tarih yokken saat kapalı
    // takvimden tarih seç
    fireEvent.click(screen.getByRole("button", { name: /Takvimi aç — Bitiş/ }));
    fireEvent.click(day("2026-12-05"));
    fireEvent.click(screen.getByRole("button", { name: "Onayla" }));
    expect(change).not.toHaveBeenCalled(); // "" zaten "" → değer üretilmedi, 00:00 yok
    expect(inc).toHaveBeenLastCalledWith(true);
    expect(
      (
        screen.getByLabelText(/^Bitiş/, {
          selector: "input[type=text][placeholder='GG.AA.YYYY']",
        }) as HTMLInputElement
      ).value,
    ).toBe("05.12.2026");
    expect(time.value).toBe("");
    expect(time.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Saat girilmedi; tarih ve saat birlikte gerekli.")).toBeTruthy();
    // geçersiz saat de tamamlanmamış
    fireEvent.change(time, { target: { value: "25:10" } });
    expect(change).not.toHaveBeenCalled();
    expect(screen.getByText(/Saat geçersiz/)).toBeTruthy();
    fireEvent.change(time, { target: { value: "17:00" } });
    expect(change).toHaveBeenLastCalledWith("2026-12-05T17:00");
    expect(inc).toHaveBeenLastCalledWith(false);
    // saat silinirse yine tamamlanmamış ve değer ""
    fireEvent.change(time, { target: { value: "" } });
    expect(change).toHaveBeenLastCalledWith("");
    expect(inc).toHaveBeenLastCalledWith(true);
    // tarih temizlenirse alan boş = tamamlanmış (isteğe bağlı alan)
    fireEvent.change(
      screen.getByLabelText(/^Bitiş/, { selector: "input[placeholder='GG.AA.YYYY']" }),
      { target: { value: "" } },
    );
    expect(inc).toHaveBeenLastCalledWith(false);
  });
});

describe("1) blog yayın tarihi", () => {
  const locales = {
    "GET /settings/locales": {
      body: { defaultLocale: "tr", items: [{ code: "tr", isEnabled: true, sortOrder: 0 }] },
    },
  };
  it("tarih var saat yok → Kaydet kapalı, uyarı, istek yok; saat girilince publishedAt = eski hesap; boş bırakılırsa null", async () => {
    const calls = mockApi({
      "GET /me": {
        body: me(["content.view", "content.create", "content.update", "content.publish"]),
      },
      ...locales,
      "GET /blog/categories": { body: { items: [] } },
      "POST /blog/posts": { status: 201, body: { id: "b1", updatedAt: "2026-11-22T09:00:00Z" } },
    });
    renderAt("/icerik/blog/yeni");
    fireEvent.change(await screen.findByLabelText(/^Başlık/), {
      target: { value: "Deneme yazısı" },
    });
    const save = () => screen.getByRole("button", { name: "Kaydet" }) as HTMLButtonElement;
    await waitFor(() => expect(save().disabled).toBe(false));
    const dateInput = screen.getByLabelText(/^Yayın tarihi/, {
      selector: "input[placeholder='GG.AA.YYYY']",
    });
    fireEvent.change(dateInput, { target: { value: "01.12.2026" } });
    expect(save().disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toMatch(/Saat girilmedi/);
    expect(screen.getByText(/Yayın tarihi için saat girilmedi/)).toBeTruthy();
    fireEvent.click(save());
    expect(calls.some((c) => c.method === "POST" && c.path === "/blog/posts")).toBe(false);
    fireEvent.change(screen.getByLabelText("Yayın tarihi — saat"), { target: { value: "10:30" } });
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    await waitFor(() =>
      expect(calls.some((c) => c.method === "POST" && c.path === "/blog/posts")).toBe(true),
    );
    const body = calls.find((c) => c.method === "POST" && c.path === "/blog/posts")?.body as {
      publishedAt: string | null;
    };
    expect(body.publishedAt).toBe(new Date("2026-12-01T10:30").toISOString());
  });

  it("yayın tarihi boşsa (isteğe bağlı) publishedAt null gönderilir — eski davranış", async () => {
    const calls = mockApi({
      "GET /me": {
        body: me(["content.view", "content.create", "content.update", "content.publish"]),
      },
      ...locales,
      "GET /blog/categories": { body: { items: [] } },
      "POST /blog/posts": { status: 201, body: { id: "b1", updatedAt: "2026-11-22T09:00:00Z" } },
    });
    renderAt("/icerik/blog/yeni");
    fireEvent.change(await screen.findByLabelText(/^Başlık/), { target: { value: "Deneme" } });
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "Kaydet" }) as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === "POST" && c.path === "/blog/posts")).toBe(true),
    );
    expect(
      (calls.find((c) => c.path === "/blog/posts")?.body as { publishedAt: unknown }).publishedAt,
    ).toBeNull();
  });
});

describe("2) özel izin bitişi", () => {
  const UID = "00000000-0000-4000-8000-000000000002";
  const user = {
    id: UID,
    email: "u@x.test",
    fullName: "Kişi",
    isActive: true,
    isSuperAdmin: false,
    totpEnabled: true,
    invitationPending: false,
    lastLoginAt: null,
    roles: [],
    createdAt: "2026-01-01T00:00:00Z",
    overrides: [],
    effectivePermissions: [],
  };
  const base = () => ({
    "GET /me": { body: me(["users.view", "users.manage_permissions"]) },
    [`GET /users/${UID}`]: { body: user },
    "GET /permissions": {
      body: [
        { key: "finance.view", module: "finance", description: "Finans raporu", critical: true },
      ],
    },
    [`PUT /users/${UID}/overrides/finance.view`]: { body: {} },
  });
  const open = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Ekle" }));
    const dlg = await screen.findByRole("dialog", { name: "Özel izin" });
    fireEvent.change(await within(dlg).findByLabelText("İzin"), {
      target: { value: "finance.view" },
    });
    fireEvent.change(within(dlg).getByLabelText("Gerekçe"), {
      target: { value: "Ay sonu kapanışı" },
    });
    return dlg;
  };
  it("tarih girilip saat girilmezse Kaydet kapalı ve istek yok; saat girilince expiresAt = eski hesap", async () => {
    const calls = mockApi(base());
    renderAt(`/kullanicilar/${UID}`);
    const dlg = await open();
    const kaydet = within(dlg).getByRole("button", { name: "Kaydet" }) as HTMLButtonElement;
    expect(kaydet.disabled).toBe(false);
    fireEvent.click(within(dlg).getByRole("button", { name: /Takvimi aç — Bitiş/ }));
    fireEvent.click(day("2026-12-05"));
    fireEvent.click(screen.getByRole("button", { name: "Onayla" }));
    expect(kaydet.disabled).toBe(true);
    fireEvent.click(kaydet);
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    fireEvent.change(within(dlg).getByLabelText("Bitiş (isteğe bağlı) — saat"), {
      target: { value: "17:00" },
    });
    expect(kaydet.disabled).toBe(false);
    fireEvent.click(kaydet);
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({
      effect: "grant",
      reason: "Ay sonu kapanışı",
      expiresAt: new Date("2026-12-05T17:00").toISOString(),
    });
  });

  it("bitiş boş bırakılırsa (isteğe bağlı) expiresAt null — eski davranış", async () => {
    const calls = mockApi(base());
    renderAt(`/kullanicilar/${UID}`);
    const dlg = await open();
    fireEvent.click(within(dlg).getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(
      (calls.find((c) => c.method === "PUT")?.body as { expiresAt: unknown }).expiresAt,
    ).toBeNull();
  });
});
