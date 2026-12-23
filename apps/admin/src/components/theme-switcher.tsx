import { useRef, type KeyboardEvent } from "react";
import { THEME_PREFS, useTheme, type ThemePref } from "../lib/theme.ts";

const LABEL: Record<ThemePref, string> = { dark: "Gece", light: "Gündüz", system: "Sistem" };

function Icon({ pref }: { pref: ThemePref }) {
  const common = {
    width: 16,
    height: 16,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    focusable: false,
  };
  if (pref === "dark")
    return (
      <svg {...common}>
        <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />
      </svg>
    );
  if (pref === "light")
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
    );
  return (
    <svg {...common}>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </svg>
  );
}

/**
 * Gece / Gündüz / Sistem seçici. Erişilebilir radyo grubu: Tab ile gruba girilir, ok tuşlarıyla seçilir
 * (WAI-ARIA radio group düzeni). `compact` dar alanlarda etiketleri görsel olarak gizler (ekran okuyucu okur).
 */
export function ThemeSwitcher({ compact = false }: { compact?: boolean }) {
  const { pref, setPref } = useTheme();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const step =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? 1
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? -1
          : 0;
    if (!step) return;
    e.preventDefault();
    const n = (i + step + THEME_PREFS.length) % THEME_PREFS.length;
    const next = THEME_PREFS[n];
    if (!next) return;
    setPref(next);
    refs.current[n]?.focus();
  };

  return (
    <div
      className={`theme-switch ${compact ? "theme-switch-compact" : ""}`}
      role="radiogroup"
      aria-label="Görünüm"
      data-pref={pref}
    >
      <span className="theme-switch-thumb" aria-hidden />
      {THEME_PREFS.map((p, i) => (
        <button
          key={p}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={pref === p}
          tabIndex={pref === p ? 0 : -1}
          title={LABEL[p]}
          onClick={() => setPref(p)}
          onKeyDown={(e) => onKey(e, i)}
        >
          <Icon pref={p} />
          <span className="theme-switch-label">{LABEL[p]}</span>
        </button>
      ))}
    </div>
  );
}
