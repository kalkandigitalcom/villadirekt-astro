/**
 * Rezervasyon formundaki ülke ve telefon kodu listeleri. SUNUCUDA hesaplanıp forma prop olarak verilir: ülke adları
 * ziyaretçinin dilinde görünür, kayıtta panelin kullandığı TÜRKÇE ad saklanır (panel formundaki listeyle aynı).
 */
const COUNTRY_CODES = (
  "AD AE AF AG AL AM AO AR AT AU AZ BA BB BD BE BF BG BH BI BJ BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL " +
  "CM CN CO CR CU CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FR GA GB GD GE GH GM GN GQ GR GT GW " +
  "GY HK HN HR HT HU ID IE IL IN IQ IR IS IT JM JO JP KE KG KH KI KM KN KP KR KW KZ LA LB LC LI LK LR LS LT " +
  "LU LV LY MA MC MD ME MG MH MK ML MM MN MO MR MT MU MV MW MX MY MZ NA NE NG NI NL NO NP NR NZ OM PA PE PG " +
  "PH PK PL PS PT PW PY QA RO RS RU RW SA SB SC SD SE SG SI SK SL SM SN SO SR SS ST SV SY SZ TD TG TH TJ TL " +
  "TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VE VN VU WS XK YE ZA ZM ZW"
).split(" ");

/** [ülke, telefon kodu, aynı kodu paylaşan ikinci ülke] */
const DIALS: [string, string, string?][] = [
  ["DE", "49"],
  ["TR", "90"],
  ["GB", "44"],
  ["AT", "43"],
  ["CH", "41"],
  ["NL", "31"],
  ["FR", "33"],
  ["BE", "32"],
  ["US", "1", "CA"],
  ["RU", "7", "KZ"],
  ["AZ", "994"],
  ["AE", "971"],
  ["BG", "359"],
  ["CZ", "420"],
  ["CN", "86"],
  ["DK", "45"],
  ["IE", "353"],
  ["ES", "34"],
  ["IL", "972"],
  ["SE", "46"],
  ["IT", "39"],
  ["QA", "974"],
  ["KW", "965"],
  ["LB", "961"],
  ["LU", "352"],
  ["HU", "36"],
  ["EG", "20"],
  ["NO", "47"],
  ["UZ", "998"],
  ["PL", "48"],
  ["PT", "351"],
  ["RO", "40"],
  ["SA", "966"],
  ["UA", "380"],
  ["JO", "962"],
  ["GR", "30"],
];

export interface CountryOption {
  /** Kaydedilen değer: Türkçe ülke adı. */
  value: string;
  label: string;
}
export interface DialOption {
  code: string;
  dial: string;
  label: string;
}
export interface PlaceOptions {
  countries: CountryOption[];
  dials: DialOption[];
  /** Site diline göre ilk seçim. */
  homeCountry: string;
  homeDial: string;
}

const HOME: Record<string, string> = { tr: "TR", de: "DE", en: "GB" };

export function placeOptions(locale: string): PlaceOptions {
  const own = new Intl.DisplayNames([locale], { type: "region" });
  const tr = new Intl.DisplayNames(["tr"], { type: "region" });
  const name = (c: string) => own.of(c) ?? c;
  const home = HOME[locale] ?? "DE";
  const first = [...new Set([home, "DE", "TR", "AT", "CH"])];
  const rest = COUNTRY_CODES.filter((c) => !first.includes(c)).sort((a, b) =>
    name(a).localeCompare(name(b), locale),
  );
  return {
    countries: [...first, ...rest].map((c) => ({ value: tr.of(c) ?? c, label: name(c) })),
    dials: DIALS.map(([code, dial, also]) => ({
      code,
      dial,
      label: `${also ? `${name(code)} / ${name(also)}` : name(code)} (+${dial})`,
    })),
    homeCountry: tr.of(home) ?? home,
    homeDial: home,
  };
}
