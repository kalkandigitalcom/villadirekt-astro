import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { moveId, moveSelected } from "../src/features/villas/images.tsx";
import { me, mockApi, renderAt } from "./harness.tsx";

const ID = "11111111-1111-4111-8111-111111111111";

const villa = (
  images: unknown[] = [],
  blocking = [{ code: "NO_IMAGES" }, { code: "NO_COVER" }],
) => ({
  id: ID,
  realTitle: "Deneme Villa",
  regionId: null,
  ownerId: null,
  owner: null,
  isActive: false,
  deletedAt: null,
  revision: 3,
  maxGuests: 4,
  bedrooms: 2,
  bathrooms: 1,
  bedroomLayout: null,
  bathroomLayout: null,
  cleaningFeeMinor: null,
  cleaningCurrency: "TRY",
  cleaningWaivedFromNights: null,
  depositMinor: null,
  depositCurrency: "TRY",
  poolHeatingFeeMinor: null,
  poolHeatingCurrency: "TRY",
  poolHeatingMonths: null,
  minimumStayNights: null,
  prepaymentRateBp: null,
  commissionRateBp: 0,
  latitude: null,
  longitude: null,
  tourismDocumentNumber: null,
  noindex: false,
  sortOrder: 0,
  hasPrivateLink: false,
  publishedAt: null,
  translations: [],
  typeIds: [],
  featureIds: [],
  ruleIds: [],
  inclusionIds: [],
  pools: [],
  distances: [],
  videos: [],
  images,
  readiness: { blocking, warnings: [] },
});

const pending = (id: string, uploadAbandoned: boolean) => ({
  id,
  status: "pending",
  fileBase: null,
  width: null,
  height: null,
  isCover: false,
  sortOrder: 0,
  errorMessage: null,
  uploadAbandoned,
  alts: {},
  variants: [],
});

const readyImg = (id: string, sortOrder: number, isCover = false) => ({
  id,
  status: "ready",
  fileBase: id,
  width: 1600,
  height: 1200,
  isCover,
  sortOrder,
  errorMessage: null,
  uploadAbandoned: false,
  alts: { tr: id },
  variants: [{ width: 640, url: `https://cdn.test/${id}.webp` }],
});

const dt = () => {
  const data: Record<string, string> = {};
  return {
    effectAllowed: "",
    dropEffect: "",
    files: [],
    get types() {
      return Object.keys(data);
    },
    setData: (k: string, v: string) => {
      data[k] = v;
    },
    getData: (k: string) => data[k] ?? "",
  };
};

afterEach(() => vi.restoreAllMocks());

