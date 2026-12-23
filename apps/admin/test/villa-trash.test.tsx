import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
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
  afterEach(() => vi.restoreAllMocks());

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
    expect(within(card).getByText(/Kök Yönetici tarafından silindi/)).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: "Geri yükle" }));
    await waitFor(() => expect(calls.some((c) => c.path.endsWith("/restore"))).toBe(true));

    vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(within(card).getByRole("button", { name: "Kalıcı sil" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(within(card).getByRole("button", { name: "Kalıcı sil" }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));

    const locked = screen.getByText("Silinen Villa 2").closest("li")!;
    expect(within(locked).getByText(/kalıcı silinemez/)).toBeTruthy();
    expect(
      (within(locked).getByRole("button", { name: "Kalıcı sil" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("yalnız görme izni: düğme yok; boş kutu mesajı", async () => {
    mockApi({
      "GET /me": { body: me(["villas.view"]) },
      "GET /villas/trash": { body: { items: [row(3)] } },
    });
    renderAt("/villalar/cop-kutusu");
    expect(await screen.findByText("Silinen Villa 3")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Geri yükle" })).toBeNull();
    cleanup();
    mockApi({ "GET /me": { body: me(FULL) }, "GET /villas/trash": { body: { items: [] } } });
    renderAt("/villalar/cop-kutusu");
    expect(await screen.findByText("Çöp kutusu boş")).toBeTruthy();
  });
});
