import { TextField } from "../components/ui.tsx";
import { useLocales } from "./villas/hooks.ts";

export interface NameTranslation {
  locale: string;
  name: string;
  slug?: string | undefined;
}

/** Açık dillerin her biri için ad (ve istenirse slug) alanları. Varsayılan dil zorunlu. */
export function TranslationFields({
  value,
  onChange,
  withSlug,
  errors,
}: {
  value: NameTranslation[];
  onChange: (v: NameTranslation[]) => void;
  withSlug?: boolean;
  errors?: Record<string, string>;
}) {
  const locales = useLocales();
  const enabled = (locales.data?.items ?? []).filter((l) => l.isEnabled).map((l) => l.code);
  const def = locales.data?.defaultLocale ?? "tr";
  const get = (l: string) => value.find((t) => t.locale === l);
  const set = (l: string, patch: Partial<NameTranslation>) =>
    onChange(
      get(l)
        ? value.map((t) => (t.locale === l ? { ...t, ...patch } : t))
        : [...value, { locale: l, name: "", ...patch }],
    );
  return (
    <div className="stack">
      {(enabled.length ? enabled : ["tr"]).map((l) => (
        <div key={l} className={withSlug ? "grid grid-2" : ""}>
          <TextField
            label={`Ad (${l.toUpperCase()})${l === def ? " *" : ""}`}
            value={get(l)?.name ?? ""}
            error={
              errors?.[`translations.${l}.name`] ??
              (l === def ? errors?.["translations"] : undefined)
            }
            onChange={(e) => set(l, { name: e.target.value })}
          />
          {withSlug ? (
            <TextField
              label={`Adres (${l.toUpperCase()})`}
              hint="Boşsa addan üretilir"
              value={get(l)?.slug ?? ""}
              error={errors?.[`translations.${l}.slug`]}
              onChange={(e) => set(l, { slug: e.target.value })}
            />
          ) : null}
        </div>
      ))}
    </div>
  );
}

/** Boş adlı dilleri atar; boş slug gönderilmez. */
export const cleanTranslations = (v: NameTranslation[]) =>
  v
    .filter((t) => t.name.trim())
    .map((t) => ({
      locale: t.locale,
      name: t.name.trim(),
      ...(t.slug?.trim() ? { slug: t.slug.trim() } : {}),
    }));
