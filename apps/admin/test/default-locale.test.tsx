import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ALL, me, mockApi, renderAt } from "./harness.tsx";

/** Ana dil Almanca iken küçük pencereler (ödeme yöntemi, yeni villa) o dilde kayıt gönderir. */
const base = {
  "GET /me": { body: me([...ALL, "villas.create", "regions.view"]) },
  "GET /settings/locales": {
    body: {
      defaultLocale: "de",
      items: ["tr", "en", "de"].map((code, i) => ({ code, isEnabled: true, sortOrder: i })),
    },
  },
};

describe("ana dil Almanca", () => {
  it("ödeme yöntemi: üç dilde ad hazır gelir ve birlikte kaydedilir; elle yazılan ad korunur", async () => {
    const calls = mockApi({
      ...base,
      "GET /payments/methods": { body: { items: [] } },
      "POST /payments/methods": { body: { id: "m1" } },
    });
    renderAt("/ayarlar?tab=odeme");
    fireEvent.click(await screen.findByRole("button", { name: "Yeni yöntem" }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByLabelText(/adı \(Almanca\)/);
    fireEvent.change(within(dialog).getByLabelText(/^Tür/), { target: { value: "credit_card" } });
    fireEvent.change(within(dialog).getByLabelText(/adı \(Türkçe\)/), {
      target: { value: "Kart" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      type: "credit_card",
      isActive: true,
      paypalEmail: null,
      translations: [
        { locale: "de", name: "Kreditkarte" },
        { locale: "tr", name: "Kart" },
        { locale: "en", name: "Credit card" },
      ],
    });
  });

  it("yeni villa: başlık ana dilde gönderilir", async () => {
    const calls = mockApi({
      ...base,
      "GET /villas": { body: { items: [], total: 0 } },
      "GET /regions": { body: [] },
      "POST /villas": { status: 400, body: { error: { code: "X", message: "x", issues: [] } } },
    });
    renderAt("/villalar");
    fireEvent.click((await screen.findAllByRole("button", { name: /Yeni villa/ }))[0]!);
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByText(/Almanca/);
    fireEvent.change(within(dialog).getByLabelText(/^Başlık/), { target: { value: "Villa Test" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Oluştur" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({
      translations: [{ locale: "de", title: "Villa Test" }],
    });
  });
});
