import { describe, expect, it } from "vitest";
import {
  decodeEntities,
  displayName,
  factsOf,
  type Names,
  type VillaTextInput,
} from "../src/villa-text/facts.ts";
import { locative } from "../src/villa-text/tr.ts";
import { writeVillaTexts } from "../src/villa-text/write.ts";

const n = (tr: string, de = tr, en = tr): Names => ({ tr, de, en });
const FEATURES = [
  "Wifi",
  "Açık Otopark",
  "Saç Kurutma Makinesi",
  "Sauna",
  "Hamam",
  "Sinema Odası",
  "Çocuk Oyun Alanı",
  "Barbekü",
  "Langırt",
  "Bilardo",
  "Masa Tenisi",
  "Korunaklı Havuz",
  "Spor Salonu",
  "Çift Jakuzi",
  "Jakuzi",
  "Havlu / Çarşaf",
  "Jeneratör",
  "Kapalı Havuzu Isıtmalı",
  "Geniş Bahçe",
  "Beyaz Eşya",
  "Merkezi Konum",
];
const TYPES = [
  "2027 Kiralık Villalar",
  "Muhafazakar Villalar",
  "Deniz Manzaralı Villalar",
  "Balayı Villaları",
  "Lüks Villalar",
  "Çocuk Havuzlu Villalar",
  "Kapalı Havuzlu Isıtmalı Villalar",
  "Doğa Manzaralı",
  "Ekonomik Villalar",
  "Geniş Aileye Uygun Villalar",
  "Evcil Hayvan İzinli",
  "Bungalov",
  "Apartlar",
];
const villa = (over: Partial<VillaTextInput> = {}): VillaTextInput => ({
  villaId: "v1",
  title: "Villa Fora",
  guests: 6,
  bedrooms: 3,
  bathrooms: 3,
  region: ["Antalya", "Kaş", "Kalkan", "Kızıltaş"],
  types: [],
  features: [],
  rules: [],
  inclusions: [],
  bedroomLayout: null,
  bathroomLayout: null,
  pools: [{ kind: "main", widthM: 3.5, lengthM: 5.5, depthM: 1.65, sheltered: false }],
  distances: [],
  checkInTime: null,
  checkOutTime: null,
  ...over,
});
const all = (input: VillaTextInput, variant = 0, length: "short" | "long" = "long") =>
  writeVillaTexts(input, { locales: ["de", "tr", "en"], length, variant });
const plain = (t: { sections: { text: string }[] }) => t.sections.map((s) => s.text).join(" ");

