import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ALL, me, mockApi, renderAt } from "./harness.tsx";

const FULL = [...ALL, "villas.view", "villas.delete"];

/** Villa çöp kutusu ekranı: geri yükleme, kalıcı silme onayı, rezervasyonlu villa korunur, yetki. */
const row = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  realTitle: `Silinen Villa ${n}`,
  title: null,
  regionName: "Kalkan",
  deletedAt: "2026-12-20T10:00:00.000Z",
  deletedBy: "Kök Yönetici",
  imageCount: 3,
  reservationCount: 0,
  canPurge: true,
  coverUrl: null,
  ...extra,
});

describe("Villa çöp kutusu", () => {
  it("geri yükle ve onaylı kalıcı silme istek gönderir; rezervasyonlu villada kalıcı silme kapalı", async () => {
    const calls = mockApi({
      "GET /me": { body: me(FULL) },
      "GET /villas/trash": {
        body: { items: [row(1), row(2, { reservationCount: 2, canPurge: false })] },
      },
      "POST /villas/*/restore": { body: {} },
      "DELETE /villas/*/permanent": { status: 204, body: null },
    });
    renderAt("/villalar/cop-kutusu");
    const card = (await screen.findByText("Silinen Villa 1")).closest("li")!;
    expect(within(card).getByText(/önce Kök Yönetici sildi$/)).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: /geri al$/ }));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith("/restore"))).toBe(true));

    fireEvent.click(within(card).getByRole("button", { name: /kalıcı sil$/ }));
    const ask = await screen.findByRole("dialog", { name: "Silinen Villa 1 kalıcı silinsin mi?" });
    fireEvent.click(within(ask).getByRole("button", { name: "Vazgeç" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(within(card).getByRole("button", { name: /kalıcı sil$/ }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Kalıcı sil" }),
    );
    await waitFor(() =>
      expect(calls.filter((c) => c.method === "DELETE").map((c) => c.path)).toEqual([
        `/villas/${row(1).id}/permanent`,
      ]),
    );

    const locked = screen.getByText("Silinen Villa 2").closest("li")!;
    expect(within(locked).getByText(/kalıcı silinemez/)).toBeTruthy();
    expect(within(locked).queryByRole("button", { name: /kalıcı sil$/ })).toBeNull();
  });

  it("yalnız görme izni: düğme yok; boş kutu mesajı", async () => {
    mockApi({
      "GET /me": { body: me(["villas.view"]) },
      "GET /villas/trash": { body: { items: [row(3)] } },
    });
    renderAt("/villalar/cop-kutusu");
    expect(await screen.findByText("Silinen Villa 3")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /geri al$/ })).toBeNull();
    cleanup();
    mockApi({ "GET /me": { body: me(FULL) }, "GET /villas/trash": { body: { items: [] } } });
    renderAt("/villalar/cop-kutusu");
    expect(await screen.findByText("Çöp kutusu boş")).toBeTruthy();
  });
});
