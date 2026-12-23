import { useState } from "react";
import { Tabs, TextAreaField, TextField } from "../../components/ui.tsx";
import { useLocales } from "../villas/hooks.ts";
import { RichTextField } from "./rich-text.tsx";
import { Icon } from "../../components/icon.tsx";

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
  previewPath,
}: {
  fields: LocaleField[];
  value: LocaleValues;
  onChange: (v: LocaleValues) => void;
  errors: Record<string, string>;
  /** Son gönderimde dil sırası (hata eşlemesi için). */
  order: string[];
  disabled?: boolean | undefined;
  /** Arama sonucu önizlemesinde gösterilecek site yolu (dil, slug). */
  previewPath?: ((locale: string, slug: string) => string) | undefined;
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
  const seo = fields.filter((f) => f.key.startsWith("seo"));
  const main = fields.filter((f) => !f.key.startsWith("seo"));
  const renderField = (f: LocaleField) =>
    f.kind === "rich" ? (
      <RichTextField
        key={`${current}-${f.key}`}
        label={f.label}
        value={v[f.key] ?? ""}
        error={errFor(current, f.key)}
        disabled={disabled}
        onChange={(x) => set(f.key, x)}
      />
    ) : (
      <div key={`${current}-${f.key}`} className="counted">
        {f.kind === "textarea" ? (
          <TextAreaField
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
            label={f.label}
            required={f.required && current === defaultLocale}
            maxLength={f.maxLength}
            value={v[f.key] ?? ""}
            hint={f.hint}
            error={errFor(current, f.key)}
            disabled={disabled}
            onChange={(e) => set(f.key, e.target.value)}
          />
        )}
        {SEO_LIMIT[f.key] ? (
          <span
            className={`char-count ${(v[f.key] ?? "").length > (SEO_LIMIT[f.key] ?? 0) ? "is-over" : ""}`}
            aria-hidden
          >
            {(v[f.key] ?? "").length}/{SEO_LIMIT[f.key]}
          </span>
        ) : null}
      </div>
    );
  return (
    <div className="stack">
      {locales.length > 1 ? (
        <div className="locale-tabs">
          <Tabs<string>
            value={current}
            onChange={setTab}
            tabs={locales.map((l) => ({
              value: l,
              label: (
                <>
                  {`${l.toUpperCase()}${l === defaultLocale ? " *" : ""}`}
                  {hasError(l) ? (
                    <Icon name="alert" size={14} className="icon-warn" label="hata var" />
                  ) : null}
                  {value[l]?.[fields[0]?.key ?? "title"]?.trim() ? "" : " (boş)"}
                </>
              ),
            }))}
          />
        </div>
      ) : null}
      {errors["translations"] ? (
        <div className="alert alert-error" role="alert">
          {errors["translations"]}
        </div>
      ) : null}
      {main.map(renderField)}
      {seo.length ? (
        <fieldset className="seo-box">
          <legend>Arama motoru (SEO)</legend>
          <SeoPreview
            title={v["seoTitle"]?.trim() || v["title"]?.trim() || ""}
            description={v["seoDescription"]?.trim() || v["excerpt"]?.trim() || ""}
            path={previewPath && v["slug"]?.trim() ? previewPath(current, v["slug"].trim()) : null}
          />
          {seo.map(renderField)}
        </fieldset>
      ) : null}
    </div>
  );
}

/** Önerilen (zorunlu olmayan) uzunluklar; yalnız sayaç rengi için. */
const SEO_LIMIT: Record<string, number> = { seoTitle: 60, seoDescription: 160 };

/** Arama sonucu benzeri önizleme (yalnız gösterim; boş SEO alanında başlık/özet kullanılır). */
function SeoPreview({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: string | null;
}) {
  return (
    <div className="seo-preview" aria-label="Arama sonucu önizlemesi">
      <span className="seo-url">{path ?? "Adres kaydedince oluşur"}</span>
      <span className="seo-title">{title || "Başlık girilmedi"}</span>
      <span className="seo-desc">
        {description || "Açıklama girilmedi; arama motoru sayfadan seçer."}
      </span>
    </div>
  );
}
