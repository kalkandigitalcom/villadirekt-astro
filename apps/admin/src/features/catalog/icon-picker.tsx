import {
  FEATURE_ICON_KEYS,
  FEATURE_ICONS,
  isFeatureIconKey,
  suggestFeatureIcon,
  type FeatureIconKey,
} from "@villa/contracts";
import { useId, useMemo, useState } from "react";
import { searchKey } from "../../lib/search.ts";

/**
 * Özellik ikonu (Lucide seçkisi). Panelde tema rengiyle (currentColor) çizilir; sitedeki renk ve boyut site
 * ayarlarından gelir. Çizim verisi kendi kodumuzdan (FEATURE_ICONS) gelir, kullanıcı girdisi değildir.
 */
export function FeatureIconGlyph({ icon, size = 20 }: { icon: FeatureIconKey; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      focusable="false"
      dangerouslySetInnerHTML={{ __html: FEATURE_ICONS[icon].svg }}
    />
  );
}

/**
 * İkon seçici: "Otomatik" (addan öneri) veya listeden bir ikon. Arama ikon adında ve anahtar kelimelerde.
 * `value` null → otomatik; kaydedilen değer null olur ve site addan öneriyi gösterir.
 */
export function FeatureIconPicker({
  value,
  name,
  fallback,
  onChange,
}: {
  value: string | null;
  /** Kaydın (varsayılan dildeki) adı: otomatik öneri için. */
  name: string;
  /** Addan eşleşme yoksa kullanılan ikon (katalog türüne göre). */
  fallback?: FeatureIconKey | undefined;
  onChange: (icon: FeatureIconKey | null) => void;
}) {
  const id = useId();
  const [q, setQ] = useState("");
  const suggested = suggestFeatureIcon(name, fallback);
  const current: FeatureIconKey = isFeatureIconKey(value) ? value : suggested;
  const list = useMemo(() => {
    const f = searchKey(q);
    if (!f) return FEATURE_ICON_KEYS;
    return FEATURE_ICON_KEYS.filter(
      (k) =>
        searchKey(FEATURE_ICONS[k].label).includes(f) ||
        k.includes(f) ||
        FEATURE_ICONS[k].keywords.some((w) => searchKey(w).includes(f)),
    );
  }, [q]);
  return (
    <fieldset className="icon-picker">
      <legend>İkon</legend>
      <div className="icon-picker-current">
        <span className="icon-picker-preview">
          <FeatureIconGlyph icon={current} size={28} />
        </span>
        <span>
          <strong>{FEATURE_ICONS[current].label}</strong>
          <small>
            {value === null
              ? "Otomatik: addan önerildi. Listeden seçerek değiştirebilirsiniz."
              : "Elle seçildi."}
          </small>
        </span>
        {value !== null ? (
          <button type="button" className="icon-picker-auto" onClick={() => onChange(null)}>
            Otomatiğe dön
          </button>
        ) : null}
      </div>
      <label htmlFor={`${id}-q`} className="sr-only">
        İkon ara
      </label>
      <input
        id={`${id}-q`}
        type="search"
        placeholder="İkon ara (havuz, deniz, klima…)"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <div className="icon-picker-grid" role="group" aria-label="İkonlar">
        {list.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={value === k}
            title={FEATURE_ICONS[k].label}
            onClick={() => onChange(k)}
          >
            <FeatureIconGlyph icon={k} size={22} />
            <span>{FEATURE_ICONS[k].label}</span>
          </button>
        ))}
        {list.length === 0 ? <p className="muted">Eşleşen ikon yok.</p> : null}
      </div>
    </fieldset>
  );
}
