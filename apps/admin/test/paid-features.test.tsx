import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { me, mockApi, renderAt } from "./harness.tsx";

const api = (isSuperAdmin: boolean) => ({
  "GET /me": { body: { ...me(), isSuperAdmin } },
  "GET /settings/paid-features": {
    body: { priceImport: true, driveImport: false, whatsappCalendar: false, whatsapp: null },
  },
  "PUT /settings/paid-features": {
    body: {
      priceImport: true,
      driveImport: true,
      whatsappCalendar: false,
      whatsapp: "905321234567",
    },
  },
});

it("ücretli özellikler: Super Admin açar ve WhatsApp numarasını yazar", async () => {
  const calls = mockApi(api(true));
  renderAt("/ayarlar?tab=ucretli");
  expect(await screen.findByText(/^Kilitli\. Villanın/)).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: /Drive linkinden/ }));
  fireEvent.change(screen.getByLabelText(/WhatsApp numarası/), {
    target: { value: "0532 123 45 67" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
  await waitFor(() =>
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({
      priceImport: true,
      driveImport: true,
      whatsappCalendar: false,
      whatsapp: "0532 123 45 67",
    }),
  );
});

it("ücretli özellikler: Super Admin olmayan bölümü göremez", async () => {
  const calls = mockApi(api(false));
  renderAt("/ayarlar?tab=ucretli");
  expect(await screen.findByRole("tab", { name: /Döviz kurları/ })).toBeTruthy();
  expect(screen.queryByRole("tab", { name: /Ücretli/ })).toBeNull();
  expect(screen.queryByText(/Drive linkinden/)).toBeNull();
  expect(calls.some((c) => c.path.includes("paid-features"))).toBe(false);
});
