import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { me, mockApi, renderAt } from "./harness.tsx";

/** SSS ekranı: liste, sıralama, yetkiye göre arayüz, kayıt gövdesi. */
const locales = {
  "GET /settings/locales": {
    body: {
      defaultLocale: "tr",
      items: [
        { code: "tr", isEnabled: true, sortOrder: 0 },
        { code: "en", isEnabled: true, sortOrder: 1 },
      ],
    },
  },
};
const row = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  isActive: true,
  question: `Soru ${n}?`,
  answer: `Cevap ${n}.`,
  locales: ["tr", "en"],
  updatedAt: "2026-12-01T10:00:00.000Z",
  ...extra,
});

describe("SSS ekranı", () => {
  it("liste sırayla gösterilir; eksik çeviri ve taslak işaretlenir; ↓ tam yeni sırayı gönderir", async () => {
    const calls = mockApi({
      "GET /me": { body: me() },
      ...locales,
      "GET /faqs": {
        body: {
          max: 100,
          items: [row(1), row(2, { isActive: false, locales: ["tr"] }), row(3)],
        },
      },
      "PUT /faqs/order": { body: { ok: true } },
    });
    renderAt("/icerik/sss");
    expect(await screen.findByText("Soru 1?")).toBeTruthy();
    const items = screen.getAllByRole("listitem").filter((li) => li.className.includes("fq-row"));
    expect(items.map((li) => within(li).getByText(/^Soru \d\?$/).textContent)).toEqual([
      "Soru 1?",
      "Soru 2?",
      "Soru 3?",
    ]);
    expect(within(items[1]!).getByRole("button", { name: "Yayına al" })).toBeTruthy();
    expect(within(items[1]!).getByText("İngilizce yok")).toBeTruthy();
    expect(
      (within(items[0]!).getByRole("button", { name: "Yukarı taşı" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(within(items[0]!).getByRole("button", { name: "Aşağı taşı" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({
      ids: [row(2).id, row(1).id, row(3).id],
    });
  });

  it("listeden yayına alınır, geri alınır; arama cevapta da bulur ve sıralamayı kapatır; silme onay ister", async () => {
    const calls = mockApi({
      "GET /me": { body: me() },
      ...locales,
      "GET /faqs": { body: { max: 100, items: [row(1), row(2, { isActive: false })] } },
      "POST /faqs/*/publish": { body: { ok: true } },
      "DELETE /faqs/*": { status: 204, body: null },
    });
    renderAt("/icerik/sss");
    fireEvent.click(await screen.findByRole("button", { name: "Yayına al" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "POST")).toMatchObject({
        path: `/faqs/${row(2).id}/publish`,
        body: { isActive: true },
      }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Geri al" }));
    await waitFor(() =>
      expect(calls.filter((c) => c.method === "POST").at(-1)?.body).toEqual({ isActive: false }),
    );
    fireEvent.change(screen.getByLabelText("Ara"), { target: { value: "cevap 2" } });
    await waitFor(() => expect(screen.queryByText("Soru 1?")).toBeNull());
    expect(screen.queryByRole("button", { name: "Aşağı taşı" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sil" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(await screen.findByRole("button", { name: "Kalıcı olarak sil" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
  });

  it("Görüntüleyici: ekleme, düzenleme, sıralama ve silme yok; boş liste açıklaması", async () => {
    mockApi({
      "GET /me": { body: me(["content.view"]) },
      ...locales,
      "GET /faqs": { body: { max: 100, items: [row(1)] } },
    });
    renderAt("/icerik/sss");
    expect(await screen.findByText("Soru 1?")).toBeTruthy();
    for (const name of ["Yeni soru", "Düzenle", "Sil", "Aşağı taşı", "Yayında"])
      expect(screen.queryByRole("button", { name })).toBeNull();

    mockApi({
      "GET /me": { body: me(["content.view"]) },
      ...locales,
      "GET /faqs": { body: { max: 100, items: [] } },
    });
    renderAt("/icerik/sss");
    expect(await screen.findByText("Henüz soru yok")).toBeTruthy();
  });

  it("yeni soru: yayın yetkisi yoksa taslak başlar; doldurulan diller gönderilir", async () => {
    const calls = mockApi({
      "GET /me": { body: me(["content.view", "content.create", "content.update"]) },
      ...locales,
      "GET /faqs": { body: { max: 100, items: [] } },
      "POST /faqs": { status: 201, body: { id: row(9).id } },
    });
    renderAt("/icerik/sss");
    fireEvent.click(await screen.findByRole("button", { name: "Yeni soru" }));
    const box = (await screen.findByLabelText("Yayında")) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^Soru/), { target: { value: "Giriş saati?" } });
    fireEvent.change(screen.getByLabelText(/^Cevap/), { target: { value: "16:00'dan sonra." } });
    const save = screen.getByRole("button", { name: "Kaydet" }) as HTMLButtonElement;
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      isActive: false,
      translations: [{ locale: "tr", question: "Giriş saati?", answer: "16:00'dan sonra." }],
    });
  });
});
