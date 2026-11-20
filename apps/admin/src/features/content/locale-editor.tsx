import { useState } from "react";
import { Tabs, TextAreaField, TextField } from "../../components/ui.tsx";
import { useLocales } from "../villas/hooks.ts";
import { RichTextField } from "./rich-text.tsx";

/**
 * Çok dilli içerik düzenleyici: her açık dil bir sekme. Varsayılan dil zorunlu; diğer dillerde zorunlu alan
 * (başlık/ad) boşsa o dil gönderilmez (ve önceden varsa API'de kaldırılır). Sunucunun "translations.N.alan"
 * hataları gönderilen sıraya göre doğru dil ve alana eşlenir.
 */
export interface LocaleField {
  key: string;
  label: string;
  kind: "text" | "textarea" | "rich";
  required?: boolean;
  hint?: string;
  maxLength?: number;
}
export type LocaleValues = Record<string, Record<string, string>>;

export function useEnabledLocales() {
  const q = useLocales();
  const enabled = (q.data?.items ?? []).filter((l) => l.isEnabled).map((l) => l.code);
  const def = q.data?.defaultLocale ?? "tr";
  return {
    locales: enabled.length ? [def, ...enabled.filter((l) => l !== def)] : [def],
    defaultLocale: def,
    ready: !q.isPending,
  };
}

/** API çeviri dizisi → düzenleyici değeri. */
export function toLocaleValues(
  rows: Record<string, unknown>[],
  fields: LocaleField[],
): LocaleValues {
  const out: LocaleValues = {};
  for (const r of rows) {
    const l = String(r["locale"]);
    out[l] = Object.fromEntries(
      fields.map((f) => [f.key, (r[f.key] as string | null | undefined) ?? ""]),
    );
  }
  return out;
}

/** Düzenleyici değeri → API çeviri dizisi (boş zorunlu alanlı diller atlanır; boş metin null; boş slug gönderilmez). */
export function toTranslations(values: LocaleValues, locales: string[], fields: LocaleField[]) {
  const req = fields.find((f) => f.required)?.key ?? "title";
  const order: string[] = [];
  const list = locales
    .filter((l) => values[l]?.[req]?.trim())
    .map((l) => {
      order.push(l);
      const v = values[l] ?? {};
      return {
        locale: l,
        ...Object.fromEntries(
          fields
            .filter((f) => !(f.key === "slug" && !v[f.key]?.trim()))
            .map((f) => [
              f.key,
              v[f.key]?.trim()
                ? f.kind === "rich"
                  ? v[f.key]
                  : v[f.key]?.trim()
                : f.key === req
                  ? ""
                  : null,
            ]),
        ),
      };
    });
  return { list, order };
}

export function LocaleEditor({
  fields,
  value,
  onChange,
  errors,
  order,
  disabled,
}: {
  fields: LocaleField[];
  value: LocaleValues;
  onChange: (v: LocaleValues) => void;
  errors: Record<string, string>;
  /** Son gönderimde dil sırası (hata eşlemesi için). */
  order: string[];
  disabled?: boolean | undefined;
}) {
  const { locales, defaultLocale } = useEnabledLocales();
  const [tab, setTab] = useState(defaultLocale);
  const current = locales.includes(tab) ? tab : defaultLocale;
  const errFor = (l: string, key: string) => {
    const i = order.indexOf(l);
    return i >= 0 ? errors[`translations.${i}.${key}`] : undefined;
  };
  const hasError = (l: string) => fields.some((f) => errFor(l, f.key));
  const set = (key: string, v: string) =>
    onChange({ ...value, [current]: { ...(value[current] ?? {}), [key]: v } });
  const v = value[current] ?? {};
  return (
    <div className="stack">
      {locales.length > 1 ? (
        <div className="locale-tabs">
          <Tabs<string>
            value={current}
            onChange={setTab}
            tabs={locales.map((l) => ({
              value: l,
              label: `${l.toUpperCase()}${l === defaultLocale ? " *" : ""}${hasError(l) ? " ⚠" : ""}${value[l]?.[fields[0]?.key ?? "title"]?.trim() ? "" : " (boş)"}`,
            }))}
          />
        </div>
      ) : null}
      {errors["translations"] ? (
        <div className="alert alert-error" role="alert">
          {errors["translations"]}
        </div>
      ) : null}
      {fields.map((f) =>
        f.kind === "rich" ? (
          <RichTextField
            key={`${current}-${f.key}`}
            label={f.label}
            value={v[f.key] ?? ""}
            error={errFor(current, f.key)}
            disabled={disabled}
            onChange={(x) => set(f.key, x)}
          />
        ) : f.kind === "textarea" ? (
          <TextAreaField
            key={`${current}-${f.key}`}
            label={f.label}
            rows={3}
            maxLength={f.maxLength}
            value={v[f.key] ?? ""}
            hint={f.hint}
            error={errFor(current, f.key)}
            disabled={disabled}
            onChange={(e) => set(f.key, e.target.value)}
          />
        ) : (
          <TextField
            key={`${current}-${f.key}`}
            label={f.label}
            required={f.required && current === defaultLocale}
            maxLength={f.maxLength}
            value={v[f.key] ?? ""}
            hint={f.hint}
            error={errFor(current, f.key)}
            disabled={disabled}
            onChange={(e) => set(f.key, e.target.value)}
          />
        ),
      )}
    </div>
  );
}
