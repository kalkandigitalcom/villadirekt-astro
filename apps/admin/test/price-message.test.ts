import { describe, expect, it } from "vitest";
import { parsePriceMessage } from "../src/features/villas/price-message.ts";

const read = (text: string, o: object = {}) =>
  parsePriceMessage(text, { today: "2026-12-24", ...o });
const rows = (text: string, o: object = {}) =>
  read(text, o).periods.map(
    (p) => `${p.firstNight} ${p.lastNight} ${p.nightlyMinor / 100} ${p.currency}`,
  );

const OWNER = `| Dönem                      | **2027 Gecelik** |
| -------------------------- | --------------: |
| **15 – 30 Nisan**          |    **3.500 TL** |
| **1 – 14 Mayıs**           |    **4.500 TL** |
| **15 Mayıs – 19 Mayıs 🐏** |    **7.500 TL** |
| **20 – 31 Mayıs**          |    **4.500 TL** |
| **1 – 14 Haziran**         |    **6.500 TL** |
| **15 – 30 Haziran**        |    **8.500 TL** |
| **1 – 31 Temmuz**          |   **9.500 TL** |
| **1 – 31 Ağustos**         |   **10.000 TL** |
| **1 – 15 Eylül**           |    **8.000 TL** |
| **16 – 30 Eylül**          |    **7.000 TL** |
| **1 – 15 Ekim**            |    **5.000 TL** |
| **16 – 31 Ekim**           |    **4.500 TL** |
| **1 – 30 Kasım**           |    **4.000 TL** |

minumum 3 gece kiralama süresi
7 gece altı temizlik ücreti 4.000₺
depozito 5 bin

komisyon oranı %20`;

