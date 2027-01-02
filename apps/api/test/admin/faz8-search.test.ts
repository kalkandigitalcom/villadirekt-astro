import { villas } from "@villa/db/schema";
import { eq } from "drizzle-orm";
import { bumpCache } from "../../src/http/cache.ts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createRegion,
  createVilla,
  expectStatus,
  json,
  saveBody,
  type VillaDoc,
} from "./fixtures.ts";
import {
  bootstrapSuperAdmin,
  createTestEnv,
  ensureSession,
  hasInfra,
  inviteUser,
  type LoggedIn,
  type TestEnv,
} from "./harness.ts";

/**
 * FAZ 8.2 — public villa araması ve liste fiyatları (ADR 0016 §8). Gerçek veritabanı + Redis; tek kullanımlık
 * test veritabanı (geliştirme verisine dokunulmaz).
 */
const Y = 2027;
const d = (m: number, day: number) =>
  `${Y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

interface Item {
  id: string;
  title: string;
  slug: string;
  path: string;
  fromNightlyMinor: number | null;
  stay: {
    nights: number;
    accommodationMinor: number;
    totalMinor: number;
    nightlyAverageMinor: number;
  } | null;
}
interface Result {
  items: Item[];
  total: number;
  page: number;
  perPage: number;
  dateError: string | null;
  applied: Record<string, unknown>;
}

describe.skipIf(!hasInfra)("Faz 8.2 — villa araması ve fiyat gösterimi", () => {
  let env: TestEnv;
  let root: LoggedIn;
  const ids: Record<string, string> = {};
  let featureId = "";

  const pub = (path: string) =>
    env.app.request(`/public/v1${path}`, { headers: { "x-real-ip": "198.51.100.20" } });
  const search = async (qs = "") =>
    json<Result>(await expectStatus(await pub(`/search/tr${qs ? `?${qs}` : ""}`), 200));
  const titles = (r: Result) => r.items.map((i) => i.title);

  async function villa(
    title: string,
    region: string | null,
    opts: {
      guests?: number | null;
      bedrooms?: number;
      price?: { amount: string; currency: "TRY" | "EUR" };
      minNights?: number;
      active?: boolean;
      changes?: Record<string, unknown>;
      sortOrder?: number;
    },
  ) {
    const v = await createVilla(root, title, region);
    const doc = await json<VillaDoc>(await root.client.get(`/villas/${v.id}`));
    if (opts.changes)
      await expectStatus(
        await root.client.put(`/villas/${v.id}`, saveBody(doc, opts.changes)),
        200,
      );
    await env.database.db
      .update(villas)
      .set({
        isActive: opts.active ?? true,
        maxGuests: opts.guests === undefined ? 6 : opts.guests,
        bedrooms: opts.bedrooms ?? 3,
        minimumStayNights: opts.minNights ?? null,
        sortOrder: opts.sortOrder ?? 0,
      })
      .where(eq(villas.id, v.id));
    if (opts.price)
      await expectStatus(
        await root.client.post(`/villas/${v.id}/prices`, {
          firstNight: d(1, 1),
          lastNight: d(12, 30),
          nightlyAmount: opts.price.amount,
          currency: opts.price.currency,
        }),
        201,
      );
    ids[title] = v.id;
    return v.id;
  }

  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
    await expectStatus(await root.client.put("/exchange-rates/EUR", { rate: "40" }), 200);
    const kalkan = await createRegion(root, "Kalkan");
    const kiziltas = await createRegion(root, "Kızıltaş", kalkan);
    const kas = await createRegion(root, "Kaş");
    // Villası olmayan bölge (yalnız pasif villa) filtre listesinde görünmez.
    const bos = await createRegion(root, "Boş Koy");
    const type = await json<{ id: string }>(
      await expectStatus(
        await root.client.post("/villa-types", {
          translations: [{ locale: "tr", name: "Lüks Villa" }],
        }),
        201,
      ),
    );
    // İkinci tip yalnız Kaş Villa'da; üçüncü tipin villası yok (filtre listesinde görünmez).
    const aile = await json<{ id: string }>(
      await expectStatus(
        await root.client.post("/villa-types", {
          translations: [{ locale: "tr", name: "Aile Villası" }],
        }),
        201,
      ),
    );
    await expectStatus(
      await root.client.post("/villa-types", {
        translations: [{ locale: "tr", name: "Boş Tip" }],
      }),
      201,
    );
    featureId = (
      await json<{ id: string }>(
        await expectStatus(
          await root.client.post("/features", { translations: [{ locale: "tr", name: "Jakuzi" }] }),
          201,
        ),
      )
    ).id;
    await villa("Deniz Villa", kiziltas, {
      guests: 8,
      bedrooms: 4,
      price: { amount: "5000", currency: "TRY" },
      sortOrder: 2,
      changes: {
        typeIds: [type.id],
        featureIds: [featureId],
        cleaningFeeMinor: 150_000,
        cleaningCurrency: "TRY",
        poolHeatingFeeMinor: 50_000,
        poolHeatingCurrency: "TRY",
        poolHeatingMonths: [1, 2, 3, 4, 5, 10, 11, 12],
        pools: [
          { kind: "main", widthM: 4, lengthM: 8, depthM: 1.5, sheltered: true, poolType: null },
          { kind: "child", widthM: 2, lengthM: 3, depthM: 0.5, sheltered: false, poolType: null },
        ],
      },
    });
    await villa("Orman Villa", kalkan, {
      guests: 4,
      bedrooms: 2,
      price: { amount: "100", currency: "EUR" },
      minNights: 5,
      sortOrder: 1,
    });
    await villa("Kaş Villa", kas, {
      guests: 6,
      price: { amount: "3000", currency: "TRY" },
      sortOrder: 3,
      changes: { typeIds: [aile.id] },
    });
    await villa("Taslak Villa", kas, { price: { amount: "1000", currency: "TRY" }, active: false });
    await villa("Fiyatsız Villa", kas, { guests: null, sortOrder: 4 });
    await villa("Pasif Koy Villa", bos, { active: false });
    await expectStatus(
      await root.client.post(`/villas/${ids["Kaş Villa"]}/blocks`, {
        firstNight: d(6, 10),
        lastNight: d(6, 19),
      }),
      201,
    );
  });
  afterAll(() => env?.close());
  beforeEach(async () => ensureSession(env, root));

  it("filtresiz: yalnız yayındaki villalar, önerilen sırada; başlangıç fiyatı TRY; iç başlık sızmaz", async () => {
    const r = await search();
    expect(titles(r)).toEqual(["Orman Villa", "Deniz Villa", "Kaş Villa", "Fiyatsız Villa"]);
    expect(r.total).toBe(4);
    const price = Object.fromEntries(r.items.map((i) => [i.title, i.fromNightlyMinor]));
    expect(price).toEqual({
      "Orman Villa": 400_000,
      "Deniz Villa": 500_000,
      "Kaş Villa": 300_000,
      "Fiyatsız Villa": null,
    });
    expect(r.items.every((i) => i.stay === null)).toBe(true);
    const raw = JSON.stringify(r);
    for (const leak of ["realTitle", "commission", "owner", "Taslak"])
      expect(raw).not.toContain(leak);
  });

  it("paneldeki seçim araması: aynı kurallar; fiyatı girilmiş taslak bulunur, fiyatsız taslak bulunmaz; esnek ayrı", async () => {
    type Pick = {
      id: string;
      realTitle: string;
      isActive: boolean;
      stay: { totalMinor: number } | null;
    };
    const find = async (qs = "") => {
      const r = await json<{ items: Pick[]; ids: string[]; total: number; flexible: Pick[] }>(
        await expectStatus(await root.client.get(`/shared-lists/search?${qs}`), 200),
      );
      expect(r.ids).toEqual(r.items.map((x) => x.id));
      return { ...r, names: r.items.map((x) => x.realTitle) };
    };
    const all = await find();
    expect(all.names.sort()).toEqual(
      ["Deniz Villa", "Fiyatsız Villa", "Kaş Villa", "Orman Villa", "Taslak Villa"].sort(),
    );
    expect((await find("status=passive")).names).toEqual(["Taslak Villa"]);
    expect((await find("search=deniz")).names).toEqual(["Deniz Villa"]);
    expect((await find(`features=${featureId}`)).names).toEqual(["Deniz Villa"]);
    const dates = `checkIn=${d(6, 10)}&checkOut=${d(6, 15)}`;
    const dated = await find(`${dates}&status=active`);
    expect(dated.names).toEqual(["Orman Villa", "Deniz Villa"]); // Kaş dolu, fiyatsız elenir
    expect(dated.items[1]?.stay?.totalMinor).toBe(2_650_000);
    // 18–21 Haziran: Kaş dolu, iki gün sonrası boş.
    const near = await find(`checkIn=${d(6, 18)}&checkOut=${d(6, 21)}&flex=1&status=active`);
    expect(near.names).not.toContain("Kaş Villa");
    expect(near.flexible.map((x) => x.realTitle)).toEqual(["Kaş Villa"]);

    // Müşteri: seçilen tarihlerin toplamı; dolu olan "taken", yakın günü boş olan "nearby".
    const made = await json<{ path: string; token: string }>(
      await expectStatus(
        await root.client.post("/shared-lists", {
          villaIds: [ids["Kaş Villa"], ids["Deniz Villa"], ids["Orman Villa"]],
          checkIn: d(6, 18),
          checkOut: d(6, 21),
          guests: 4,
          expiresIn: "3d",
        }),
        201,
      ),
    );
    const seen = await json<{
      checkIn: string;
      guests: number;
      villas: { title: string; availability: string; stay: { totalMinor: number } | null }[];
    }>(await expectStatus(await pub(`/shared-lists/tr/${made.token}`), 200));
    expect(seen).toMatchObject({ checkIn: d(6, 18), guests: 4 });
    expect(seen.villas.map((v) => [v.title, v.availability, v.stay?.totalMinor])).toEqual([
      ["Kaş Villa", "nearby", undefined],
      ["Deniz Villa", "free", 1_650_000],
      ["Orman Villa", "taken", undefined], // en az 5 gece
    ]);
    for (const bad of [
      { checkIn: d(6, 18) },
      { checkIn: d(6, 21), checkOut: d(6, 18) },
      { locale: "xx" },
    ])
      expect(
        (await root.client.post("/shared-lists", { villaIds: [ids["Deniz Villa"]], ...bad }))
          .status,
      ).toBe(400);
  });

  it("bölge alt ağacı, tip, özellik, havuz, kişi ve yatak odası", async () => {
    expect(titles(await search("region=kalkan"))).toEqual(["Orman Villa", "Deniz Villa"]);
    expect(titles(await search("region=kiziltas"))).toEqual(["Deniz Villa"]);
    // Çoklu bölge: virgülle; herhangi birindeki villalar (alt bölgeler dahil), geçersiz slug atılır.
    const multi = await search("region=kiziltas,kas,yok-boyle");
    expect(titles(multi).sort()).toEqual(["Deniz Villa", "Fiyatsız Villa", "Kaş Villa"]);
    expect(multi.applied).toMatchObject({
      region: null,
      regions: [
        { slug: "kiziltas", name: "Kızıltaş" },
        { slug: "kas", name: "Kaş" },
      ],
    });
    expect((await search("region=kas")).applied).toMatchObject({
      region: { slug: "kas", name: "Kaş" },
      regions: [{ slug: "kas", name: "Kaş" }],
    });
    expect(titles(await search("type=luks-villa"))).toEqual(["Deniz Villa"]);
    // Çoklu tip AND: villa seçilen tiplerin hepsine sahip olmalı (Deniz yalnız Lüks, Kaş yalnız Aile).
    const multiType = await search("type=luks-villa,aile-villasi,yok");
    expect(titles(multiType)).toEqual([]);
    expect(multiType.applied).toMatchObject({
      type: null,
      types: [
        { slug: "luks-villa", name: "Lüks Villa" },
        { slug: "aile-villasi", name: "Aile Villası" },
      ],
    });
    expect(titles(await search(`features=${featureId}`))).toEqual(["Deniz Villa"]);
    for (const f of ["childPool=1", "shelteredPool=1", "heatedPool=1"])
      expect(titles(await search(f))).toEqual(["Deniz Villa"]);
    expect(titles(await search("indoorPool=1"))).toEqual([]);
    expect(titles(await search("guests=6"))).toEqual(["Deniz Villa", "Kaş Villa"]);
    expect(titles(await search("bedrooms=4"))).toEqual(["Deniz Villa"]);
  });

  it("tarih: dolu villa, minimum konaklama ve fiyatsız villa elenir; toplam fiyat teklif motoruyla aynı", async () => {
    const r = await search(`checkIn=${d(6, 10)}&checkOut=${d(6, 15)}`);
    expect(titles(r)).toEqual(["Orman Villa", "Deniz Villa"]);
    const deniz = r.items.find((i) => i.title === "Deniz Villa");
    expect(deniz?.stay).toEqual({
      nights: 5,
      accommodationMinor: 2_500_000,
      cleaningMinor: 150_000,
      totalMinor: 2_650_000,
      totalBeforeDiscountMinor: 2_650_000,
      nightlyAverageMinor: 500_000,
    });
    expect(r.applied).toMatchObject({ checkIn: d(6, 10), checkOut: d(6, 15) });

    // Aynı tarihler için teklif ucu aynı konaklama ve temizlik tutarını verir
    const quote = await json<{
      fullPayment: { accommodationMinor: number; cleaningMinor: number };
    }>(
      await expectStatus(
        await env.app.request("/public/v1/quote", {
          method: "POST",
          headers: { "content-type": "application/json", "x-real-ip": "198.51.100.20" },
          body: JSON.stringify({
            villaId: deniz?.id,
            checkIn: d(6, 10),
            checkOut: d(6, 15),
            poolHeating: false,
          }),
        }),
        200,
      ),
    );
    expect(quote.fullPayment.accommodationMinor + quote.fullPayment.cleaningMinor).toBe(
      deniz?.stay?.totalMinor,
    );

    // 3 gece: Orman Villa'nın minimumu 5
    expect(titles(await search(`checkIn=${d(6, 10)}&checkOut=${d(6, 13)}`))).toEqual([
      "Deniz Villa",
    ]);
  });

  it("esnek tarih (flex): ana tarihte dolu, ±3 gün içinde boş villa ayrı listede; ana tarih/toplam değişmez", async () => {
    const qs = `checkIn=${d(6, 17)}&checkOut=${d(6, 20)}`;
    const plain = await search(qs);
    expect(titles(plain)).toEqual(["Deniz Villa"]);
    expect(plain).toMatchObject({ flexible: [], flexibleCount: 0 });
    const r = await search(`${qs}&flex=1`);
    // Kaş Villa 10–19 Haziran gecesi dolu: 20 Haziran girişli pencere boş → esnek sonuç (fiyatsız).
    expect(titles(r)).toEqual(["Deniz Villa"]);
    expect(r.total).toBe(1);
    expect(r).toMatchObject({ flexibleCount: 1 });
    expect((r as unknown as { flexible: Item[] }).flexible.map((v) => [v.title, v.stay])).toEqual([
      ["Kaş Villa", null],
    ]);
    expect(r.applied).toMatchObject({ flex: true, checkIn: d(6, 17), checkOut: d(6, 20) });
    // ±3 gün içinde hiç boş pencere yoksa esnek sonuç yok (Kaş 10–19 dolu; 12–15 aramasında 9–12 / 15–18 dolu).
    expect(await search(`checkIn=${d(6, 13)}&checkOut=${d(6, 16)}&flex=1`)).toMatchObject({
      flexibleCount: 0,
    });
    // Tarihsiz esnek arama etkisiz; çocuk sayısı toplamdan küçük tutulur.
    expect((await search("flex=1")).applied).toMatchObject({ flex: false });
    expect((await search("guests=3&children=5")).applied).toMatchObject({ guests: 3, children: 2 });
    expect((await search("children=2")).applied).toMatchObject({ guests: null, children: 0 });
  });

  it("sayfa boyutu 12/30/50/100 (geçersiz → 12); sayfa toplamı aşarsa son sayfa", async () => {
    expect((await search("pageSize=30")).perPage).toBe(30);
    expect((await search("pageSize=7")).perPage).toBe(12);
    expect(await search("page=9")).toMatchObject({ page: 1, total: 4 });
  });

  it("kapasite sıralaması artan/azalan; kapasitesi bilinmeyen sonda", async () => {
    expect(titles(await search("sort=capacity_asc"))).toEqual([
      "Orman Villa",
      "Kaş Villa",
      "Deniz Villa",
      "Fiyatsız Villa",
    ]);
  });

  it("fiyat aralığı ve sıralama; ters aralık düzeltilir; fiyatsız villa fiyat sıralamasında sonda", async () => {
    expect(titles(await search("priceMax=4000"))).toEqual(["Orman Villa", "Kaş Villa"]);
    expect(titles(await search("priceMin=4000&priceMax=5000&sort=price_desc"))).toEqual([
      "Deniz Villa",
      "Orman Villa",
    ]);
    expect((await search("priceMin=5000&priceMax=4000")).applied).toMatchObject({
      priceMin: 4000,
      priceMax: 5000,
    });
    expect(titles(await search("sort=price_asc"))).toEqual([
      "Kaş Villa",
      "Orman Villa",
      "Deniz Villa",
      "Fiyatsız Villa",
    ]);
    expect(titles(await search("sort=capacity_desc"))).toEqual([
      "Deniz Villa",
      "Kaş Villa",
      "Orman Villa",
      "Fiyatsız Villa",
    ]);
  });

  it("geçersiz parametre hata değil, yok sayılır; tarih hatası açıklanır", async () => {
    const r = await search("guests=abc&region=yok-boyle-bolge&features=x,y&sort=zz&page=-3");
    expect(r.total).toBe(4);
    expect(r.applied).toMatchObject({
      guests: null,
      region: null,
      features: [],
      sort: "recommended",
    });
    expect((await search(`checkIn=${d(6, 10)}`)).dateError).toMatch(/birlikte/);
    expect((await search("checkIn=2020-01-01&checkOut=2020-01-05")).dateError).toMatch(/geçmiş/);
    expect((await search(`checkIn=${d(6, 15)}&checkOut=${d(6, 10)}`)).dateError).toMatch(/sonra/);
    const bad = await search(
      `checkIn=${d(6, 10)}&checkOut=${Number(d(6, 10).slice(0, 4)) + 1}-05-01`,
    );
    expect(bad.dateError).toMatch(/En fazla/);
    expect(bad.applied).toMatchObject({ checkIn: null, checkOut: null });
  });

  it("sayfalama gerçek toplamla; olmayan dil 404", async () => {
    const r = await search("pageSize=12&page=2");
    expect(r).toMatchObject({ total: 4, page: 1 });
    expect((await pub("/search/de")).status).toBe(404);
    expect((await pub("/search/x1")).status).toBe(404);
  });

  it("filtre seçenekleri: bölgeler ağaç sırasında derinlikle; tipler ve özellikler", async () => {
    const f = await json<{
      regions: { slug: string; name: string; depth: number }[];
      types: { slug: string }[];
      features: { id: string; name: string }[];
    }>(await expectStatus(await pub("/search/tr/filters"), 200));
    // Villa sayısı alt bölgeleri kapsar (Kalkan: Orman + Kızıltaş'taki Deniz); pasif villa sayılmaz.
    expect(f.regions).toEqual([
      { slug: "kalkan", name: "Kalkan", depth: 0, villaCount: 2 },
      { slug: "kiziltas", name: "Kızıltaş", depth: 1, villaCount: 1 },
      { slug: "kas", name: "Kaş", depth: 0, villaCount: 2 },
    ]);
    expect(f.types.map((t) => t.slug).sort()).toEqual(["aile-villasi", "luks-villa"]);
    expect(f.features).toEqual([{ id: featureId, name: "Jakuzi" }]);
  });

  it("bölge listesi ve villa detayı başlangıç fiyatını gösterir", async () => {
    const region = await json<{ villas: Item[] }>(
      await expectStatus(await pub("/regions/tr/kalkan"), 200),
    );
    expect(region.villas.map((v) => [v.title, v.fromNightlyMinor])).toEqual([
      ["Orman Villa", 400_000],
      ["Deniz Villa", 500_000],
    ]);
    const deniz = (await search("region=kiziltas")).items[0];
    const detail = await json<{
      fromNightlyMinor: number | null;
      pricePeriods: { firstNight: string; lastNight: string; nightlyMinor: number }[];
      rates: Record<string, number>;
    }>(await expectStatus(await pub(`/villas/tr/${deniz?.slug}`), 200));
    expect(detail.fromNightlyMinor).toBe(500_000);
    // Fiyat tablosu: dönem başına gecelik TRY (son gece dahil).
    expect(detail.pricePeriods).toHaveLength(1);
    expect(detail.pricePeriods[0]).toMatchObject({ lastNight: d(12, 30), nightlyMinor: 500_000 });
    // Para birimi seçimi için yalnız tanımlı kurlar (testte EUR = 40).
    expect(detail.rates).toEqual({ EUR: 40 });
    // Site ayarı da kurları taşır (başlıktaki para birimi seçici için).
    const site = await json<{ rates: Record<string, number> }>(
      await expectStatus(await pub("/site/tr"), 200),
    );
    expect(site.rates).toEqual({ EUR: 40 });
  });

  it("başlık araması: villa adıyla (Türkçe/büyük-küçük harf duyarsız), önce adla başlayanlar; kısa sorgu boş", async () => {
    type R = {
      items: { title: string; path: string; image: unknown; regionName: string | null }[];
    };
    const q = async (text: string) =>
      json<R>(
        await expectStatus(await pub(`/search/tr/villas?q=${encodeURIComponent(text)}`), 200),
      );
    expect((await q("d")).items).toEqual([]);
    const all = (await search("")).items.map((x) => x.title);
    const first = all[0]!;
    const part = first.slice(1, 4).toLocaleUpperCase("tr");
    const res = await q(part);
    expect(res.items.map((x) => x.title)).toContain(first);
    expect(res.items[0]).toHaveProperty("path");
    expect((await q("%_%")).items).toEqual([]);
    // Gerçek adla da bulunur; yanıtta gerçek ad yer almaz.
    const target = (await search("")).items[0]!;
    await env.database.db
      .update(villas)
      .set({ realTitle: "Gizli Çınar Evi" })
      .where(eq(villas.id, target.id));
    const byReal = await q("cinar ev");
    expect(byReal.items.map((x) => x.title)).toEqual([target.title]);
    expect(JSON.stringify(byReal)).not.toContain("Çınar");
  });

  it("ek ücretler: TL'ye çevrilmiş temizlik (ücretsiz gece eşiğiyle), depozito ve havuz ısıtma; tanımsız null", async () => {
    const deniz = (await search("region=kiziltas")).items[0];
    await env.database.db
      .update(villas)
      .set({
        cleaningFeeMinor: 50_000,
        cleaningCurrency: "EUR",
        cleaningWaivedFromNights: 7,
        depositMinor: 1_000_000,
        depositCurrency: "TRY",
        poolHeatingFeeMinor: null,
      })
      .where(eq(villas.id, deniz!.id));
    await bumpCache(env.services.redis, "villas");
    const detail = await json<{ fees: Record<string, unknown> }>(
      await expectStatus(await pub(`/villas/tr/${deniz?.slug}`), 200),
    );
    expect(detail.fees).toEqual({
      cleaningMinor: 2_000_000, // 500 € × 40
      cleaningFreeFromNights: 7,
      depositMinor: 1_000_000,
      poolHeatingNightlyMinor: null,
      poolHeatingMonths: null,
    });
  });

  it("özellik ikonları: boşsa addan öneri; seçilen ikon ve site ayarındaki renk/boyut detayda; geçersiz ikon 400", async () => {
    type Detail = {
      featureItems: { name: string; icon: string }[];
      featureIconStyle: { color: string; size: number };
    };
    const deniz = (await search("region=kiziltas")).items[0];
    const detail = async () =>
      json<Detail>(await expectStatus(await pub(`/villas/tr/${deniz?.slug}`), 200));
    expect((await detail()).featureItems).toEqual([{ name: "Jakuzi", icon: "bath" }]);
    expect((await detail()).featureIconStyle).toEqual({ color: "#5f5a54", size: 24 });
    expect((await root.client.patch(`/features/${featureId}`, { icon: "yok-boyle" })).status).toBe(
      400,
    );
    const saved = await json<{ icon: string | null }>(
      await expectStatus(await root.client.patch(`/features/${featureId}`, { icon: "flame" }), 200),
    );
    expect(saved.icon).toBe("flame");
    expect((await detail()).featureItems).toEqual([{ name: "Jakuzi", icon: "flame" }]);
    // Site ayarı: renk ve boyut.
    const settings = await json<Record<string, unknown> & { updatedAt: string }>(
      await expectStatus(await root.client.get("/settings"), 200),
    );
    const { updatedAt, ...rest } = settings;
    const body = Object.fromEntries(
      Object.entries(rest).filter(([k]) =>
        [
          "siteName",
          "contactEmail",
          "contactPhone",
          "contactAddress",
          "mailFromAddress",
          "mailFromName",
          "defaultLocale",
          "multilingualEnabled",
          "prepaymentPercent",
          "maxStayNights",
          "orphanGapRuleEnabled",
          "heroEnabled",
          "heroPrimaryCtaHref",
          "heroSecondaryCtaHref",
          "watermarkEnabled",
          "watermarkOpacity",
          "watermarkPosition",
          "watermarkSizePercent",
          "translations",
        ].includes(k),
      ),
    );
    expect(
      (
        await root.client.put("/settings", {
          ...body,
          expectedUpdatedAt: updatedAt,
          featureIconColor: "red",
        })
      ).status,
    ).toBe(400);
    await expectStatus(
      await root.client.put("/settings", {
        ...body,
        expectedUpdatedAt: updatedAt,
        featureIconColor: "#0E6B6B",
        featureIconSize: 28,
      }),
      200,
    );
    expect((await detail()).featureIconStyle).toEqual({ color: "#0E6B6B", size: 28 });
    await expectStatus(await root.client.patch(`/features/${featureId}`, { icon: null }), 200);
    expect((await detail()).featureItems[0]?.icon).toBe("bath");
  });

  it("indirim: kartta en yakın dönem ve oran, anasayfada İndirimli villalar; tablo ve takvimde indirimsiz fiyat", async () => {
    const id = ids["Deniz Villa"]!;
    type Deal = { firstNight: string; lastNight: string; percent: number | null } | null;
    type Card = Item & { discount: Deal };
    const home = async () =>
      json<{ deals: Card[] }>(await expectStatus(await pub("/home/tr"), 200));
    const add = async (body: object) =>
      expectStatus(await root.client.post(`/villas/${id}/discounts`, body), 201);
    expect((await home()).deals).toEqual([]);

    await add({ firstNight: d(9, 1), lastNight: d(9, 10), kind: "percent", percent: 20 });
    // Fiyatı yükselten özel fiyat indirim sayılmaz.
    await add({
      firstNight: d(8, 1),
      lastNight: d(8, 5),
      kind: "fixed",
      fixedAmount: "9000",
      fixedCurrency: "TRY",
    });
    const sept = {
      firstNight: d(9, 1),
      lastNight: d(9, 10),
      percent: 20,
      nightlyMinor: 400_000,
      baseNightlyMinor: 500_000,
    };
    const deals = (await home()).deals;
    expect(deals.map((v) => [v.title, v.discount])).toEqual([["Deniz Villa", sept]]);
    const list = (await search()).items as Card[];
    expect(list.find((v) => v.id === id)?.discount).toEqual(sept);
    expect(list.filter((v) => v.id !== id).every((v) => v.discount === null)).toBe(true);

    const slug = list.find((v) => v.id === id)!.slug;
    const detail = await json<{ pricePeriods: Record<string, unknown>[] }>(
      await expectStatus(await pub(`/villas/tr/${slug}`), 200),
    );
    expect(detail.pricePeriods.filter((p) => p["baseNightlyMinor"])).toEqual([
      {
        firstNight: d(9, 1),
        lastNight: d(9, 10),
        nightlyMinor: 400_000,
        baseNightlyMinor: 500_000,
      },
    ]);
    const cal = await json<{ nightly: Record<string, unknown>[] }>(
      await expectStatus(await pub(`/villas/${id}/availability`), 200),
    );
    expect(cal.nightly.filter((r) => r["baseNightlyMinor"])).toEqual([
      { checkIn: d(9, 1), checkOut: d(9, 11), nightlyMinor: 400_000, baseNightlyMinor: 500_000 },
    ]);

    // Dönem tamamen dolunca gösterilmez; sıradaki indirime geçilir.
    await add({
      firstNight: d(10, 1),
      lastNight: d(10, 3),
      kind: "fixed",
      fixedAmount: "3750",
      fixedCurrency: "TRY",
    });
    await expectStatus(
      await root.client.post(`/villas/${id}/blocks`, {
        firstNight: d(9, 1),
        lastNight: d(9, 10),
      }),
      201,
    );
    await bumpCache(env.services.redis, "villas");
    expect((await home()).deals[0]?.discount).toEqual({
      firstNight: d(10, 1),
      lastNight: d(10, 3),
      percent: 25,
      nightlyMinor: 375_000,
      baseNightlyMinor: 500_000,
    });
  });

  it("anasayfa villaları: otomatik sıra numarasıyla; elle seçimde yalnız seçilenler, verilen sırayla", async () => {
    type View = {
      auto: { id: string }[];
      mode: string;
      items: { id: string; title: string; hidden: string | null; missingLocales: string[] }[];
    };
    const home = async () =>
      (await json<{ villas: Item[] }>(await expectStatus(await pub("/home/tr"), 200))).villas.map(
        (v) => v.title,
      );
    const put = (mode: string, villaIds: string[]) =>
      root.client.put("/homepage-villas", { mode, villaIds });
    const auto = await home();
    expect(auto.length).toBeGreaterThan(2);
    const [kas, deniz, orman] = [ids["Kaş Villa"]!, ids["Deniz Villa"]!, ids["Orman Villa"]!];

    // Otomatikken seçim saklanır ama siteyi değiştirmez.
    await expectStatus(await put("auto", [orman]), 200);
    expect(await home()).toEqual(auto);

    const saved = await json<View>(await expectStatus(await put("manual", [kas, deniz]), 200));
    expect(saved).toMatchObject({ mode: "manual", items: [{ id: kas }, { id: deniz }] });
    expect(await home()).toEqual(["Kaş Villa", "Deniz Villa"]);
    await expectStatus(await put("manual", [deniz, orman, kas]), 200);
    expect(await home()).toEqual(["Deniz Villa", "Orman Villa", "Kaş Villa"]);

    // Yayından kalkan villa sitede çıkmaz, panelde nedeni görünür.
    await env.database.db.update(villas).set({ isActive: false }).where(eq(villas.id, orman));
    await bumpCache(env.services.redis, "villas");
    expect(await home()).toEqual(["Deniz Villa", "Kaş Villa"]);
    const seen = await json<View>(await root.client.get("/homepage-villas"));
    expect(seen.items.map((v) => v.hidden)).toEqual([null, "draft", null]);
    // Önizleme: otomatikte çıkacaklar (yayında olmayan yok)
    expect(seen.auto.map((v) => v.id)).toHaveLength(auto.length - 1);
    expect(seen.auto.map((v) => v.id)).not.toContain(orman);
    await env.database.db.update(villas).set({ isActive: true }).where(eq(villas.id, orman));

    // Boş seçim bölümü gizler; tekrar eden, bilinmeyen ve fazla villa reddedilir.
    await expectStatus(await put("manual", []), 200);
    expect(await home()).toEqual([]);
    expect((await put("manual", [kas, kas])).status).toBe(400);
    expect((await put("manual", ["00000000-0000-4000-8000-000000000000"])).status).toBe(409);
    await expectStatus(await put("auto", []), 200);
    expect(await home()).toEqual(auto);
    const viewer = await inviteUser(env, root.client, "anasayfa-izle@example.com", ["viewer"]);
    expect(
      (await viewer.client.put("/homepage-villas", { mode: "auto", villaIds: [] })).status,
    ).toBe(403);
  });

  it("indirimli villalar: adaylar yalnız indirimi olanlar; elle seçim sırası, indirimsizi gizler, en çok 12", async () => {
    type View = { items: { id: string; hidden: string | null; discount: unknown }[] };
    const home = async () =>
      (await json<{ deals: Item[] }>(await expectStatus(await pub("/home/tr"), 200))).deals.map(
        (v) => v.title,
      );
    const put = (mode: string, villaIds: string[]) =>
      root.client.put("/homepage-villas/deals", { mode, villaIds });
    const [kas, deniz, orman] = [ids["Kaş Villa"]!, ids["Deniz Villa"]!, ids["Orman Villa"]!];
    await expectStatus(
      await root.client.post(`/villas/${kas}/discounts`, {
        firstNight: d(8, 1),
        lastNight: d(8, 9),
        kind: "percent",
        percent: 10,
      }),
      201,
    );
    await bumpCache(env.services.redis, "villas");
    const auto = await home();
    expect(auto).toEqual(["Kaş Villa", "Deniz Villa"]);
    expect(
      (await json<{ auto: { id: string }[] }>(await root.client.get("/homepage-villas/deals")))
        .auto,
    ).toMatchObject([{ id: kas }, { id: deniz }]);
    const candidates = await json<View>(await root.client.get("/homepage-villas/deals/candidates"));
    expect(candidates.items.map((v) => v.id)).toEqual([kas, deniz]);
    expect(candidates.items[0]?.discount).toEqual({
      firstNight: d(8, 1),
      lastNight: d(8, 9),
      percent: 10,
    });

    const saved = await json<View>(
      await expectStatus(await put("manual", [deniz, orman, kas]), 200),
    );
    expect(saved.items.map((v) => v.hidden)).toEqual([null, "no_discount", null]);
    expect(await home()).toEqual(["Deniz Villa", "Kaş Villa"]);
    // "Villalar" bölümünün seçimi ayrıdır.
    expect(await json(await root.client.get("/homepage-villas"))).toMatchObject({
      mode: "auto",
      items: [],
    });
    await expectStatus(await put("manual", []), 200);
    expect(await home()).toEqual([]);
    const many = Array.from({ length: 13 }, () => crypto.randomUUID());
    expect((await put("manual", many)).status).toBe(400);
    await expectStatus(await put("auto", []), 200);
    expect(await home()).toEqual(auto);
  });

  it("kısa süreli tarihler: iki dolu tarih arası 2–6 gece; toplam fiyat aramayla aynı, süzgeç ve sayılar", async () => {
    type Stay = Item & { checkIn: string; checkOut: string };
    type Page = {
      total: number;
      months: { month: string; nights: { nights: number; villas: number }[] }[];
      items: Stay[];
      applied: { month: string | null };
    };
    const get = async (qs = "") => {
      await bumpCache(env.services.redis, "short-gaps");
      return json<Page>(await expectStatus(await pub(`/short-stays/tr${qs}`), 200));
    };
    const block = async (title: string, firstNight: string, lastNight: string) =>
      expectStatus(
        await root.client.post(`/villas/${ids[title]}/blocks`, { firstNight, lastNight }),
        201,
      );
    const rows = (p: Page) => p.items.map((i) => [i.title, i.checkIn, i.checkOut]);
    // En az 5 gece şartlı villada 3 gecelik boşluk + aynı villada ikinci boşluk (2 gece).
    await block("Orman Villa", d(2, 1), d(2, 9));
    await block("Orman Villa", d(2, 13), d(2, 20));
    await block("Orman Villa", d(2, 23), d(2, 26));
    await block("Deniz Villa", d(2, 1), d(2, 14));
    await block("Deniz Villa", d(2, 18), d(2, 20));
    // Fiyatı olmayan villanın boşluğu satılamaz: görünmez.
    await block("Fiyatsız Villa", d(2, 1), d(2, 9));
    await block("Fiyatsız Villa", d(2, 13), d(2, 20));

    const feb = await get("?month=2");
    expect(feb.applied.month).toBe(d(2, 1));
    expect(rows(feb)).toEqual([
      ["Orman Villa", d(2, 10), d(2, 13)],
      ["Deniz Villa", d(2, 15), d(2, 18)],
      ["Orman Villa", d(2, 21), d(2, 23)],
    ]);
    const counts = feb.months.find((m) => m.month === d(2, 1))!.nights;
    expect(counts.map((n) => [n.nights, n.villas])).toEqual([
      [2, 1],
      [3, 2],
      [4, 0],
      [5, 0],
      [6, 0],
    ]);
    expect(feb.months.length).toBeGreaterThanOrEqual(6);
    const three = await get("?month=2&nights=3");
    expect(three.total).toBe(2);
    // Toplam, tarihli aramayla aynı motordan gelir ve form bu tarihleri kabul eder.
    const found = (await search(`checkIn=${d(2, 10)}&checkOut=${d(2, 13)}`)).items;
    expect(found.find((i) => i.title === "Orman Villa")?.stay).toEqual(three.items[0]?.stay);
    const quote = await env.app.request("/public/v1/quote", {
      method: "POST",
      headers: { "content-type": "application/json", "x-real-ip": "198.51.100.20" },
      body: JSON.stringify({ villaId: ids["Orman Villa"], checkIn: d(2, 10), checkOut: d(2, 13) }),
    });
    expect(await json(await expectStatus(quote, 200))).toMatchObject({ bookable: true });

    expect(rows(await get("?month=2&guests=6"))).toEqual([["Deniz Villa", d(2, 15), d(2, 18)]]);
    expect((await get("?month=2&region=kalkan")).total).toBe(3);
    expect((await get("?month=2&region=kas")).total).toBe(0);
    expect((await get("?month=9")).total).toBe(0);
    // Boşluk dolunca listeden düşer.
    await block("Orman Villa", d(2, 10), d(2, 12));
    expect((await get("?month=2&nights=3")).total).toBe(1);
  });
});
