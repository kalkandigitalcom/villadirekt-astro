import { describe, expect, it } from "vitest";
import { calendarDate } from "../../src/calendar/calendar-date.ts";
import { readWhatsappMessage, splitPastedMessages } from "../../src/whatsapp/parse.ts";

const today = calendarDate("2027-01-01");
const read = (t: string, d = today) => {
  const r = readWhatsappMessage(t, d);
  return [r.kind, ...r.ranges.map((x) => `${x.start}/${x.end}${x.sure ? "" : "?"}`)].join(" ");
};

describe("WhatsApp mesajını okuma", () => {
  it.each([
    ["5-10 Temmuz kapatalım", "close 2027-07-05/2027-07-10"],
    ["5 - 10 TEMMUZ DOLU", "close 2027-07-05/2027-07-10"],
    ["05–10 temmuz satıldı 🙏", "close 2027-07-05/2027-07-10"],
    ["5-10temmuz kapalı", "close 2027-07-05/2027-07-10"],
    ["5/10 Temmuz kapatabilir misiniz?", "close 2027-07-05/2027-07-10"],
    ["Merhaba, 28 Temmuz - 3 Ağustos kapatalım lütfen", "close 2027-07-28/2027-08-03"],
    ["28-3 ağustos kapatalım", "close 2027-07-28/2027-08-03"],
    ["5 Temmuz'dan 10 Temmuz'a kadar kapatalım", "close 2027-07-05/2027-07-10"],
    ["5 temmuz giriş 10 temmuz çıkış rezervasyon aldık", "close 2027-07-05/2027-07-10"],
    ["5 temmuz 10 temmuz arası dolu", "close 2027-07-05/2027-07-10"],
    ["05.07 - 10.07 kapatalım", "close 2027-07-05/2027-07-10"],
    ["05.07.2027-10.07.2027 satıldı", "close 2027-07-05/2027-07-10"],
    ["05-10.07.2027 doldu", "close 2027-07-05/2027-07-10"],
    ["12-19 Ağu rezerve", "close 2027-08-12/2027-08-19"],
    ["5 Temmuz 7 gece kapatalım", "close 2027-07-05/2027-07-12"],
    ["28 Aralık - 3 Ocak kapatalım", "close 2026-12-28/2027-01-03"],
    ["5-10 Temmuz 2028 dolu", "close 2028-07-05/2028-07-10"],
    ["Ağustos ayı komple dolu", "close 2027-08-01/2027-09-01"],
    ["5-10 temmuz ve 20-25 ağustos kapatalım", "close 2027-07-05/2027-07-10 2027-08-20/2027-08-25"],
    ["5-10 Temmuz\n12-15 Temmuz\nkapatalım", "close 2027-07-05/2027-07-10 2027-07-12/2027-07-15"],
    ["5-10 Temmuz 85.000 TL satıldı", "close 2027-07-05/2027-07-10"],
  ])("kapatma: %s", (text, out) => expect(read(text)).toBe(out));

  it.each([
    ["5-10 temmuz iptal oldu", "open 2027-07-05/2027-07-10"],
    ["5-10 Temmuz açalım", "open 2027-07-05/2027-07-10"],
    ["5-10 temmuz boşaldı", "open 2027-07-05/2027-07-10"],
    ["5-10 temmuz opsiyon lütfen", "option 2027-07-05/2027-07-10"],
  ])("açma ve opsiyon: %s", (text, out) => expect(read(text)).toBe(out));

  it.each([
    "5-10 temmuz müsait mi?",
    "5-10 temmuz dolu mu",
    "5-10 Temmuz fiyat nedir",
    "Günaydın herkese",
    "Villa dolu görünüyor harika",
    "Ara beni müsait olunca",
    "Kaş'ta hava çok güzel",
    "0532 123 45 67",
  ])("dokunulmaz: %s", (text) => expect(read(text)).toBe("ignore"));

  it.each([
    ["5-10 Temmuz", "unclear 2027-07-05/2027-07-10"],
    ["12-19 dolu", "unclear"],
    ["31-35 temmuz kapatalım", "unclear"],
    ["5-10 temmuz kapatmayalım", "unclear 2027-07-05/2027-07-10"],
    [
      "5-10 temmuz iptal, 12-15 temmuz kapatalım",
      "unclear 2027-07-05/2027-07-10 2027-07-12/2027-07-15",
    ],
    ["5-10 Temmuz 2020 kapatalım", "unclear"],
  ])("sorulur: %s", (text, out) => expect(read(text)).toBe(out));

  it("emin olunmayan tarihler işaretlenir", () => {
    expect(read("5 temmuz kapatalım")).toBe("close 2027-07-05/2027-07-06?");
    expect(read("5, 6, 7 temmuz kapatalım")).toMatch(/\?$/);
  });

  it("geçmiş ay gelecek yıla sayılır; içinde olunan aralık bu yıl kalır", () => {
    const aug = calendarDate("2027-08-10");
    expect(read("5-10 temmuz dolu", aug)).toBe("close 2028-07-05/2028-07-10");
    expect(read("8-15 ağustos dolu", aug)).toBe("close 2027-08-08/2027-08-15");
    expect(read("28 aralık - 3 ocak dolu", aug)).toBe("close 2027-12-28/2028-01-03");
  });
});

describe("yapıştırılan mesajlar", () => {
  it("birden çok mesaj gönderenleriyle ayrılır", () => {
    expect(
      splitPastedMessages(
        "[01.01.2027 12:30] Ahmet: 5-10 temmuz dolu\n[01.01.2027 12:31] Ayşe Kaya: 12-15 temmuz\nkapatalım",
      ),
    ).toEqual([
      { sender: "Ahmet", text: "5-10 temmuz dolu" },
      { sender: "Ayşe Kaya", text: "12-15 temmuz\nkapatalım" },
    ]);
    expect(splitPastedMessages("  5-10 temmuz dolu ")).toEqual([
      { sender: null, text: "5-10 temmuz dolu" },
    ]);
    expect(splitPastedMessages("  ")).toEqual([]);
  });
});
