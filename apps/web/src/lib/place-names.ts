/**
 * Mesafe yerlerinin hazır çevirileri. Panelde o dildeki ad girilmemişse sunucu Türkçe adı gönderir; sık kullanılan
 * adlar burada çevrilir ("Havaalanı (Dalaman)" → "Flughafen (Dalaman)"). Panelde çeviri girilince o ad kullanılır.
 */
const PLACES: Record<string, { de: string; en: string }> = {
  deniz: { de: "Meer", en: "Sea" },
  "denize uzaklık": { de: "Meer", en: "Sea" },
  plaj: { de: "Strand", en: "Beach" },
  "halk plajı": { de: "Öffentlicher Strand", en: "Public beach" },
  sahil: { de: "Küste", en: "Seafront" },
  market: { de: "Supermarkt", en: "Supermarket" },
  süpermarket: { de: "Supermarkt", en: "Supermarket" },
  bakkal: { de: "Lebensmittelladen", en: "Grocery shop" },
  fırın: { de: "Bäckerei", en: "Bakery" },
  merkez: { de: "Zentrum", en: "Centre" },
  "şehir merkezi": { de: "Stadtzentrum", en: "Town centre" },
  "köy merkezi": { de: "Dorfzentrum", en: "Village centre" },
  restoran: { de: "Restaurant", en: "Restaurant" },
  restaurant: { de: "Restaurant", en: "Restaurant" },
  kafe: { de: "Café", en: "Café" },
  havaalanı: { de: "Flughafen", en: "Airport" },
  havalimanı: { de: "Flughafen", en: "Airport" },
  "otobüs terminali": { de: "Busbahnhof", en: "Bus station" },
  otogar: { de: "Busbahnhof", en: "Bus station" },
  "otobüs durağı": { de: "Bushaltestelle", en: "Bus stop" },
  "toplu taşıma": { de: "Öffentliche Verkehrsmittel", en: "Public transport" },
  taksi: { de: "Taxi", en: "Taxi" },
  hastane: { de: "Krankenhaus", en: "Hospital" },
  "sağlık ocağı": { de: "Gesundheitszentrum", en: "Health centre" },
  eczane: { de: "Apotheke", en: "Pharmacy" },
  benzinlik: { de: "Tankstelle", en: "Petrol station" },
  "benzin istasyonu": { de: "Tankstelle", en: "Petrol station" },
  liman: { de: "Hafen", en: "Harbour" },
  marina: { de: "Jachthafen", en: "Marina" },
  çarşı: { de: "Einkaufsstraße", en: "Shopping street" },
  pazar: { de: "Markt", en: "Market" },
  "antik kent": { de: "Antike Stadt", en: "Ancient city" },
};

export function placeName(title: string, locale: string): string {
  if (locale !== "de" && locale !== "en") return title;
  const m = /^(.*?)(\s*\(.*\))?$/s.exec(title.trim());
  const known = PLACES[(m?.[1] ?? "").toLocaleLowerCase("tr").normalize("NFC")];
  return known ? `${known[locale]}${m?.[2] ?? ""}` : title;
}
