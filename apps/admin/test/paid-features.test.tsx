import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { me, mockApi, renderAt } from "./harness.tsx";

const api = (isSuperAdmin: boolean) => ({
  "GET /me": { body: { ...me(), isSuperAdmin } },
  "GET /settings/price-import": { body: { enabled: false, whatsapp: null } },
  "PUT /settings/price-import": { body: { enabled: true, whatsapp: "905321234567" } },
});

it("ücretli özellikler: Super Admin açar ve WhatsApp numarasını yazar", async () => {
  const calls = mockApi(api(true));
  renderAt("/ayarlar?tab=ucretli");
  expect(await screen.findByText("Kilitli")).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: "Panel kullanıcılarına aç" }));
  fireEvent.change(screen.getByLabelText(/WhatsApp numarası/), {
    target: { value: "0532 123 45 67" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
  await waitFor(() =>
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({
      enabled: true,
      whatsapp: "0532 123 45 67",
    }),
  );
});

it("ücretli özellikler: Super Admin olmayan bölümü göremez", async () => {
  const calls = mockApi(api(false));
  renderAt("/ayarlar?tab=ucretli");
  expect(await screen.findByRole("tab", { name: /Döviz kurları/ })).toBeTruthy();
  expect(screen.queryByRole("tab", { name: /Ücretli/ })).toBeNull();
  expect(screen.queryByText("Panel kullanıcılarına aç")).toBeNull();
  expect(calls.some((c) => c.path.includes("price-import"))).toBe(false);
});
