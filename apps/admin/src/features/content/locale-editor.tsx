import { useState } from "react";
import { RichEditor } from "../../components/rich-editor-lazy.tsx";
import { Button, TextAreaField, TextField } from "../../components/ui.tsx";
import { useMe } from "../../lib/auth.ts";
import { formLocale } from "../inquiries.tsx";
import { useLocales } from "../villas/hooks.ts";
import { Icon } from "../../components/icon.tsx";
import "../../content.css";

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
  /** Uzun metin alanının satır sayısı. */
  rows?: number;
  maxLength?: number;
}
export interface LocaleView {
  locale?: string;
  google?: boolean;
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
  view,
  onView,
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
  /** Açık dil ve açık bölüm: kayıttan sonra form yeniden kurulunca aynı yerde kalmak için dışarıda tutulur. */
  view?: LocaleView | undefined;
  onView?: ((v: LocaleView) => void) | undefined;
}) {
  const { locales, defaultLocale } = useEnabledLocales();
  const [own, setOwn] = useState<LocaleView>({});
  const at = view ?? own;
  const go = (p: LocaleView) => (onView ?? setOwn)({ ...at, ...p });
  const current = at.locale && locales.includes(at.locale) ? at.locale : defaultLocale;
  const errFor = (l: string, key: string) => {
    const i = order.indexOf(l);
    return i >= 0 ? errors[`translations.${i}.${key}`] : undefined;
  };
  const hasError = (l: string) => fields.some((f) => errFor(l, f.key));
  const set = (key: string, v: string) =>
    onChange({ ...value, [current]: { ...(value[current] ?? {}), [key]: v } });
  const v = value[current] ?? {};
  // Google metni olan kayıtlarda adres de o bölümdedir: ikisi de başlıktan kendiliğinden oluşur.
  const hasSeo = fields.some((f) => f.key.startsWith("seo"));
  const isGoogle = (f: LocaleField) => f.key.startsWith("seo") || (hasSeo && f.key === "slug");
  const seo = fields.filter(isGoogle);
  const main = fields.filter((f) => !isGoogle(f));
  const open = at.google || seo.some((f) => errFor(current, f.key));
  const renderField = (f: LocaleField) =>
    f.kind === "rich" ? (
      <RichEditor
        full
        key={`${current}-${f.key}`}
        label={f.label}
        value={v[f.key] ?? ""}
        error={errFor(current, f.key)}
        disabled={disabled}
        onChange={(x) => set(f.key, x)}
      />
    ) : (
      <div key={`${current}-${f.key}`} className={`counted ${f === fields[0] ? "is-lead" : ""}`}>
        {f.kind === "textarea" ? (
          <TextAreaField
            label={f.label}
            rows={f.rows ?? 3}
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
        <div className="lt" role="tablist" aria-label="Dil">
          {locales.map((l) => {
            const filled = Boolean(value[l]?.[fields[0]?.key ?? "title"]?.trim());
            return (
              <button
                key={l}
                type="button"
                role="tab"
                aria-selected={l === current}
                className={filled ? "is-filled" : ""}
                onClick={() => go({ locale: l })}
              >
                <b>{l.toUpperCase()}</b> {formLocale(l)}
                {hasError(l) ? (
                  <Icon name="alert" size={15} className="icon-warn" label="hata var" />
                ) : filled ? (
                  <Icon name="check" size={15} label="yazıldı" />
                ) : (
                  <small>boş</small>
                )}
              </button>
            );
          })}
        </div>
      ) : null}
      {errors["translations"] ? (
        <div className="alert alert-error" role="alert">
          {errors["translations"]}
        </div>
      ) : null}
      {main.map(renderField)}
      {seo.length ? (
        <section className="gs" aria-label="Google’da görünüm">
          <div className="gs-head">
            <h3>Google’da böyle görünür</h3>
            {disabled ? null : (
              <Button size="sm" aria-expanded={open} onClick={() => go({ google: !open })}>
                {open ? "Kapat" : "Adresi ve metni değiştir"}
              </Button>
            )}
          </div>
          <SeoPreview
            title={v["seoTitle"]?.trim() || v[fields[0]?.key ?? "title"]?.trim() || ""}
            description={v["seoDescription"]?.trim() || v["excerpt"]?.trim() || ""}
            path={previewPath && v["slug"]?.trim() ? previewPath(current, v["slug"].trim()) : null}
          />
          {open ? seo.map(renderField) : null}
        </section>
      ) : null}
    </div>
  );
}

/** Önerilen (zorunlu olmayan) uzunluklar; yalnız sayaç rengi için. */
const SEO_LIMIT: Record<string, number> = { seoTitle: 60, seoDescription: 160 };

/** Arama sonucu benzeri önizleme (yalnız gösterim; boş SEO alanında başlık/özet kullanılır). */
export function SeoPreview({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: string | null;
}) {
  const me = useMe();
  const host = me.data?.siteUrl?.replace(/^https?:\/\//, "").replace(/\/$/, "") ?? "";
  return (
    <div className="seo-preview" aria-label="Arama sonucu önizlemesi">
      <span className="seo-url">{path ? host + path : "Adres kaydedince oluşur"}</span>
      <span className="seo-title">{title || "Başlık girilmedi"}</span>
      <span className="seo-desc">
        {description || "Açıklama yazılmadı, Google sayfadan kendi seçer."}
      </span>
    </div>
  );
}
