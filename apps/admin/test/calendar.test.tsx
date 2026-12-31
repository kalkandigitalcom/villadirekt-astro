import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  icalHost,
  monthStats,
  nightKind,
  segment,
  type CalBlock,
} from "../src/features/calendar.ts";
import { VILLA } from "./fixtures.ts";
import { ALL, me, mockApi, renderAt } from "./harness.tsx";

/* T5.4 — Takvim: dolu/müsait/blokaj/harici ayrımı, iCal kaynak bilgisi, sağ panel (taklit API). */

afterEach(() => cleanup());

const b = (o: Partial<CalBlock>): CalBlock => ({
  id: "b",
  kind: "reservation",
  checkIn: "2027-03-02",
  checkOut: "2027-03-05",
  firstNight: "2027-03-02",
  lastNight: "2027-03-04",
  nights: 3,
  ...o,
});
const blocks: CalBlock[] = [
  b({
    id: "r1",
    reservationId: "11111111-1111-4111-8111-111111111111",
    code: "REZ-1",
    status: "confirmed",
    guestName: "Ayşe Yılmaz",
  }),
  b({
    id: "r2",
    code: "REZ-2",
    status: "pending",
    checkIn: "2027-03-10",
    checkOut: "2027-03-12",
    firstNight: "2027-03-10",
    lastNight: "2027-03-11",
    nights: 2,
    reservationId: "22222222-2222-4222-8222-222222222222",
    guestName: "Can Ak",
  }),
  b({
    id: "o1",
    kind: "owner",
    note: "Sahip kullanımı",
    source: "Telefon",
    checkIn: "2027-03-15",
    checkOut: "2027-03-17",
    firstNight: "2027-03-15",
    lastNight: "2027-03-16",
    nights: 2,
  }),
  b({
    id: "e1",
    kind: "external",
    sourceName: "Airbnb",
    summary: "Reserved",
    externalEventId: "ev1",
    checkIn: "2027-03-20",
    checkOut: "2027-03-24",
    firstNight: "2027-03-20",
    lastNight: "2027-03-23",
    nights: 4,
  }),
];
const source = {
  id: "s1",
  name: "Airbnb",
  kind: "ical",
  icalUrl: "https://www.airbnb.com/calendar/ical/123.ics?s=gizli-anahtar",
  isActive: true,
  lastSyncedAt: "2027-03-01T10:00:00Z",
  lastSuccessAt: "2027-03-01T10:00:00Z",
  lastError: null,
  lastEventCount: 3,
};
const routes = () => ({
  "GET /me": {
    body: me([...ALL, "availability.create", "availability.update", "availability.delete"]),
  },
  "GET /villas/options": {
    body: {
      items: [
        {
          id: VILLA,
          realTitle: "Villa Mavi",
          title: "Mavi",
          isActive: true,
          deletedAt: null,
          maxGuests: 6,
        },
      ],
    },
  },
  [`GET /villas/${VILLA}/calendar`]: { body: { blocks, conflicts: [] } },
  [`GET /villas/${VILLA}/calendar-sources`]: { body: { items: [source] } },
  [`GET /villas/${VILLA}/ical-export`]: { body: { link: null } },
});

describe("takvim hesapları", () => {
  it("gece sınıfı: onaylı > blokaj > harici > bekleyen > müsait; ay özeti", () => {
    expect(nightKind(blocks, "2027-03-02")).toBe("confirmed");
    expect(nightKind(blocks, "2027-03-05")).toBe("free"); // çıkış günü boş
    expect(nightKind(blocks, "2027-03-10")).toBe("pending");
    expect(nightKind(blocks, "2027-03-16")).toBe("owner");
    expect(nightKind(blocks, "2027-03-23")).toBe("external");
    const st = monthStats(blocks, "2027-03");
    expect(st.count).toEqual({ confirmed: 3, pending: 2, owner: 2, external: 4, free: 20 });
    expect(st.busy).toBe(9); // bekleyen 2 gece takvimi kapatmaz
  });

  it("çubuk parçaları hafta sınırında kesilir; iCal adresinden yalnız alan adı", () => {
    const blk = b({ checkIn: "2027-03-06", checkOut: "2027-03-10" }); // Cmt → Çar
    expect(segment(blk, "2027-03-06", 5)).toEqual({ start: true, end: false });
    expect(segment(blk, "2027-03-07", 6)).toEqual({ start: false, end: true });
    expect(segment(blk, "2027-03-08", 0)).toEqual({ start: true, end: false });
    expect(segment(blk, "2027-03-09", 1)).toEqual({ start: false, end: true });
    expect(icalHost(source.icalUrl)).toBe("www.airbnb.com");
    expect(icalHost("geçersiz")).toBeNull();
  });
});

