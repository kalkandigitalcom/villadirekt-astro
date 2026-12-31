import { useState } from "react";
import { Icon } from "./icon.tsx";
import { Field } from "./ui.tsx";

/** Ülke telefon kodları. Aynı kodu paylaşanlarda ilk yazılan ülke gösterilir (ABD/Kanada, Rusya/Kazakistan…). */
const DIALS = (
  "DE49 TR90 AT43 CH41 GB44 NL31 FR33 BE32 US1 CA1 RU7 KZ7 AD376 AE971 AF93 AL355 AM374 AO244 AR54 AU61 AZ994 " +
  "BA387 BD880 BF226 BG359 BH973 BI257 BJ229 BN673 BO591 BR55 BT975 BW267 BY375 BZ501 CD243 CF236 CG242 CI225 " +
  "CL56 CM237 CN86 CO57 CR506 CU53 CV238 CY357 CZ420 DJ253 DK45 DZ213 EC593 EE372 EG20 ER291 ES34 ET251 FI358 " +
  "FJ679 GA241 GE995 GH233 GM220 GN224 GQ240 GR30 GT502 GW245 GY592 HK852 HN504 HR385 HT509 HU36 ID62 IE353 " +
  "IL972 IN91 IQ964 IR98 IS354 IT39 JO962 JP81 KE254 KG996 KH855 KR82 KW965 LA856 LB961 LI423 LK94 LR231 LS266 " +
  "LT370 LU352 LV371 LY218 MA212 MC377 MD373 ME382 MG261 MK389 ML223 MM95 MN976 MO853 MR222 MT356 MU230 MV960 " +
  "MW265 MX52 MY60 MZ258 NA264 NE227 NG234 NI505 NO47 NP977 NZ64 OM968 PA507 PE51 PG675 PH63 PK92 PL48 PS970 " +
  "PT351 PY595 QA974 RO40 RS381 RW250 SA966 SC248 SD249 SE46 SG65 SI386 SK421 SL232 SN221 SO252 SR597 SS211 " +
  "SV503 SY963 SZ268 TD235 TG228 TH66 TJ992 TM993 TN216 TW886 TZ255 UA380 UG256 UY598 UZ998 VE58 VN84 XK383 " +
  "YE967 ZA27 ZM260 ZW263"
)
  .split(" ")
  .map((x) => ({ code: x.slice(0, 2), dial: x.slice(2) }));
/** Listenin başındaki sık kullanılan ülkeler; gerisi ada göre sıralı. */
const COMMON = 8;

const name = (() => {
  try {
    const d = new Intl.DisplayNames(["tr"], { type: "region" });
    return (code: string) => d.of(code) ?? code;
  } catch {
    return (code: string) => code;
  }
})();
const REST = DIALS.slice(COMMON).sort((a, b) => name(a.code).localeCompare(name(b.code), "tr"));
const BY_LENGTH = [...DIALS].sort((a, b) => b.dial.length - a.dial.length);
const dialOf = (code: string) => DIALS.find((d) => d.code === code)?.dial ?? "";

/** İtalya'da baştaki sıfır numaranın parçasıdır; diğer ülkelerde uluslararası yazımda düşer. */
const compose = (code: string, national: string) => {
  const digits = national.replace(/\D/g, "");
  if (!digits) return "";
  if (!code) return national.trim();
  return `+${dialOf(code)}${code === "IT" ? digits : digits.replace(/^0+/, "")}`;
};
/** Okunur aralıklar: 555 123 45 67. */
const spaced = (code: string, digits: string) =>
  code === "TR" && digits.length === 10
    ? digits.replace(/(\d{3})(\d{3})(\d{2})(\d{2})/, "$1 $2 $3 $4")
    : digits.replace(/^(\d{3})(\d{3,})$/, "$1 $2");

/** Tam numarayı ülke ve numaraya ayırır. Kodu olmayan eski kayıtta ülke boş kalır, numaraya dokunulmaz. */
export function splitPhone(value: string): { code: string; dial: string; national: string } | null {
  const v = value.trim();
  if (!/^(\+|00)/.test(v)) return null;
  const digits = v.replace(/^00/, "").replace(/\D/g, "");
  const hit = BY_LENGTH.find((d) => digits.startsWith(d.dial));
  return hit && !v.includes("*")
    ? { code: hit.code, dial: hit.dial, national: spaced(hit.code, digits.slice(hit.dial.length)) }
    : null;
}

/**
 * Telefon: ülke kodu listeden seçilir, numara yalnız rakamla yazılır. Dışarıya tek değer verir ("+4917…").
 * Kodlu bir numara yapıştırılırsa ülke kendiliğinden seçilir.
 */
export function PhoneField({
  label,
  value,
  onChange,
  home,
  error,
  hint,
  required,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  /** Numara boşken seçili gelen ülke. */
  home: "DE" | "TR";
  error?: string | undefined;
  hint?: string | undefined;
  required?: boolean;
}) {
  const read = (v: string) => splitPhone(v) ?? { code: v.trim() ? "" : home, national: v };
  const [s, setS] = useState(() => ({ ...read(value), value }));
  // Değer dışarıdan değiştiyse (form sıfırlandı, başka kayıt) yeniden ayrıştırılır.
  const cur = s.value === value ? s : { ...read(value), value };
  const put = (code: string, national: string) => {
    const next = compose(code, national);
    setS({ code, national, value: next });
    onChange(next);
  };
  return (
    <Field label={label} error={error} hint={hint} required={required ?? false}>
      {(p) => (
        <div className="phone-in">
          <span className="phone-dial">
            <span aria-hidden>
              {cur.code ? `+${dialOf(cur.code)}` : "Kod"}
              <Icon name="chevron-down" size={15} />
            </span>
            <select
              aria-label="Numaranın ülke kodu"
              value={cur.code}
              onChange={(e) => put(e.target.value, cur.national)}
            >
              {cur.code ? null : <option value="">Ülke seçin</option>}
              {[...DIALS.slice(0, COMMON), ...REST].map((d) => (
                <option key={d.code} value={d.code}>
                  {name(d.code)} (+{d.dial})
                </option>
              ))}
            </select>
          </span>
          <input
            {...p}
            type="tel"
            inputMode="tel"
            autoComplete="off"
            maxLength={30}
            placeholder={cur.code === "TR" ? "555 123 45 67" : "Numara"}
            value={cur.national}
            onChange={(e) => {
              const full = splitPhone(e.target.value);
              if (full && full.national) put(full.code, full.national);
              else put(cur.code, e.target.value);
            }}
          />
        </div>
      )}
    </Field>
  );
}