describe("mesajdan fiyat okuma", () => {
  it("mal sahibinin tablosu ve şartları eksiksiz okunur", () => {
    const r = read(OWNER);
    expect(rows(OWNER)).toEqual([
      "2027-04-15 2027-04-30 3500 TRY",
      "2027-05-01 2027-05-14 4500 TRY",
      "2027-05-15 2027-05-19 7500 TRY",
      "2027-05-20 2027-05-31 4500 TRY",
      "2027-06-01 2027-06-14 6500 TRY",
      "2027-06-15 2027-06-30 8500 TRY",
      "2027-07-01 2027-07-31 9500 TRY",
      "2027-08-01 2027-08-31 10000 TRY",
      "2027-09-01 2027-09-15 8000 TRY",
      "2027-09-16 2027-09-30 7000 TRY",
      "2027-10-01 2027-10-15 5000 TRY",
      "2027-10-16 2027-10-31 4500 TRY",
      "2027-11-01 2027-11-30 4000 TRY",
    ]);
    expect(r.terms).toEqual({
      minimumStayNights: 3,
      cleaningFee: { minor: 400_000, currency: "TRY" },
      cleaningWaivedFromNights: 7,
      deposit: { minor: 500_000, currency: "TRY" },
      commissionPercent: 20,
    });
    expect([r.notes, r.errors, r.unread, r.yearGuessed]).toEqual([[], [], [], false]);
  });

  it("WhatsApp'ın farklı yazım biçimleri", () => {
    const want = ["2027-06-01 2027-06-15 6500 TRY", "2027-06-16 2027-06-30 8500 TRY"];
    for (const t of [
      "1-15 haziran 6500\n16-30 haziran 8500",
      "1 Haziran - 15 Haziran: 6.500₺\n16 Haziran - 30 Haziran: 8.500₺",
      "01.06.2027 - 15.06.2027 6500 TL\n16.06.2027-30.06.2027 8500 TL",
      "01/06 - 15/06 = 6.500 tl\n16/06 - 30/06 = 8.500 tl",
      "Haziran 1-15 → 6,5 bin\nHaziran 16-30 → 8,5 bin",
      "1 Haziran'dan 15 Haziran'a kadar 6500 tl, 16-30 haziran arası 8500 tl",
      "1-15 Haziran\n6.500 TL\n16-30 Haziran\n8.500 TL",
      "HAZİRAN\n1-15 6500 TL\n16-30 8500 TL",
      "6.500 TL 1-15 Haziran\n8.500 TL 16-30 Haziran",
      "1 – 15 Haz 6.500,00 TL\n16 – 30 Haz 8,500 TL",
    ])
      expect(rows(t), t).toEqual(want);
  });

  it("bütün ay, birleşik aylar, tek gece ve yıl geçişi", () => {
    expect(rows("Temmuz 9500 TL\nAğustos 10 bin")).toEqual([
      "2027-07-01 2027-07-31 9500 TRY",
      "2027-08-01 2027-08-31 10000 TRY",
    ]);
    expect(rows("Temmuz - Ağustos 250 €")).toEqual(["2027-07-01 2027-08-31 250 EUR"]);
    expect(rows("2027\n1-30 Aralık 3000 TL\n31 Aralık 9000 TL\n1-31 Ocak 2500 TL")).toEqual([
      "2027-12-01 2027-12-30 3000 TRY",
      "2027-12-31 2027-12-31 9000 TRY",
      "2028-01-01 2028-01-31 2500 TRY",
    ]);
    expect(rows("2027 fiyatları\n20 Aralık - 5 Ocak 8000 TL")).toEqual([
      "2027-12-20 2028-01-05 8000 TRY",
    ]);
  });

  it("yıl yazmıyorsa sıradaki sezon varsayılır ve bildirilir; seçilen yıl kullanılır", () => {
    const r = read("1-15 haziran 6500 tl");
    expect([r.yearGuessed, r.year]).toEqual([true, 2027]);
    expect(rows("1-15 haziran 6500 tl", { year: 2028 })).toEqual([
      "2028-06-01 2028-06-15 6500 TRY",
    ]);
    expect(rows("25-31 aralık 6500 tl")).toEqual(["2026-12-25 2026-12-31 6500 TRY"]);
  });

  it("aynı günde biten ve başlayan dönemler: o gün çıkış günü", () => {
    const t = "1-15 haziran 6500\n15-30 haziran 8500";
    expect(rows(t)).toEqual(["2027-06-01 2027-06-14 6500 TRY", "2027-06-15 2027-06-30 8500 TRY"]);
    expect(read(t).notes.join()).toContain("çıkış günü");
  });

  it("bayram satırı uzun dönemi böler; kısmi çakışma kaydı engeller", () => {
    expect(rows("1-31 Mayıs 4500 TL\nBayram 15-19 Mayıs 7500 TL")).toEqual([
      "2027-05-01 2027-05-14 4500 TRY",
      "2027-05-15 2027-05-19 7500 TRY",
      "2027-05-20 2027-05-31 4500 TRY",
    ]);
    expect(read("1-20 Mayıs 4500 TL\n15-31 Mayıs 7500 TL").errors).toHaveLength(1);
  });

  it("şartların farklı yazılışları", () => {
    expect(read("Depozito 5.000 TL, temizlik 3 bin, minimum 5 gece").terms).toEqual({
      deposit: { minor: 500_000, currency: "TRY" },
      cleaningFee: { minor: 300_000, currency: "TRY" },
      minimumStayNights: 5,
    });
    expect(read("temizlik 100€ 7 gece ve üzeri ücretsiz\nkomisyon 15\nön ödeme %30").terms).toEqual(
      {
        cleaningFee: { minor: 10_000, currency: "EUR" },
        cleaningWaivedFromNights: 7,
        commissionPercent: 15,
        prepaymentPercent: 30,
      },
    );
    expect(read("Havuz ısıtma günlük 1.500 TL").terms).toEqual({
      poolHeatingFee: { minor: 150_000, currency: "TRY" },
    });
  });

  it("okuyamadığını saklamaz: boşluk, okunmayan satır ve çift tutar bildirilir", () => {
    const r = read(
      "1-10 haziran 6500 tl\n15-30 haziran 8500 tl\nhavuz ısıtma haftalık 7000\n8 kişilik",
    );
    expect(r.notes.join()).toContain("11.06.2027 – 14.06.2027");
    expect(r.unread).toEqual(["havuz ısıtma haftalık 7000", "8 kişilik"]);
    expect(read("1-15 haziran 6500 tl 7000 tl").notes.join()).toContain("birden fazla tutar");
    expect(read("1-15 haziran").unread).toEqual(["1-15 haziran"]);
    expect(read("Merhaba, fiyatlarımız aşağıda").unread).toEqual([]);
    expect(rows("31-40 haziran 5000 tl")).toEqual([]);
  });

  it("kopyalanan mesajın saati, ismi ve telefonu fiyat sayılmaz", () => {
    const t =
      "[21:36, 24.12.2026] Ahmet Bey: 1-15 haziran 6500 tl\n[21:37, 24.12.2026] Ahmet Bey: 16-30 haziran 8500 tl\n0532 123 45 67";
    expect(rows(t)).toEqual(["2027-06-01 2027-06-15 6500 TRY", "2027-06-16 2027-06-30 8500 TRY"]);
    expect(read(t).unread).toEqual([]);
  });

  it("aya özel veya çift minimum gece tek alana yazılmaz, bildirilir", () => {
    expect(read("Temmuz ağustos minimum 7 gece").terms).toEqual({});
    expect(read("minimum 3 gece, yaz aylarında 7 gece").unread).toHaveLength(1);
    const r = read("1-15 haziran 6500 tl min 5 gece");
    expect(r.periods).toHaveLength(1);
    expect(r.terms).toEqual({});
    expect(r.notes.join()).toContain("minimum gece girilemez");
  });

  it("haftalık fiyat 7'ye bölünür, küsurat tam liraya yukarı yuvarlanır (mal sahibinin mesajı)", () => {
    const t = `Herkese Kolay Gelsin

Villa In Love Fiyat :

01 Nisan - 31 Mayıs 
18,950 TRY Haftalık

01 Haziran- 14 Haziran
28,950 TRY Haftalık

15 Haziran  - 15 Eylül 
35,950 TRY Haftalık

16 Eylül - 30 Eylül 
28,950 TRY Haftalık

01 Ekim - 31 Ekim 
18,950 TRY Haftalık

7 Gece Altı Temizlik : 750₺
Minumum Kiralama Süresi 4 Gece
Depozito : 2000 TL`;
    const r = read(t);
    expect(rows(t)).toEqual([
      "2027-04-01 2027-05-31 2708 TRY",
      "2027-06-01 2027-06-14 4136 TRY",
      "2027-06-15 2027-09-15 5136 TRY",
      "2027-09-16 2027-09-30 4136 TRY",
      "2027-10-01 2027-10-31 2708 TRY",
    ]);
    expect(r.periods[0]?.weeklyMinor).toBe(1_895_000);
    expect(r.terms).toEqual({
      cleaningFee: { minor: 75_000, currency: "TRY" },
      cleaningWaivedFromNights: 7,
      minimumStayNights: 4,
      deposit: { minor: 200_000, currency: "TRY" },
    });
    expect([r.unread, r.errors, r.yearGuessed]).toEqual([[], [], true]);
  });

  it("haftalığın farklı yazılışları; aynı mesajda gecelik ve haftalık karışabilir", () => {
    const want = ["2027-06-01 2027-06-15 4136 TRY"];
    for (const t of [
      "1-15 haziran haftalık 28.950 TL",
      "1-15 haziran 28.950 TL haftalık",
      "Haftalık fiyatlarımız\n1-15 haziran 28.950",
      "1-15 haziran 28.950\nfiyatlar haftalıktır",
      "| Dönem | 2027 Haftalık |\n| 1-15 haziran | 28.950 TL |",
      "28.950 TL haftalık 1-15 haziran",
      "1-15 haziran 7 gecelik 28.950 tl",
      "1-15 haziran haftası 28.950 tl",
    ])
      expect(rows(t), t).toEqual(want);
    expect(rows("1-15 haziran haftalık 28.950\n16-30 haziran gecelik 5.000")).toEqual([
      "2027-06-01 2027-06-15 4136 TRY",
      "2027-06-16 2027-06-30 5000 TRY",
    ]);
  });

  it("gecelik ve haftalık birlikte yazılmışsa gecelik alınır", () => {
    for (const t of [
      "1-15 haziran gecelik 4.500 TL haftalık 28.950 TL",
      "1-15 haziran haftalık 28.950 TL gecelik 4.500 TL",
      "Dönem | Gecelik | Haftalık\n1-15 haziran | 4.500 | 28.950",
      "1-15 haziran\n4.500 TL gecelik, 28.950 TL haftalık",
      "1-15 haziran 4.500 TL, haftalık 28.950 TL",
      "1-15 haziran haftalık 28.950 TL / 4.500 TL",
    ])
      expect(rows(t), t).toEqual(["2027-06-01 2027-06-15 4500 TRY"]);
  });

  it("aylık ve hafta sonu fiyatı gecelik sanılmaz, okunamadı diye gösterilir", () => {
    for (const t of [
      "1-30 haziran aylık 90.000 TL",
      "1-15 haziran hafta sonu 6.000 TL",
      "1-30 haziran\n90.000 TL aylık",
    ]) {
      expect(rows(t), t).toEqual([]);
      expect(read(t).unread, t).toHaveLength(1);
    }
  });

  it("fotoğraftan okunan metin: bölünmüş notlar birleşir, ? olan satır girilmez", () => {
    const t = `2027 Haftalık Fiyatlar
Tarih Aralığı | Haftalık Fiyat
15 - 30 Nisan | 24.500 TL
1 - 14 Mayıs | 3?.500 TL
Notlar:
Minimum kiralama
süresi: 3 gece
7 gece altı rezervasyonlarda
temizlik ücreti: 4.000 TL`;
    const r = read(t);
    expect(rows(t)).toEqual(["2027-04-15 2027-04-30 3500 TRY"]);
    expect(r.unread).toEqual(["1 - 14 Mayıs 3?.500 TL"]);
    expect(r.terms).toEqual({
      minimumStayNights: 3,
      cleaningFee: { minor: 400_000, currency: "TRY" },
      cleaningWaivedFromNights: 7,
    });
    expect(rows("1-15 haziran 6500 tl olur mu?")).toHaveLength(1);
  });

  it("gece sayısı geçen not, fiyatları haftalık yapmaz", () => {
    for (const note of [
      "7 gece altı kabul edilmez",
      "haftalık kiralamaya öncelik verilir",
      "7 geceden az olmaz",
    ])
      expect(rows(`1-15 haziran 6500 tl\n${note}`), note).toEqual([
        "2027-06-01 2027-06-15 6500 TRY",
      ]);
  });

  it("okunamayan gün veya şart tahmin edilmez", () => {
    const t = `Haftalık Fiyatlar
Tarih Aralığı Haftalık Fiyat
? - 14 Mayıs | 31.500 TL
? - ? Mayıs | 31.500 TL
1 - 14 Haziran | 45.500 TL
Minimum kiralama
süresi ? gece
7 gece altı rezervasyonlarda
temizlik ücreti 4.000 TL`;
    const r = read(t);
    expect(rows(t)).toEqual(["2027-06-01 2027-06-14 6500 TRY"]);
    expect(r.terms).toEqual({
      cleaningFee: { minor: 400_000, currency: "TRY" },
      cleaningWaivedFromNights: 7,
    });
    expect(r.unread).toHaveLength(3);
  });
});