describe("takvim ekranı", () => {
  it("gösterim, ay özeti ve iCal kaynağı (gizli anahtar gösterilmez)", async () => {
    mockApi(routes());
    renderAt(`/takvim?villaId=${VILLA}&month=2027-03`);
    const legend = await screen.findByRole("list", { name: "Gösterim" });
    for (const t of [
      "Boş",
      "Onaylı rezervasyon",
      "Onay bekleyen",
      "Elle kapatma",
      "Airbnb, Booking gibi",
    ])
      expect(within(legend).getByText(t)).toBeTruthy();
    expect(
      screen.getByRole("gridcell", { name: /^2\s*Mart 2027: Onaylı rezervasyon/ }),
    ).toBeTruthy();
    expect(screen.getByRole("gridcell", { name: /^5\s*Mart 2027: Boş/ })).toBeTruthy();
    expect(screen.getByText("%29")).toBeTruthy(); // 9/31 (onay bekleyen gece doluluğa sayılmaz)
    expect(screen.getByText("Airbnb", { selector: "strong" })).toBeTruthy();
    expect(document.body.textContent).not.toContain("gizli-anahtar");
  });

  it("harici blok: panelde anlaşılır açıklama; yeniden açma onay ister", async () => {
    const calls = mockApi({ ...routes(), "POST /calendar/events/*": { body: {} } });
    renderAt(`/takvim?villaId=${VILLA}&month=2027-03`);
    fireEvent.click(
      (await screen.findAllByRole("button", { name: /^iCal Airbnb — harici rezervasyon/ }))[0]!,
    );
    const dlg = await screen.findByRole("dialog", { name: "Airbnb" });
    expect(within(dlg).getByText(/Orada rezervasyon var/)).toBeTruthy();
    fireEvent.click(within(dlg).getByRole("button", { name: "Yeniden aç" }));
    const ask = await screen.findByRole("dialog", { name: "Tarihler yeniden açılsın mı?" });
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    fireEvent.click(within(ask).getByRole("button", { name: "Yeniden aç" }));
    await waitFor(() =>
      expect(calls.some((c) => c.path === "/calendar/events/ev1/deactivate")).toBe(true),
    );
  });

  it("Bugün, ay şeridi ve oklar ayı değiştirir; adresteki bozuk ay sayfayı düşürmez", async () => {
    mockApi(routes());
    const router = renderAt(`/takvim?villaId=${VILLA}&month=2027-03`);
    const month = () => (router.state.location.search as { month?: string }).month;
    fireEvent.click(await screen.findByRole("button", { name: "Sonraki ay" }));
    await waitFor(() => expect(month()).toBe("2027-04"));
    fireEvent.click(await screen.findByRole("button", { name: /^Aralık 2027/ }));
    await waitFor(() => expect(month()).toBe("2027-12"));
    fireEvent.click(await screen.findByRole("button", { name: "Bugün" }));
    await waitFor(() => expect(month()).toBeUndefined());
    expect(await screen.findByRole("grid")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Bugün" })).toBeNull();
    cleanup();
    renderAt(`/takvim?villaId=${VILLA}&month=bozuk`);
    expect(await screen.findByRole("grid")).toBeTruthy();
  });

  it("boş günlere basınca geceler forma yazılır; dolu gece araya girerse seçim baştan başlar", async () => {
    const calls = mockApi({ ...routes(), [`POST /villas/${VILLA}/blocks`]: { body: {} } });
    renderAt(`/takvim?villaId=${VILLA}&month=2027-03`);
    const press = async (d: string) =>
      fireEvent.click(await screen.findByRole("button", { name: `${d} Mart 2027 gecesini seç` }));
    const value = (l: string) => (screen.getByLabelText(l) as HTMLInputElement).value;
    await press("6");
    await waitFor(() => expect(value("İlk gece")).toBe("06.03.2027"));
    await press("13"); // 6–13 arası yalnız onay bekleyen var: engel değil
    await waitFor(() => expect(value("Bitiş günü")).toBe("14.03.2027"));
    await press("13");
    await press("18"); // 15–16 kapalı: baştan
    await waitFor(() => expect(value("İlk gece")).toBe("18.03.2027"));
    fireEvent.click(screen.getByRole("button", { name: "Tarihleri kapat" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({
        firstNight: "2027-03-18",
        lastNight: "2027-03-18",
      }),
    );
  });

  it("rezervasyon bloğu panelden rezervasyona gider; blokaj 'Düzenle' ile pencereyi açar", async () => {
    mockApi(routes());
    renderAt(`/takvim?villaId=${VILLA}&month=2027-03`);
    fireEvent.click(
      (await screen.findAllByRole("button", { name: /Onaylı rezervasyon REZ-1/ }))[0]!,
    );
    let dlg = await screen.findByRole("dialog", { name: "REZ-1" });
    expect(within(dlg).getByRole("link", { name: "Rezervasyonu aç" }).getAttribute("href")).toBe(
      "/rezervasyonlar/11111111-1111-4111-8111-111111111111",
    );
    fireEvent.click(within(dlg).getByRole("button", { name: "Paneli kapat" }));
    fireEvent.click(
      screen.getAllByRole("button", { name: /^Sahip kullanımı — yönetici blokajı/ })[0]!,
    );
    dlg = await screen.findByRole("dialog", { name: "Elle kapatma" });
    expect(within(dlg).getByText("Sahip kullanımı")).toBeTruthy(); // not
    expect(within(dlg).queryByText("Telefon")).toBeNull(); // sebep/kaynak gösterilmez
    fireEvent.click(within(dlg).getByRole("button", { name: "Düzenle" }));
    const edit = await screen.findByRole("dialog", { name: "Kapatılmış dönem" });
    expect(screen.getByDisplayValue("Sahip kullanımı")).toBeTruthy();
    expect(within(edit).queryByLabelText("Sebep")).toBeNull();
  });

  it("seçili villanın kapak görseli, adı ve kısa bilgileri takvimin üstünde görünür", async () => {
    mockApi({
      ...routes(),
      [`GET /villas/${VILLA}`]: {
        body: {
          id: VILLA,
          realTitle: "Villa Kamile Sultan",
          isActive: true,
          deletedAt: null,
          maxGuests: 10,
          bedrooms: 5,
          bathrooms: 4,
          minimumStayNights: 3,
          tourismDocumentNumber: "07-4228",
          translations: [{ locale: "tr", title: "Kalkan'da özel havuzlu villa" }],
          images: [
            {
              id: "i1",
              status: "ready",
              isCover: true,
              variants: [
                { width: 800, height: 533, url: "https://cdn.example.test/v-800.webp" },
                { width: 1600, height: 1066, url: "https://cdn.example.test/v-1600.webp" },
              ],
            },
          ],
        },
      },
    });
    renderAt(`/takvim?villaId=${VILLA}&month=2027-03`);
    const box = await screen.findByRole("region", { name: "Seçili villa" });
    const img = within(box).getByRole("img", { name: "Villa Kamile Sultan" }) as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("https://cdn.example.test/v-800.webp"); // ≤1200 en büyük
    expect(within(box).getByText("10 kişi")).toBeTruthy();
    expect(within(box).getByRole("link", { name: "Villayı düzenle" }).getAttribute("href")).toBe(
      `/villalar/${VILLA}`,
    );
  });

  it("blokaj düzenlemede (sebep alanı yok) eski kaynak değeri olduğu gibi korunur", async () => {
    const calls = mockApi({
      ...routes(),
      "PUT /calendar/blocks/*": { body: {} },
    });
    renderAt(`/takvim?villaId=${VILLA}&month=2027-03`);
    fireEvent.click(
      (await screen.findAllByRole("button", { name: /^Sahip kullanımı — yönetici blokajı/ }))[0]!,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Düzenle" }));
    const edit = await screen.findByRole("dialog", { name: "Kapatılmış dönem" });
    fireEvent.click(within(edit).getByRole("button", { name: "Kaydet" }));
    await screen.findByText("Takvim güncellendi.");
    expect(calls.find((c) => c.method === "PUT")!.body).toMatchObject({
      note: "Sahip kullanımı",
      source: "Telefon",
    });
  });
});

describe("aramalı villa seçimi", () => {
  const V2 = "bbbbbbbb-0000-4000-8000-0000000000b2";
  const V3 = "cccccccc-0000-4000-8000-0000000000c3";
  const searchRoutes = () => ({
    ...routes(),
    "GET /villas/options": {
      body: {
        items: [
          {
            id: VILLA,
            realTitle: "Villa Mavi",
            title: "Mavi",
            isActive: true,
            deletedAt: null,
            maxGuests: 6,
          },
          {
            id: V2,
            realTitle: "Villa Kâmile Sultan",
            title: "Kalkan'da havuzlu villa",
            isActive: true,
            deletedAt: null,
            maxGuests: 10,
          },
          {
            id: V3,
            realTitle: "Şirin Ev",
            title: null,
            isActive: false,
            deletedAt: null,
            maxGuests: 4,
          },
          {
            id: "dddddddd-0000-4000-8000-0000000000d4",
            realTitle: "Silinmiş Villa",
            title: null,
            isActive: false,
            deletedAt: "2026-01-01T00:00:00Z",
            maxGuests: 2,
          },
        ],
      },
    },
    "GET /villas": {
      body: { items: [{ id: V2, coverUrl: "https://cdn.example.test/kamile-400.webp" }], total: 1 },
    },
    [`GET /villas/${V2}/calendar`]: { body: { blocks: [], conflicts: [] } },
    [`GET /villas/${V2}/calendar-sources`]: { body: { items: [] } },
  });

  it("villa araması takvimden önce gelir; seçili villa adı girişte görünür", async () => {
    mockApi(searchRoutes());
    renderAt(`/takvim?villaId=${VILLA}&month=2027-03`);
    const input = (await screen.findByRole("combobox", { name: "Villa" })) as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe("Villa Mavi"));
    const form = screen.getByRole("form", { name: "Tarih kapatma formu" });
    expect(input.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("villa seçili değilken görselli villa kartları çıkar; basınca takvimi açılır", async () => {
    mockApi(searchRoutes());
    const router = renderAt(`/takvim`);
    const tiles = await screen.findByRole("region", { name: "Hangi villanın takvimi?" });
    expect(screen.queryByRole("grid")).toBeNull();
    expect(screen.queryByRole("form")).toBeNull();
    fireEvent.click(await within(tiles).findByRole("button", { name: "Villa Kâmile Sultan" }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ villaId: V2 }));
  });

  it("yazdıkça süzer (Türkçe/aksan duyarsız), silinmiş villa listelenmez, sonuç yoksa mesaj; tıklayınca villa ve takvim değişir", async () => {
    const calls = mockApi(searchRoutes());
    const router = renderAt(`/takvim?villaId=${VILLA}&month=2027-03`);
    const input = (await screen.findByRole("combobox", { name: "Villa" })) as HTMLInputElement;
    fireEvent.click(input);
    let list = await screen.findByRole("listbox");
    expect(
      within(list)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual([
      expect.stringContaining("Villa Mavi"),
      expect.stringContaining("Villa Kâmile Sultan"),
      expect.stringContaining("Şirin Ev"),
    ]);
    fireEvent.change(input, { target: { value: "kamile" } });
    list = screen.getByRole("listbox");
    expect(within(list).getAllByRole("option")).toHaveLength(1);
    // kapak küçük görseli (villa listesinden)
    await waitFor(() =>
      expect(within(list).getByRole("option").querySelector("img")?.getAttribute("src")).toBe(
        "https://cdn.example.test/kamile-400.webp",
      ),
    );
    fireEvent.change(input, { target: { value: "SIRIN" } });
    expect(within(screen.getByRole("listbox")).getByRole("option").textContent).toContain(
      "Şirin Ev",
    );
    fireEvent.change(input, { target: { value: "yok böyle" } });
    expect(within(screen.getByRole("listbox")).getByText("Villa bulunamadı")).toBeTruthy();
    fireEvent.change(input, { target: { value: "sultan" } });
    fireEvent.click(within(screen.getByRole("listbox")).getByRole("option"));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ villaId: V2 }));
    await waitFor(() =>
      expect(calls.some((c) => c.path.startsWith(`/villas/${V2}/calendar?`))).toBe(true),
    );
    expect(screen.queryByRole("listbox")).toBeNull();
    await waitFor(() => expect(input.value).toBe("Villa Kâmile Sultan"));
  });

  it("klavye: ↓ ile gezinir, Enter seçer, Esc kapatır ve seçili adı geri getirir; × aramayı temizler", async () => {
    mockApi(searchRoutes());
    const router = renderAt(`/takvim?villaId=${VILLA}&month=2027-03`);
    const input = (await screen.findByRole("combobox", { name: "Villa" })) as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe("Villa Mavi"));
    fireEvent.change(input, { target: { value: "vil" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(input.value).toBe("Villa Mavi");
    fireEvent.click(within(input.parentElement!).getByRole("button", { name: "Aramayı temizle" }));
    expect(input.value).toBe("");
    expect(within(screen.getByRole("listbox")).getAllByRole("option")).toHaveLength(3);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input.getAttribute("aria-activedescendant")).toMatch(/-o1$/);
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(router.state.location.search).toMatchObject({ villaId: V2 }));
  });

  it("kapak görseli olmayan villada baş harf gösterilir", async () => {
    mockApi(searchRoutes());
    renderAt(`/takvim?villaId=${VILLA}&month=2027-03`);
    const input = await screen.findByRole("combobox", { name: "Villa" });
    fireEvent.click(input);
    const list = await screen.findByRole("listbox");
    const first = within(list).getAllByRole("option")[0]!;
    expect(first.querySelector("img")).toBeNull();
    expect(first.querySelector(".villa-search-thumb")!.textContent).toBe("M"); // "Villa Mavi" → M
  });
});

describe("iCal dışa aktarma kartı", () => {
  const OUT = "Sizde dolan tarihler onlara gitsin";
  const link = {
    url: "https://api.ornek.com/public/v1/ical/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ.ics",
    path: "/public/v1/ical/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ.ics",
    createdAt: "2027-03-01T10:00:00Z",
  };

  it("bağlantı yokken oluşturulur; varsa adres gösterilir, yenile onay ister", async () => {
    let current: typeof link | null = null;
    const calls = mockApi({
      ...routes(),
      [`GET /villas/${VILLA}/ical-export`]: async () => ({ body: { link: current } }),
      [`POST /villas/${VILLA}/ical-export`]: async () => {
        current = link;
        return { status: 201, body: { link } };
      },
    });
    renderAt(`/takvim?villaId=${VILLA}&month=2027-03`);
    const card = await screen.findByRole("region", { name: OUT });
    fireEvent.click(await within(card).findByRole("button", { name: "Adres oluştur" }));
    const input = await within(card).findByLabelText("Bu villanın takvim adresi");
    expect((input as HTMLInputElement).value).toBe(link.url);
    expect((input as HTMLInputElement).readOnly).toBe(true);
    expect(calls.filter((c) => c.method === "POST").length).toBe(1);
    // Değiştirme: onay verilmezse istek gitmez.
    fireEvent.click(within(card).getByRole("button", { name: "Adresi değiştir" }));
    const ask = await screen.findByRole("dialog", { name: "Takvim adresi değişsin mi?" });
    fireEvent.click(within(ask).getByRole("button", { name: "Vazgeç" }));
    expect(calls.filter((c) => c.method === "POST").length).toBe(1);
  });

  it("yalnız görüntüleme yetkisinde oluştur/yenile/kapat düğmeleri yok", async () => {
    mockApi({
      ...routes(),
      "GET /me": { body: me([...ALL]) },
      [`GET /villas/${VILLA}/ical-export`]: { body: { link } },
    });
    renderAt(`/takvim?villaId=${VILLA}&month=2027-03`);
    const card = await screen.findByRole("region", { name: OUT });
    await within(card).findByLabelText("Bu villanın takvim adresi");
    expect(within(card).getByRole("button", { name: "Kopyala" })).toBeTruthy();
    for (const name of ["Adresi değiştir", "Kapat", "Adres oluştur"])
      expect(within(card).queryByRole("button", { name })).toBeNull();
  });
});
