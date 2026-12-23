import { FILLED_ICONS, ICON_PATHS, type IconName } from "../lib/icons.ts";

/** Ada içi arayüz simgesi (dekoratif). */
export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  const filled = FILLED_ICONS.includes(name);
  return (
    <svg
      className="ui-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={filled ? 1 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}
