// @vitest-environment node
import { describe, expect, it } from "vitest";
import { legacyRedirect } from "../src/lib/legacy.ts";

const go = (p: string) => legacyRedirect(new URL(`https://site.test${p}`));

/** Eski villadirekt.com adresleri → yeni adresler (tek adım); yeni adresler asla yönlendirilmez. */
describe("eski site adresleri", () => {
  it.each([
    // Önceki Almanca (öneksiz)
    ["/villen", "/de/villen"],
    ["/villen?page=3", "/de/villen?page=3"],
    ["/villa/villa-in-love", "/de/villa/villa-in-love"],
    ["/villa/villa-in-love/", "/de/villa/villa-in-love"],
    ["/villentypen/luxusvillen", "/de/villentypen/luxusvillen"],
    ["/regionen/kalkan", "/de/regionen/kalkan"],
    ["/kontakt", "/de/kontakt"],
    ["/angebot-anfragen", "/de/angebot-anfragen"],
    ["/buchungsstatus", "/de/buchungsstatus"],
    ["/buchung/bestaetigt", "/de/buchungsstatus"],
    ["/favoriten", "/de/favoriten"],
    ["/blog", "/de/blog"],
    ["/blog/yazi", "/de/blog/yazi"],
    ["/p/hakkimizda", "/de/hakkimizda"],
    ["/kurzaufenthalte/2027-05/3", "/de/kurzaufenthalte/mai/3"],
    ["/kurzaufenthalte", "/de/kurzaufenthalte"],
    ["/de/kisa-sureli-tarihler/haziran/2", "/de/kurzaufenthalte/juni/2"],
    ["/en/short-stays/subat/4", "/en/short-stays/february/4"],
    ["/tr/kisa-sureli-tarihler/olmayan/9", "/tr/kisa-sureli-tarihler"],
    // Daha eski Türkçe bölüm adlı DE/EN adresleri
    ["/kiralik-villalar", "/de/villen"],
    ["/iletisim", "/de/kontakt"],
    ["/de/kiralik-villa/x-y", "/de/villa/x-y"],
    ["/en/kiralik-villa/x-y", "/en/villa/x-y"],
    // İngilizce ve Türkçe
    ["/en/villas", "/en/villas-for-rent"],
    ["/en/regions/kas", "/en/region/kas"],
    ["/en/villa-types/luxury-villas", "/en/villa-type/luxury-villas"],
    ["/en/request-a-quote", "/en/get-an-offer"],
    ["/en/booking-status", "/en/reservation-check"],
    ["/en/p/hakkimizda", "/en/hakkimizda"],
    ["/tr/kiralik-villa/x-y", "/tr/villa/x-y"],
    ["/tr/bolgeler/kas", "/tr/bolge/kas"],
    ["/tr/villa-turleri/luks-villalar", "/tr/villa-tipi/luks-villalar"],
    // Tarih ve kişi taşınır
    [
      "/buchung/x-y?start=2027-05-01&end=2027-05-08&guests=4",
      "/de/villa/x-y?checkIn=2027-05-01&checkOut=2027-05-08&guests=4",
    ],
    ["/arama?bolgeler=kas&guests=2", "/de/suche?guests=2&region=kas"],
    ["/suche?villa-turleri=luxusvillen,bungalows", "/de/suche?type=luxusvillen%2Cbungalows"],
    ["/tr/arama?bolgeler=kalkan", "/tr/arama?region=kalkan"],
    ["/arama?categories=c29049f1-5ebc-4745-b093-605e13d9ce33", "/de/villen"],
    ["/suche", "/de/villen"],
  ])("%s → %s", (from, to) => expect(go(from)).toBe(to));

  it.each([
    "/",
    "/de/",
    "/de/villen",
    "/de/villen?sort=price_asc",
    "/de/villa/x-y",
    "/de/villa/x-y/",
    "/de/suche?region=kas&guests=2",
    "/de/kontakt",
    "/de/blog/kategorie/x",
    "/en/villa/x-y",
    "/en/contact",
    "/en/search?type=bungalows",
    "/tr/kiralik-villalar",
    "/tr/iletisim",
    "/tr/arama?region=kas",
    "/tr/favoriler",
    "/tr/hakkimizda",
    "/bilinmeyen",
    "/villa",
    "/villa/a/b",
    "/api/public/v1/quote",
    "/media/x",
    "/robots.txt",
  ])("dokunulmaz: %s", (p) => expect(go(p)).toBeNull());

  it("hedef hep site içidir; zararlı girdi yönlendirilmez", () => {
    for (const p of ["/villa/%2F%2Fevil.com", "/p/%5Cevil.com", "/villa/a%0d%0ab", "/v/..%2Fx"])
      expect(go(p)).toBeNull();
    expect(go("/arama?bolgeler=//evil.com&start=x&end=y&guests=-1")).toBe("/de/villen");
  });

  it("yönlendirilen adres bir daha yönlendirilmez (döngü yok)", () => {
    for (const p of ["/villen", "/arama?bolgeler=kas", "/en/p/x", "/tr/bolgeler/kas", "/v/abc"])
      expect(go(go(p)!)).toBeNull();
  });
});