describe("villa yazısı", () => {
  it("yalnız kayıtlı bilgiyi yazar: havuzu, manzarası ve özelliği olmayan villada bunlar geçmez", () => {
    for (let v = 0; v < 8; v++) {
      const { texts, missing } = all(villa({ pools: [] }), v);
      for (const t of texts) {
        expect(plain(t) + t.seoTitle + t.seoDescription).not.toMatch(
          /pool|havuz|jacuzzi|whirlpool|jakuzi|sauna|meer(blick|\b)|deniz manzara|sea view|garten|bahçe/i,
        );
        expect(plain(t)).toContain("Villa Fora");
      }
      expect(missing.join()).toMatch(/Havuz.*Özellikler.*Mesafeler/);
    }
  });

  it("üç dilde kişi, oda, havuz ölçüsü ve bölgeyi o dilin kuralıyla yazar", () => {
    const [de, tr, en] = all(villa()).texts.map(plain);
    expect(de).toMatch(/bis zu 6 Personen/);
    expect(de).toMatch(/drei Schlafzimmer und drei Badezimmer/i);
    expect(de).toContain("5,5 × 3,5 m");
    expect(de).toContain("in Kızıltaş bei Kalkan");
    expect(tr).toMatch(/6 kişi/);
    expect(tr).toMatch(/Kalkan Kızıltaş'ta/);
    expect(en).toContain("5.5 × 3.5 m");
    expect(en).toMatch(/three bedrooms and three bathrooms/);
    // Kalkan villasında Kaş anlatılmaz.
    expect(de).not.toContain("Meis");
  });

  it("aynı deneme aynı yazıyı, başka deneme ve başka villa başka yazıyı verir", () => {
    const text = (id: string, v: number) => plain(all(villa({ villaId: id }), v).texts[0]!);
    expect(text("a", 0)).toBe(text("a", 0));
    expect(text("a", 1)).not.toBe(text("a", 0));
    expect(new Set(Array.from({ length: 40 }, (_, i) => text(`v${i}`, 0))).size).toBeGreaterThan(
      20,
    );
  });

  it("tek/çoğul ve ekler doğru: bir oda, bir özellik, bir dahil hizmet", () => {
    for (let v = 0; v < 6; v++) {
      const one = villa({
        guests: 1,
        bedrooms: 1,
        bathrooms: 1,
        features: [n("Sauna"), n("Barbekü")],
        inclusions: [n("Elektrik Kullanımı")],
      });
      const [de, tr, en] = all(one, v).texts.map(plain);
      expect(de).toMatch(/ein Schlafzimmer und ein Badezimmer/i);
      expect(de).not.toMatch(/(stehen|sorgen|gehören) (ein|eine) (Sauna|Grillplatz)/);
      expect(de).toContain("Im Preis enthalten ist Strom.");
      expect(en).toMatch(/one bedroom and one bathroom/);
      expect(tr).not.toContain("barbekü da ");
    }
    for (const [name, want] of [
      ["Kaş", "Kaş'ta"],
      ["Kalkan", "Kalkan'da"],
      ["Üzümlü", "Üzümlü'de"],
      ["Göcek", "Göcek'te"],
      ["İslamlar", "İslamlar'da"],
      ["Hisarönü", "Hisarönü'nde"],
      ["Çukurbağ Yarımadası", "Çukurbağ Yarımadası'nda"],
    ] as const)
      expect(locative(name)).toBe(want);
  });

  it("çelişki ve tekrar olmaz: çift jakuzi, evcil hayvan yasağı, kalabalık balayı villası", () => {
    const f = factsOf(
      villa({
        guests: 10,
        types: [n("Evcil Hayvan İzinli"), n("Balayı Villaları"), n("Çocuk Havuzlu Villalar")],
        features: [n("Çift Jakuzi"), n("Jakuzi"), n("Korunaklı Havuz"), n("Hamak", "Hängematte")],
        rules: [n("Bu Villada Evcil Hayvan Kabul Edilmiyor")],
        pools: [{ kind: "main", widthM: 350, lengthM: 800, depthM: 165, sheltered: false }],
      }),
    );
    expect(f.amenities).toEqual(["doubleJacuzzi"]);
    expect(f.traits.has("petsWelcome")).toBe(false);
    expect(f.sheltered).toBe(true);
    expect(f.pools.child).toBeTruthy();
    // Santim girilmiş havuz ölçüsü yazılmaz.
    expect(f.pools.main).toEqual({ width: null, length: null, depth: null });
    const texts = all(villa({ guests: 10, types: [n("Balayı Villaları")] })).texts;
    expect(plain(texts[0]!)).not.toMatch(/Flitterwochen|zu zweit/);
    // Tanınmayan özellik kendi adıyla kalır.
    expect(plain(all(villa({ features: [n("Hamak", "Hängematte")] })).texts[0]!)).toContain(
      "Weitere Ausstattung: Hängematte.",
    );
  });

  it("eski yazıda geçip panelde işaretli olmayanları hatırlatır", () => {
    const { hints } = writeVillaTexts(villa({ types: [n("Deniz Manzaralı Villalar")] }), {
      locales: ["de"],
      length: "long",
      variant: 0,
      oldTexts: [
        "Villa Hekim kısmi deniz manzarasına sahiptir. Yatak odas&amp;#305;nda bir jakuzisi bulunmaktadır.",
        "Der Poolbereich ist von außen nicht einsehbar.",
      ],
    });
    expect(hints).toEqual(["Jakuzi", "Korunaklı havuz"]);
  });

  it("adı düzeltir, HTML'i kaçırır", () => {
    expect(decodeEntities("Kalkan&amp;amp;amp;#039;ın")).toBe("Kalkan'ın");
    expect(displayName("VİLLA GOLD MOONLIGHT KÖRDERE")).toBe("Villa Gold Moonlight Kördere");
    expect(displayName("Villa kay")).toBe("Villa Kay");
    expect(displayName("Villa McDonald 2")).toBe("Villa McDonald 2");
    const [t] = all(villa({ title: "Villa <b>A</b> & B" })).texts;
    expect(t!.html).toContain("Villa &lt;b&gt;A&lt;/b&gt; &amp; B");
  });

  it("binlerce bileşimde yazı bozulmaz, arama metinleri sığar", () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const some = (list: string[], p: number) => list.filter(() => rnd() < p).map((x) => n(x));
    const regions = [
      ["Antalya", "Kaş"],
      ["Antalya", "Kaş", "Kalkan"],
      ["Antalya", "Kaş", "Kalkan", "Merkez"],
      ["Antalya", "Kaş", "Kalkan", "İslamlar"],
      ["Antalya", "Kaş", "Çukurbağ Yarımadası"],
      ["Muğla", "Fethiye", "Üzümlü"],
      ["Muğla", "Fethiye", "Karadere"],
      ["Antalya", "Kaş", "Patara", "Merkez"],
      [],
    ];
    const int = (max: number) => (rnd() < 0.15 ? null : 1 + Math.floor(rnd() * max));
    for (let i = 0; i < 1500; i++) {
      const input = villa({
        villaId: `r${i}`,
        title: rnd() < 0.2 ? "Villa Kalkan Panorama Deluxe Residence" : "Villa Ay",
        guests: int(16),
        bedrooms: int(8),
        bathrooms: int(8),
        region: regions[Math.floor(rnd() * regions.length)]!,
        types: some(TYPES, 0.3),
        features: some(FEATURES, rnd()),
        rules: some(["İç Mekanlarda Sigara İçilmez", "Parti Düzenlenemez"], 0.5),
        inclusions: some(["Giriş Temizliği", "İnternet", "Tüpgaz"], 0.5),
        pools: rnd() < 0.2 ? [] : villa().pools,
        distances:
          rnd() < 0.5 ? [] : [{ place: n("Havaalanı (Dalaman)"), value: 115.5, unit: "km" }],
        checkInTime: rnd() < 0.5 ? "16:00" : null,
        checkOutTime: rnd() < 0.5 ? "10:00" : null,
      });
      for (const length of ["short", "long"] as const)
        for (const t of all(input, i % 7, length).texts) {
          const body = plain(t);
          expect(body).not.toMatch(/undefined|null|NaN|\s\s|\s[.,]|\.\.|,,|: \.|\(\)/);
          for (const s of t.sections) expect(s.text).toMatch(/^\p{Lu}.*\.$/u);
          expect(t.seoTitle.length).toBeLessThanOrEqual(60);
          expect(t.seoTitle).not.toMatch(/undefined|null|\s\s|: $/);
          expect(t.seoDescription.length).toBeLessThanOrEqual(155);
          expect(t.seoDescription).toMatch(/^\p{Lu}.*\.$/u);
        }
    }
  });
});

describe("yatak düzeni cümlesi", () => {
  it("bir odadaki birden fazla yatak ve karışık odalar üç dilde doğru yazılır", () => {
    const [de, tr, en] = all(
      villa({
        bedroomLayout: [
          { double: 1, single: 0, count: 1 },
          { double: 0, single: 2, count: 1 },
          { double: 1, single: 0, count: 1 },
        ],
      }),
    ).texts.map(plain);
    expect(tr).toContain("2 odada çift kişilik yatak, 1 odada 2 tek kişilik yatak");
    expect(de).toContain("zwei mit Doppelbett und eines mit zwei Einzelbetten");
    expect(en).toContain("two with a double bed and one with two single beds");
  });
});
