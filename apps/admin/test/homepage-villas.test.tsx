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
  "GET /homepage-villas": { body: { max: 24, auto: [], ...view } },
  "GET /villas": { body: { items: [listed(1), listed(3)], total: 2 } },
  "PUT /homepage-villas": { body: { max: 24, mode: "manual", items: [], auto: [] } },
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
    expect(screen.queryByRole("button", { name: "Kaydet" })).toBeNull(); // değişiklik yok
    // Seçili villa yeniden eklenemez.
    fireEvent.click(await screen.findByRole("button", { name: "Villa 3: ekle" }));
    expect(screen.queryByRole("button", { name: "Villa 1: ekle" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Villa 3: öne al" }));
    fireEvent.click(screen.getByRole("button", { name: "Villa 2: çıkar" }));
    expect(titles(box)).toEqual(["Villa 1", "Villa 3"]);
    fireEvent.click(screen.getByRole("button", { name: "Villa 3: öne al" }));
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PUT")?.body).toEqual({
        mode: "manual",
        villaIds: [id(3), id(1)],
      }),
    );
  });

  it("otomatikte şu an çıkanlar görünür; o liste elle düzenlemeye başlangıç olur, Geri al döner", async () => {
    const calls = mockApi(
      routes({ mode: "auto", items: [], auto: [chosen(5, { missingLocales: ["en"] }), chosen(6)] }),
    );
    renderAt("/ana-sayfa-villalari");
    const now = await screen.findByRole("region", { name: "Şu an çıkan villalar" });
    expect(titles(now)).toEqual(["Villa 5", "Villa 6"]);
    expect(within(now).getByText("İngilizce başlığı yok, o dilde çıkmaz")).toBeTruthy();
    expect(screen.queryByText("Villa ekle")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /Ben seçeyim/ }));
    expect(await screen.findByText("Henüz villa seçmediniz")).toBeTruthy();
    expect(screen.queryByText(/texts\./)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Geri al" }));
    fireEvent.click(await screen.findByRole("button", { name: "Bu listeyi kendim düzenleyeyim" }));
    fireEvent.click(screen.getByRole("button", { name: "Villa 6: öne al" }));
    fireEvent.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "PUT")?.body).toEqual({
        mode: "manual",
        villaIds: [id(6), id(5)],
      }),
    );
  });

  it("kaydetmeden çıkarken panelin kendi penceresi sorar", async () => {
    mockApi(routes({ mode: "auto", items: [] }));
    const router = renderAt("/ana-sayfa-villalari");
    fireEvent.click(await screen.findByRole("radio", { name: /Ben seçeyim/ }));
    fireEvent.click(screen.getByRole("tab", { name: "İndirimli villalar" }));
    const ask = await screen.findByRole("dialog", { name: "Kaydedilmemiş değişiklikler var" });
    fireEvent.click(within(ask).getByRole("button", { name: "Burada kal" }));
    expect(router.state.location.search).toEqual({});
  });

  it("yalnız görüntüleme yetkisi: kaydet, ekle ve sırala yok", async () => {
    mockApi(routes({ mode: "manual", items: [chosen(1)] }, ["content.view"]));
    renderAt("/ana-sayfa-villalari");
    expect(await screen.findByText("Villa 1")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Kaydet" })).toBeNull();
    expect(screen.queryByRole("button", { name: /öne al/ })).toBeNull();
  });

  it("İndirimli villalar sekmesi: indirimi olanlar listelenir, kayıt kendi adresine gider", async () => {
    const discount = { firstNight: "2027-05-01", lastNight: "2027-05-22", percent: 20 };
    const calls = mockApi({
      ...routes({ mode: "auto", items: [] }),
      "GET /homepage-villas/deals": {
        body: { max: 12, mode: "manual", auto: [], items: [chosen(1, { hidden: "no_discount" })] },
      },
      "GET /homepage-villas/deals/candidates": {
        body: { items: [chosen(2, { discount }), chosen(3, { discount })] },
      },
      "PUT /homepage-villas/deals": { body: { max: 12, mode: "manual", items: [], auto: [] } },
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
