import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import {
  assertSafeUrl,
  createSafeHttp,
  HttpError,
  isPublicAddress,
  safeLookup,
} from "../src/integrations/http.ts";
import { icalDate, parseIcal } from "../src/integrations/ical.ts";
import { applyChange, normalizeRanges } from "../src/integrations/kiraligim/ranges.ts";
import { signWebhook, verifyWebhook } from "../src/integrations/kiraligim/webhook.ts";
import { parseKtbPage } from "../src/integrations/ktb.ts";
import { deviates, parseTcmb } from "../src/integrations/tcmb.ts";
import { backoffMs } from "../src/mail/outbox.ts";
import {
  esc,
  formatDate,
  formatTry,
  renderReservation,
  type ReservationView,
} from "../src/mail/templates.ts";

describe("SSRF korumalı HTTP istemcisi", () => {
  it("özel, loopback, link-local, CGNAT, çoklu yayın ve IPv6 eşdeğerleri herkese açık sayılmaz", () => {
    for (const a of [
      "10.1.2.3",
      "127.0.0.1",
      "169.254.169.254",
      "172.20.0.1",
      "192.168.1.1",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "::1",
      "fe80::1",
      "fd00::1",
      "::ffff:127.0.0.1",
      "::ffff:10.0.0.1",
      "::ffff:7f00:1",
      "::ffff:a9fe:a9fe",
    ])
      expect(isPublicAddress(a), a).toBe(false);
    for (const a of ["1.1.1.1", "8.8.8.8", "2606:4700:4700::1111"])
      expect(isPublicAddress(a), a).toBe(true);
  });

  it("yalnız https, kullanıcı bilgisi/standart dışı port yok; IP veya yerel ad reddedilir", () => {
    for (const url of [
      "http://example.com/x",
      "https://u:p@example.com/",
      "https://example.com:8443/",
      "ftp://example.com",
      "nonsense",
    ])
      expect(() => assertSafeUrl(url), url).toThrow(HttpError);
    for (const url of [
      "https://127.0.0.1/",
      "https://[::1]/",
      "https://169.254.169.254/latest/meta-data",
      "https://localhost/",
      "https://db.internal/",
    ])
      expect(() => assertSafeUrl(url), url).toThrow(/blocked_address/);
    expect(assertSafeUrl("https://example.com/cal.ics?x=1").hostname).toBe("example.com");
  });

  it("ad çözümlemesi iç adres döndürürse bağlantı kurulmaz (DNS rebinding dahil)", async () => {
    const lookup = safeLookup(((
      _h: string,
      _o: unknown,
      cb: (e: null, a: { address: string; family: number }[]) => void,
    ) =>
      cb(null, [
        { address: "93.184.216.34", family: 4 },
        { address: "10.0.0.5", family: 4 },
      ])) as never);
    const err = await new Promise<NodeJS.ErrnoException | null>((resolve) =>
      (
        lookup as unknown as (
          h: string,
          o: object,
          cb: (e: NodeJS.ErrnoException | null) => void,
        ) => void
      )("evil.example", {}, (e) => resolve(e)),
    );
    expect(err?.code).toBe("EBLOCKED");
  });

  it("gerçek istek: iç adrese çözülen ad engellenir; sunucuya hiç bağlanılmaz", async () => {
    let hits = 0;
    const server = createServer((_q, s) => {
      hits++;
      s.end("ok");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    const http = createSafeHttp({
      userAgent: "test",
      lookup: ((
        _h: string,
        _o: unknown,
        cb: (e: null, a: { address: string; family: number }[]) => void,
      ) => cb(null, [{ address: "127.0.0.1", family: 4 }])) as never,
    });
    await expect(http(`https://internal.example.com/`, { timeoutMs: 3000 })).rejects.toMatchObject({
      code: "blocked_address",
    });
    expect(hits).toBe(0);
    expect(port).toBeGreaterThan(0);
    server.close();
  });
});

describe("iCal ayrıştırıcı", () => {
  const cal = (events: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${events}END:VCALENDAR\r\n`;
  const ev = (lines: string) => `BEGIN:VEVENT\r\n${lines}END:VEVENT\r\n`;

  it("tarih-only, UTC saatli (İstanbul gününe), satır katlama, tekrar UID, iptal ve geçersizler", () => {
    const r = parseIcal(
      cal(
        ev(
          "UID:a\r\nDTSTART;VALUE=DATE:20270601\r\nDTEND;VALUE=DATE:20270605\r\nSUMMARY:Rezerv\r\n asyon\r\n",
        ) +
          ev("UID:b\r\nDTSTART:20270610T220000Z\r\nDTEND:20270612T080000Z\r\n") +
          ev("UID:a\r\nDTSTART;VALUE=DATE:20270701\r\nDTEND;VALUE=DATE:20270705\r\n") +
          ev(
            "UID:c\r\nDTSTART;VALUE=DATE:20270801\r\nDTEND;VALUE=DATE:20270803\r\nSTATUS:CANCELLED\r\n",
          ) +
          ev("UID:d\r\nDTSTART;VALUE=DATE:20270230\r\nDTEND;VALUE=DATE:20270303\r\n") +
          ev("UID:e\r\nDTSTART;VALUE=DATE:20270910\r\n") +
          ev("UID:f\r\nDTSTART;VALUE=DATE:20270910\r\nDTEND;VALUE=DATE:20270910\r\n") +
          ev("DTSTART;VALUE=DATE:20270910\r\nDTEND;VALUE=DATE:20270912\r\n"),
      ),
    );
    expect(r.events).toEqual([
      { uid: "a", start: "2027-06-01", end: "2027-06-05", summary: "Rezervasyon" },
      // 22:00Z = İstanbul'da ertesi gün 01:00
      { uid: "b", start: "2027-06-11", end: "2027-06-12", summary: null },
      { uid: "e", start: "2027-09-10", end: "2027-09-11", summary: null },
    ]);
    expect(r.skipped).toBe(5);
    expect(r.total).toBe(8);
  });

  it("VCALENDAR olmayan yanıt (hata sayfası) boş takvim sayılmaz", () => {
    expect(() => parseIcal("<html>Bakım</html>")).toThrow(/not_icalendar/);
  });

  it("tırnaklı TZID parametresi ve yerel saat", () => {
    expect(icalDate({ name: "DTSTART", params: {}, value: "20270601T150000" })).toBe("2027-06-01");
    const r = parseIcal(
      cal(
        ev(
          'UID:x\r\nDTSTART;TZID="Europe/Istanbul":20270601T150000\r\nDTEND;TZID="Europe/Istanbul":20270603T110000\r\n',
        ),
      ),
    );
    expect(r.events[0]).toMatchObject({ start: "2027-06-01", end: "2027-06-03" });
  });
});

describe("TCMB ayrıştırıcı", () => {
  const xml = (
    eur = "37.1234",
    usd = "34.5678",
    gbp = "43.21",
    unit = "1",
  ) => `<?xml version="1.0" encoding="UTF-8"?>
<Tarih_Date Tarih="20.11.2026" Date="11/20/2026" Bulten_No="2026/220">
<Currency CrossOrder="0" Kod="USD" CurrencyCode="USD"><Unit>1</Unit><ForexBuying>34.5</ForexBuying><ForexSelling>${usd}</ForexSelling></Currency>
<Currency CrossOrder="9" Kod="EUR" CurrencyCode="EUR"><Unit>${unit}</Unit><ForexSelling>${eur}</ForexSelling></Currency>
<Currency CrossOrder="10" Kod="GBP" CurrencyCode="GBP"><Unit>1</Unit><ForexSelling>${gbp}</ForexSelling></Currency>
</Tarih_Date>`;
  it("ForexSelling ve bülten tarihi", () => {
    expect(parseTcmb(xml())).toEqual({
      date: "2026-11-20",
      rates: { EUR: "37.1234", USD: "34.5678", GBP: "43.21" },
    });
  });
  it("tanınmayan biçim, eksik para birimi, sıfır/negatif/birim dışı kur → hata (kur yazılmaz)", () => {
    expect(() => parseTcmb("<html/>")).toThrow(/tcmb_unrecognized/);
    expect(() => parseTcmb(xml("0"))).toThrow(/tcmb_invalid_rate/);
    expect(() => parseTcmb(xml("abc"))).toThrow(/tcmb_invalid_rate/);
    expect(() => parseTcmb(xml("37.1", "34.5", "43.2", "100"))).toThrow(/tcmb_invalid_rate/);
    expect(() => parseTcmb(xml().replace('CurrencyCode="GBP"', 'CurrencyCode="CHF"'))).toThrow(
      /tcmb_missing_currency/,
    );
  });
  it("XML varlık (entity) işlenmez", () => {
    const evil = xml()
      .replace("<?xml", '<!DOCTYPE x [<!ENTITY e "999">]><?xml')
      .replace("37.1234", "&e;");
    expect(() => parseTcmb(evil)).toThrow();
  });
  it("%20 sapma koruması", () => {
    expect(deviates("35", "37")).toBe(false);
    expect(deviates("35", "45")).toBe(true);
    expect(deviates(null, "45")).toBe(false);
  });
});

describe("Kiraligim aralıkları ve webhook imzası", () => {
  it("değişiklik aralığı içi değiştirilir, dışı korunur (kırpılarak); iki kez uygulamak aynı sonucu verir", () => {
    const current = [
      { start_date: "2027-06-01", end_date: "2027-06-10" },
      { start_date: "2027-06-20", end_date: "2027-06-25" },
    ];
    const change = {
      start_date: "2027-06-05",
      end_date: "2027-06-22",
      busy_dates: [{ start_date: "2027-06-12", end_date: "2027-06-15" }],
    };
    const once = applyChange(current, change);
    expect(once).toEqual([
      { start_date: "2027-06-01", end_date: "2027-06-05" },
      { start_date: "2027-06-12", end_date: "2027-06-15" },
      { start_date: "2027-06-22", end_date: "2027-06-25" },
    ]);
    expect(applyChange(once, change)).toEqual(once);
    expect(() => applyChange(current, { ...change, end_date: "2027-06-05" })).toThrow();
  });
  it("normalize: uç uca ve çakışan birleşir, geçersiz atılır", () => {
    expect(
      normalizeRanges([
        { start_date: "2027-06-05", end_date: "2027-06-08" },
        { start_date: "2027-06-01", end_date: "2027-06-05" },
        { start_date: "2027-02-30", end_date: "2027-03-02" },
        { start_date: "2027-07-01", end_date: "2027-07-01" },
      ]),
    ).toEqual([{ start_date: "2027-06-01", end_date: "2027-06-08" }]);
  });
  it("imza: doğru, yanlış sır, değişmiş gövde, eski zaman damgası", () => {
    const now = 1_800_000_000;
    const body = '{"id":"x"}';
    const sig = signWebhook("sir", now, body);
    const base = {
      secret: "sir",
      signature: sig,
      timestamp: String(now),
      rawBody: body,
      nowSeconds: now,
    };
    expect(verifyWebhook(base)).toBe(true);
    expect(verifyWebhook({ ...base, secret: "baska" })).toBe(false);
    expect(verifyWebhook({ ...base, rawBody: '{"id":"y"}' })).toBe(false);
    expect(verifyWebhook({ ...base, nowSeconds: now + 301 })).toBe(false);
    expect(verifyWebhook({ ...base, signature: null })).toBe(false);
  });
});

describe("KTB sayfa ayrıştırıcısı (sentetik örnekler; gerçek kişisel veri yok)", () => {
  const page = (no: string, data: string) =>
    `<html><form method="post" action="/genel/bakanlikbelgelikonutlar.aspx?belgeno=${no}" id="form2"></form><script>var jsondata = ${data};filtrele();</script></html>`;
  const rec = (belgeNo: string, extra = "") =>
    `{"il":"X","ilce":"Y","belgeSahip":"Z","belgeNo":"${belgeNo}","belgeKonutTip":"T","adres":"A","konutAdet":1,"odaSayi":2,"yatakSayi":4${extra}}`;
  it("VALID / NOT_FOUND / CHECK_FAILED nedenleri", () => {
    expect(parseKtbPage(page("07-6195", `[${rec("07-6195")}]`), "07-6195").status).toBe("VALID");
    expect(parseKtbPage(page("07-6195", "[]"), "07-6195").status).toBe("NOT_FOUND");
    expect(parseKtbPage(page("07-1", "[]"), "07-6195").reason).toBe("query_mismatch");
    expect(
      parseKtbPage(page("07-6195", `[${rec("07-6195", ',"durum":"IPTAL"')}]`), "07-6195").reason,
    ).toBe("unknown_fields");
    expect(
      parseKtbPage(page("07-6195", `[${rec("07-6195")},${rec("34-1")}]`), "07-6195").reason,
    ).toBe("unexpected_entries");
    expect(parseKtbPage(page("07-61", `[${rec("07-6195")}]`), "07-61").reason).toBe(
      "ambiguous_result",
    );
    expect(parseKtbPage("<html>değişti</html>", "07-6195").status).toBe("CHECK_FAILED");
    expect(parseKtbPage(page("07-6195", "[bozuk"), "07-6195").reason).toBe("html_changed");
  });
});

describe("mail şablonları", () => {
  const view: ReservationView = {
    code: "REZ-2027-0001",
    guestName: '<script>alert("x")</script>',
    villaTitle: "Villa & Deniz",
    checkIn: "2027-06-01",
    checkOut: "2027-06-04",
    nights: 3,
    guests: 4,
    totalMinor: 1_234_567,
    prepaymentMinor: 247_000,
    remainingMinor: 987_567,
    paidMinor: 0,
    depositMinor: 500_000,
    paymentMethod: "bank_transfer",
    paymentLinkUrl: null,
    expiresAt: new Date("2027-01-03T10:00:00Z"),
    bankAccounts: [
      { bankName: "Banka", accountHolder: "Şirket", iban: "TR00 0000", currency: "TRY" },
    ],
    westernUnion: [],
    shareUrl: "https://site.example.com/rezervasyon-kontrol#tok",
  };
  const brand = { siteName: "Site", contactEmail: null, contactPhone: null };

  it("tüm değerler kaçışlı; tutar kuruştan, tarih saat diliminden bağımsız", () => {
    const r = renderReservation("reservation.received", view, "tr", brand);
    expect(r.html).not.toContain("<script>");
    expect(r.html).toContain("&lt;script&gt;");
    expect(r.html).toContain("Villa &amp; Deniz");
    expect(r.html).toContain("12.345,67 TL");
    expect(r.html).toContain("01.06.2027");
    expect(r.html).toContain("TR00 0000");
    expect(r.text).toContain("otomatik olarak iptal");
    expect(formatTry(-5, "en")).toBe("-TRY 0.05");
    expect(formatDate("2027-06-01", "en")).toBe("1 Jun 2027");
    expect(esc(`"'<>&`)).toBe("&quot;&#39;&lt;&gt;&amp;");
  });

  it("javascript: bağlantı butona girmez", () => {
    const r = renderReservation(
      "reservation.payment_link",
      { ...view, paymentLinkUrl: "javascript:alert(1)" },
      "en",
      brand,
    );
    expect(r.html).not.toContain("javascript:");
  });

  it("artan bekleme süreleri", () => {
    expect([1, 2, 3, 7, 20].map(backoffMs)).toEqual([
      60_000, 300_000, 900_000, 43_200_000, 43_200_000,
    ]);
  });
});