describe("görsel sıralama ve toplu silme", () => {
  it("moveId: öğeyi hedef sıraya taşır, diğerleri kayar", () => {
    expect(moveId(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveId(["a", "b", "c", "d"], 3, 0)).toEqual(["d", "a", "b", "c"]);
  });

  it("moveSelected: seçilenler sıralarını koruyarak birlikte taşınır", () => {
    const ids = ["a", "b", "c", "d", "e"];
    const sel = new Set(["b", "d"]);
    expect(moveSelected(ids, sel, 1)).toEqual(["b", "d", "a", "c", "e"]);
    expect(moveSelected(ids, sel, 99)).toEqual(["a", "c", "e", "b", "d"]);
    expect(moveSelected(ids, sel, 3)).toEqual(["a", "c", "b", "d", "e"]);
  });

  it("seçilenleri taşı: başa, sona, N. sıraya; seçimi kaldır", async () => {
    const imgs = ["a", "b", "c", "d"].map((id, i) => readyImg(id, i, i === 0));
    const calls = mockApi({
      "GET /me": { body: me([...me().permissions, "media.update", "media.delete"]) },
      [`GET /villas/${ID}`]: { body: villa(imgs, []) },
      [`PUT /villas/${ID}/images/order`]: { body: [] },
    });
    renderAt(`/villalar/${ID}?tab=gorseller`);
    await screen.findByText("0 / 4 seçili");
    expect(screen.queryByRole("group", { name: "Seçilenleri taşı" })).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "3. görseli seç" }));
    expect(screen.getByText("1 / 4 seçili")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Başa" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "PUT")).toHaveLength(1));
    expect(calls.filter((c) => c.method === "PUT")[0]!.body).toEqual({
      imageIds: ["c", "a", "b", "d"],
    });
    fireEvent.change(screen.getByLabelText("Hedef sıra"), { target: { value: "9" } });
    expect(
      (screen.getByRole("button", { name: ". sıraya taşı" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.change(screen.getByLabelText("Hedef sıra"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: ". sıraya taşı" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "PUT")).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "Seçimi kaldır" }));
    expect(screen.getByText("0 / 4 seçili")).toBeTruthy();
  });

  it("sürükle-bırak ile sıra değişir ve kaydedilir", async () => {
    const imgs = [readyImg("a", 0, true), readyImg("b", 1), readyImg("c", 2)];
    const calls = mockApi({
      "GET /me": { body: me([...me().permissions, "media.update", "media.delete"]) },
      [`GET /villas/${ID}`]: { body: villa(imgs, []) },
      [`PUT /villas/${ID}/images/order`]: { body: [] },
    });
    renderAt(`/villalar/${ID}?tab=gorseller`);
    expect(await screen.findByText(/sürükleyip bırakın\./)).toBeTruthy();
    const items = document.querySelectorAll<HTMLElement>("ol.gallery > li");
    expect(items).toHaveLength(3);
    expect(items[0]!.getAttribute("draggable")).toBe("true");
    const d = dt();
    fireEvent.dragStart(items[0]!, { dataTransfer: d });
    fireEvent.dragOver(items[2]!, { dataTransfer: d });
    fireEvent.drop(items[2]!, { dataTransfer: d });
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")!.body).toEqual({ imageIds: ["b", "c", "a"] });
    // Sunucu yanıtı gelene kadar yeni sıra hemen görünür.
    const alts = [...document.querySelectorAll("ol.gallery img")].map((i) => i.getAttribute("alt"));
    expect(alts).toEqual(["b", "c", "a"]);
  });

  it("tümünü seç → tümünü sil; silinemeyen bildirilir", async () => {
    const imgs = [readyImg("a", 0, true), readyImg("b", 1), readyImg("c", 2)];
    const calls = mockApi({
      "GET /me": { body: me([...me().permissions, "media.update", "media.delete"]) },
      [`GET /villas/${ID}`]: { body: villa(imgs, []) },
      [`DELETE /villas/${ID}/images/a`]: { status: 204, body: null },
      [`DELETE /villas/${ID}/images/b`]: { status: 204, body: null },
      [`DELETE /villas/${ID}/images/c`]: {
        status: 409,
        body: {
          error: {
            code: "CONFLICT",
            message: "Yayındaki villanın son görseli silinemez; önce yayından kaldırın.",
          },
        },
      },
    });
    renderAt(`/villalar/${ID}?tab=gorseller`);
    const del = await screen.findByRole("button", { name: /Seçilenleri sil/ });
    expect((del as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "2. görseli seç" }));
    expect(screen.getByRole("button", { name: "Seçilenleri sil (1)" })).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Tümünü seç"));
    fireEvent.click(screen.getByRole("button", { name: "Tümünü sil (3)" }));
    const ask = await screen.findByRole("dialog", { name: "Bütün fotoğraflar silinsin mi?" });
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(within(ask).getByRole("button", { name: "Sil" }));
    await waitFor(() =>
      expect(calls.filter((c) => c.method === "DELETE").map((c) => c.path)).toEqual([
        `/villas/${ID}/images/a`,
        `/villas/${ID}/images/b`,
        `/villas/${ID}/images/c`,
      ]),
    );
    expect(await screen.findByText("2 görsel silindi.")).toBeTruthy();
    expect(
      await screen.findByText(/1 görsel silinemedi: Yayındaki villanın son görseli/),
    ).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("villa görselleri ve taslak uyarısı", () => {
  it("taslak villa her sekmede eksikleriyle belirtilir; Yayın sekmesine götürür", async () => {
    mockApi({
      "GET /me": { body: me() },
      [`GET /villas/${ID}`]: { body: villa() },
    });
    renderAt(`/villalar/${ID}?tab=gorseller`);
    const note = await screen.findByText(/Taslak — sitede görünmüyor/);
    expect(note.parentElement?.textContent).toContain("Hazır görsel yok");
    fireEvent.click(screen.getByRole("button", { name: "Yayın sekmesine git" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Yayın sekmesine git" })).toBeNull(),
    );
  });

  it("yarım kalmış yükleme açıkça gösterilir ve otomatik silinmez (silme elle)", async () => {
    const calls = mockApi({
      "GET /me": { body: me([...me().permissions, "media.delete"]) },
      [`GET /villas/${ID}`]: { body: villa([pending("img-1", true), pending("img-2", false)]) },
    });
    renderAt(`/villalar/${ID}?tab=gorseller`);
    expect(await screen.findByText("Yarım kalmış yükleme")).toBeTruthy();
    expect(screen.getByText(/Bu kayıtlar otomatik silinmez/)).toBeTruthy();
    // süresi geçmemiş bekleyen kayıt hâlâ "İşleniyor"
    expect(screen.getAllByText("İşleniyor").length).toBeGreaterThan(0);
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  });

  it("depoya gönderilemeyen dosya: anlaşılır hata, villanın taslakta kalacağı belirtilir", async () => {
    mockApi({
      "GET /me": { body: me() },
      [`GET /villas/${ID}`]: { body: villa() },
      [`POST /villas/${ID}/images/uploads`]: {
        status: 201,
        body: {
          imageId: "img-9",
          upload: { url: "memory://private/uploads/img-9", method: "PUT", headers: {} },
        },
      },
      "PUT /private/uploads/img-9": () => Promise.reject(new TypeError("Failed to fetch")),
    });
    renderAt(`/villalar/${ID}?tab=gorseller`);
    const input = await screen.findByLabelText("Görsel seç");
    const file = new File([new Uint8Array(10)], "havuz.jpg", { type: "image/jpeg" });
    fireEvent.change(input, { target: { files: [file] } });
    const alert = await screen.findByText(/1 görsel yüklenemedi/);
    expect(alert.textContent).toContain("villa yayına alınamaz ve taslakta kalır");
    const shown = screen.getAllByText(/havuz\.jpg:/); // ilerleme listesi + bildirim
    for (const el of shown) {
      expect(el.textContent).toContain("Görsel yüklenmedi");
      expect(el.textContent).not.toContain("Failed to fetch");
    }
  });
});

describe("Drive linkinden fotoğraf aktarma", () => {
  const photo = (n: number, issue: string | null = null) => ({
    fileId: `dosya-${n}-0000000`,
    resourceKey: null,
    name: `IMG_${n}.jpg`,
    bytes: 1,
    thumb: null,
    issue,
  });
  const base = (driveImport = me().driveImport, more = {}) => ({
    "GET /me": { body: { ...me(["villas.view", "media.create", "media.update"]), driveImport } },
    [`GET /villas/${ID}`]: { body: villa() },
    ...more,
  });
  const LINK = "https://drive.google.com/drive/folders/1HUIg8qmexSvNcs?usp=sharing";
  const BUTTON = "Drive linki veya ZIP’ten aktar";

  it("link yapıştırılınca liste gelir; seçilenler sırayla aktarılır, olmayanın nedeni yazar", async () => {
    let n = 0;
    const calls = mockApi(
      base(undefined, {
        [`POST /villas/${ID}/images/drive/list`]: {
          body: {
            folder: "Villa In Love Yeni",
            skipped: 1,
            photos: [photo(1), photo(2), photo(3, "25 MB'tan büyük."), photo(4)],
          },
        },
        [`POST /villas/${ID}/images/drive/import`]: async () =>
          ++n === 2
            ? { status: 409, body: { error: { code: "CONFLICT", message: "Olmadı.", issues: [] } } }
            : { status: 201, body: {} },
      }),
    );
    renderAt(`/villalar/${ID}?tab=gorseller`);
    fireEvent.click(await screen.findByRole("button", { name: BUTTON }));
    expect(document.activeElement).toBe(screen.getByLabelText("Google Drive linki"));
    fireEvent.paste(screen.getByLabelText("Google Drive linki"), {
      clipboardData: { getData: () => ` ${LINK}\n` },
    });
    expect(await screen.findByText("Villa In Love Yeni")).toBeTruthy();
    expect(screen.getByText(/1 video\/belge atlandı/)).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: /IMG_1/ }));
    expect((screen.getByRole("checkbox", { name: /IMG_3/ }) as HTMLInputElement).disabled).toBe(
      true,
    );
    fireEvent.click(screen.getByRole("button", { name: "2 fotoğrafı aktar" }));
    // Olmayan yeniden denenir, olan ikinci kez aktarılmaz.
    fireEvent.click(await screen.findByRole("button", { name: "Kalan 1 fotoğrafı aktar" }));
    expect(await screen.findByText(/2 fotoğraf villaya eklendi/)).toBeTruthy();
    const sent = calls.filter((c) => c.path.endsWith("/drive/import")).map((c) => c.body);
    expect(sent).toEqual([2, 4, 4].map((x) => ({ fileId: photo(x).fileId, resourceKey: null })));
  });

  it("kilitliyse pencere açılmaz; anahtar yoksa söylenir; bağlantı hatası görünür", async () => {
    mockApi(base({ allowed: false, enabled: false, ready: true, whatsapp: "905321234567" }));
    renderAt(`/villalar/${ID}?tab=gorseller`);
    fireEvent.click(await screen.findByRole("button", { name: BUTTON }));
    expect(screen.getByText("Bu özellik ücretlidir")).toBeTruthy();
    expect(screen.queryByLabelText("Google Drive linki")).toBeNull();
    cleanup();
    mockApi(
      base(
        { allowed: true, enabled: true, ready: false, whatsapp: null },
        {
          [`POST /villas/${ID}/images/drive/list`]: {
            status: 409,
            body: { error: { code: "CONFLICT", message: "Bu bağlantı açılamadı.", issues: [] } },
          },
        },
      ),
    );
    renderAt(`/villalar/${ID}?tab=gorseller`);
    fireEvent.click(await screen.findByRole("button", { name: BUTTON }));
    expect(screen.getByText(/anahtarı henüz girilmemiş/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Google Drive linki"), { target: { value: LINK } });
    fireEvent.click(screen.getByRole("button", { name: "Fotoğrafları getir" }));
    expect(await screen.findByText("Bu bağlantı açılamadı.")).toBeTruthy();
  });

  it("fotoğraf alanına bırakılan ZIP pencereyi açar; kilitliyse ücretli olduğu yazar", async () => {
    const zip = new File(["bozuk"], "villa.zip", { type: "application/zip" });
    const drop = async () => {
      const zone = (await screen.findByText("Görselleri buraya sürükleyip bırakın")).closest(
        ".dropzone",
      )!;
      fireEvent.drop(zone, { dataTransfer: { types: ["Files"], files: [zip] } });
    };
    const calls = mockApi(base({ allowed: false, enabled: false, ready: true, whatsapp: null }));
    renderAt(`/villalar/${ID}?tab=gorseller`);
    await drop();
    expect(await screen.findByText("Bu özellik ücretlidir")).toBeTruthy();
    cleanup();
    mockApi(base());
    renderAt(`/villalar/${ID}?tab=gorseller`);
    await drop();
    expect(await screen.findByLabelText("Google Drive linki")).toBeTruthy();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });
});
