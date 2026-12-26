import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { me, mockApi, renderAt } from "./harness.tsx";

/** Ana sayfa villaları: seçim biçimi, ekleme/çıkarma, sıralama ve kayıt gövdesi. */
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const chosen = (n: number, extra: object = {}) => ({
  id: id(n),
  title: `Villa ${n}`,
  regionName: "Kalkan",
  coverUrl: null,
  hidden: null,
  missingLocales: [],
  ...extra,
});
const listed = (n: number) => ({
  id: id(n),
  title: `Villa ${n}`,
  realTitle: null,
  regionName: "Kaş",
  coverUrl: null,
});
const routes = (view: object, permissions?: string[]) => ({
  "GET /me": { body: me(permissions) },
  "GET /homepage-villas": { body: { max: 24, ...view } },
  "GET /villas": { body: { items: [listed(1), listed(3)], total: 2 } },
  "PUT /homepage-villas": { body: { max: 24, mode: "manual", items: [] } },
});
const titles = (list: HTMLElement) =>
  within(list)
    .getAllByRole("listitem")
    .map((li) => li.querySelector("strong")!.textContent);

describe("Ana sayfa villaları", () => {
  it("elle seçim: ekle, sırala, çıkar; Kaydet listeyi sırasıyla gönderir", async () => {
    const calls = mockApi(
      routes({ mode: "manual", items: [chosen(1), chosen(2, { hidden: "draft" })] }),
    );
    renderAt("/ana-sayfa-villalari");
    const box = await screen.findByRole("region", { name: "Ana sayfada çıkacaklar" });
    expect(titles(box)).toEqual(["Villa 1", "Villa 2"]);
    expect(within(box).getByText("Taslak, sitede görünmez")).toBeTruthy();
    const save = screen.getByRole("button", { name: "Kaydet" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    // Seçili villa yeniden eklenemez.
    fireEvent.click(await screen.findByRole("button", { name: "Villa 3: ekle" }));
    expect(screen.queryByRole("button", { name: "Villa 1: ekle" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Villa 3: yukarı taşı" }));
    fireEvent.click(screen.getByRole("button", { name: "Villa 2: çıkar" }));
    expect(titles(box)).toEqual(["Villa 1", "Villa 3"]);
    fireEvent.click(screen.getByRole("button", { name: "Villa 3: yukarı taşı" }));
    fireEvent.click(save);
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PUT")?.body).toEqual({
        mode: "manual",
        villaIds: [id(3), id(1)],
      }),
    );
  });

  it("otomatikte liste gizli; Ben seçeyim açar. Düzenleme yetkisi yoksa yalnız görünür", async () => {
    mockApi(routes({ mode: "auto", items: [] }));
    renderAt("/ana-sayfa-villalari");
    const manual = await screen.findByRole("radio", { name: /Ben seçeyim/ });
    expect(screen.queryByText("Villa ekle")).toBeNull();
    fireEvent.click(manual);
    expect(await screen.findByText("Henüz villa seçmediniz")).toBeTruthy();
  });

  it("yalnız görüntüleme yetkisi: kaydet, ekle ve sırala yok", async () => {
    mockApi(routes({ mode: "manual", items: [chosen(1)] }, ["content.view"]));
    renderAt("/ana-sayfa-villalari");
    expect(await screen.findByText("Villa 1")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Kaydet" })).toBeNull();
    expect(screen.queryByRole("button", { name: /yukarı taşı/ })).toBeNull();
  });

  it("İndirimli villalar sekmesi: indirimi olanlar listelenir, kayıt kendi adresine gider", async () => {
    const discount = { firstNight: "2027-05-01", lastNight: "2027-05-22", percent: 20 };
    const calls = mockApi({
      ...routes({ mode: "auto", items: [] }),
      "GET /homepage-villas/deals": {
        body: { max: 12, mode: "manual", items: [chosen(1, { hidden: "no_discount" })] },
      },
      "GET /homepage-villas/deals/candidates": {
        body: { items: [chosen(2, { discount }), chosen(3, { discount })] },
      },
      "PUT /homepage-villas/deals": { body: { max: 12, mode: "manual", items: [] } },
    });
    renderAt("/ana-sayfa-villalari");
    fireEvent.click(await screen.findByRole("tab", { name: "İndirimli villalar" }));
    expect(await screen.findByText("Yaklaşan indirimi yok, sitede görünmez")).toBeTruthy();
    expect((await screen.findAllByText(/^%20 indirim: /)).length).toBe(2);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "villa 3" } });
    await waitFor(() => expect(screen.queryByText("Villa 2")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Villa 3: ekle" }));
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PUT")).toMatchObject({
        path: "/homepage-villas/deals",
        body: { mode: "manual", villaIds: [id(1), id(3)] },
      }),
    );
  });
});
