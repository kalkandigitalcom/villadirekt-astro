import { cleanup, fireEvent, screen } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";
import { offerVisible } from "../src/features/dashboard/offers-state.ts";
import { me, mockApi, renderAt } from "./harness.tsx";

const TITLE = "Panelinize yeni özellikler";
const DAY = 86_400_000;
const open = (
  price: boolean,
  drive: boolean,
  more: object = {},
  perms = ["dashboard.view", "prices.create", "media.create"],
) => {
  const w = { whatsapp: "905321234567" };
  mockApi({
    "GET /me": {
      body: {
        ...me(perms),
        priceImport: { ...w, enabled: price, allowed: price },
        driveImport: { ...w, enabled: drive, allowed: drive, ready: true },
        ...more,
      },
    },
    "GET /reports/dashboard": {
      body: {
        today: "2026-12-25",
        reservations: null,
        finance: null,
        system: null,
        compliance: null,
        inquiries: null,
        villas: null,
      },
    },
  });
  renderAt("/");
};
beforeEach(() => localStorage.clear());

it("kilitliyken nasıl açtırılacağını gösterir; “Şimdi değil” deyince gizli kalır", async () => {
  open(false, false);
  fireEvent.click((await screen.findAllByRole("button", { name: "Nasıl açtırırım?" }))[1]!);
  expect(screen.getByText("Bu özellik ücretlidir")).toBeTruthy();
  expect(screen.getByRole("link", { name: /WhatsApp/ }).getAttribute("href")).toContain(
    encodeURIComponent("ZIP"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Şimdi değil" }));
  expect(screen.queryByText(TITLE)).toBeNull();
  cleanup();
  open(false, false);
  await screen.findByRole("heading", { name: "Panel" });
  expect(screen.queryByText(TITLE)).toBeNull();
});

it("satın alınan özellik villalara götürür; yetkisi olmayan hiçbirini görmez", async () => {
  open(true, false);
  expect((await screen.findByRole("link", { name: "Kullanmaya başla" })).getAttribute("href")).toBe(
    "/villalar",
  );
  expect(screen.getAllByRole("button", { name: "Nasıl açtırırım?" })).toHaveLength(1);
  cleanup();
  open(false, false, {}, ["dashboard.view"]);
  await screen.findByRole("heading", { name: "Panel" });
  expect(screen.queryByText(TITLE)).toBeNull();
});

it("WhatsApp kartı: kilitliyken tanıtım, açılınca kendi sayfasına götürür", async () => {
  const perms = ["dashboard.view", "availability.view", "availability.create"];
  const state = (on: boolean) => ({
    whatsappCalendar: { whatsapp: "905321234567", enabled: on, allowed: on },
  });
  open(false, false, state(false), perms);
  fireEvent.click(await screen.findByRole("button", { name: "Nasıl açtırırım?" }));
  expect(screen.getByRole("link", { name: /WhatsApp’tan yazın/ }).getAttribute("href")).toContain(
    encodeURIComponent("takvim kapatma"),
  );
  cleanup();
  localStorage.clear();
  open(false, false, state(true), perms);
  expect((await screen.findByRole("link", { name: "Kullanmaya başla" })).getAttribute("href")).toBe(
    "/whatsapp-kapatmalari",
  );
});

it("Super Admin müşterinin gördüğünü görür; açtığı özelliğin kartı ona çıkmaz", async () => {
  open(true, false, { isSuperAdmin: true });
  expect(await screen.findByText(/Müşterileriniz bunu görüyor/)).toBeTruthy();
  expect(screen.queryByText("Kullanmaya başla")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Nasıl açtırırım?" }));
  expect(screen.getByText("Bu özellik ücretlidir")).toBeTruthy();
});

it("30 gün sonra bir kez daha çıkar, ikinci “Şimdi değil”den sonra çıkmaz; açılan 5 gün durur", () => {
  const t = 1_800_000_000_000;
  const locked = { key: "a", enabled: false };
  const bought = { key: "a", enabled: true };
  expect(offerVisible({ no: [], open: {} }, locked, t)).toBe(true);
  expect(offerVisible({ no: [t], open: {} }, locked, t + 29 * DAY)).toBe(false);
  expect(offerVisible({ no: [t], open: {} }, locked, t + 30 * DAY)).toBe(true);
  expect(offerVisible({ no: [t, t + 30 * DAY], open: {} }, locked, t + 900 * DAY)).toBe(false);
  // Satın alınan özellik, daha önce "Şimdi değil" denmiş olsa da duyurulur.
  expect(offerVisible({ no: [t, t], open: {} }, bought, t)).toBe(true);
  expect(offerVisible({ no: [], open: { a: t } }, bought, t + 4 * DAY)).toBe(true);
  expect(offerVisible({ no: [], open: { a: t } }, bought, t + 5 * DAY)).toBe(false);
});
