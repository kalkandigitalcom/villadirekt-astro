/**
 * Ülke ve il listeleri (rezervasyon formunda elle yazım yerine seçim). Yeni bağımlılık yok:
 * ülke adları tarayıcının yerleşik `Intl.DisplayNames` verisinden Türkçe alınır; Türkiye için 81 il.
 * Kayıtta (sunucuda serbest metin alanı) Türkçe ad saklanır; eski kayıtlardaki serbest değerler korunur.
 */

/** ISO 3166-1 alfa-2 kodları (bağımsız ülkeler ve yaygın bölgeler). */
const COUNTRY_CODES = (
  "AD AE AF AG AL AM AO AR AT AU AZ BA BB BD BE BF BG BH BI BJ BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL " +
  "CM CN CO CR CU CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FR GA GB GD GE GH GM GN GQ GR GT GW " +
  "GY HK HN HR HT HU ID IE IL IN IQ IR IS IT JM JO JP KE KG KH KI KM KN KP KR KW KZ LA LB LC LI LK LR LS LT " +
  "LU LV LY MA MC MD ME MG MH MK ML MM MN MO MR MT MU MV MW MX MY MZ NA NE NG NI NL NO NP NR NZ OM PA PE PG " +
  "PH PK PL PS PT PW PY QA RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TD TG TH TJ TL " +
  "TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VN VU WS XK YE ZA ZM ZW"
).split(" ");

const regionName = (() => {
  try {
    const d = new Intl.DisplayNames(["tr"], { type: "region" });
    return (code: string) => d.of(code) ?? code;
  } catch {
    return (code: string) => code;
  }
})();

export const TURKEY = regionName("TR");

/** Türkçe ülke adı → ISO kodu (şehir listesi dosyası için). */
const CODE_BY_NAME = new Map(COUNTRY_CODES.map((c) => [regionName(c), c]));
export const countryCode = (name: string) => CODE_BY_NAME.get(name) ?? null;

/**
 * Ülkenin şehir listesi (GeoNames, CC BY 4.0; scripts/sehir-listesi.mjs ile üretilir). Her ülke ayrı küçük
 * dosya: yalnız seçilen ülkeninki yüklenir. Liste yoksa boş dizi.
 */
const CITY_FILES = import.meta.glob<string[]>("./cities/*.json", { import: "default" });
export async function loadCities(code: string): Promise<string[]> {
  const load = CITY_FILES[`./cities/${code}.json`];
  return load ? await load() : [];
}

/** Türkçe ada göre sıralı ülke adları; Türkiye en üstte (en sık kullanılan). */
export const COUNTRIES: string[] = (() => {
  const names = COUNTRY_CODES.filter((c) => c !== "TR")
    .map(regionName)
    .sort((a, b) => a.localeCompare(b, "tr"));
  return [TURKEY, ...names];
})();

/** Türkiye'nin 81 ili (plaka sırasıyla değil, alfabetik). */
export const TR_PROVINCES: string[] = [
  "Adana",
  "Adıyaman",
  "Afyonkarahisar",
  "Ağrı",
  "Aksaray",
  "Amasya",
  "Ankara",
  "Antalya",
  "Ardahan",
  "Artvin",
  "Aydın",
  "Balıkesir",
  "Bartın",
  "Batman",
  "Bayburt",
  "Bilecik",
  "Bingöl",
  "Bitlis",
  "Bolu",
  "Burdur",
  "Bursa",
  "Çanakkale",
  "Çankırı",
  "Çorum",
  "Denizli",
  "Diyarbakır",
  "Düzce",
  "Edirne",
  "Elazığ",
  "Erzincan",
  "Erzurum",
  "Eskişehir",
  "Gaziantep",
  "Giresun",
  "Gümüşhane",
  "Hakkari",
  "Hatay",
  "Iğdır",
  "Isparta",
  "İstanbul",
  "İzmir",
  "Kahramanmaraş",
  "Karabük",
  "Karaman",
  "Kars",
  "Kastamonu",
  "Kayseri",
  "Kilis",
  "Kırıkkale",
  "Kırklareli",
  "Kırşehir",
  "Kocaeli",
  "Konya",
  "Kütahya",
  "Malatya",
  "Manisa",
  "Mardin",
  "Mersin",
  "Muğla",
  "Muş",
  "Nevşehir",
  "Niğde",
  "Ordu",
  "Osmaniye",
  "Rize",
  "Sakarya",
  "Samsun",
  "Siirt",
  "Sinop",
  "Sivas",
  "Şanlıurfa",
  "Şırnak",
  "Tekirdağ",
  "Tokat",
  "Trabzon",
  "Tunceli",
  "Uşak",
  "Van",
  "Yalova",
  "Yozgat",
  "Zonguldak",
].sort((a, b) => a.localeCompare(b, "tr"));
