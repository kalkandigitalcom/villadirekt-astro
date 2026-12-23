/** İçeriğin çevirisi bulunan diller: kısa kod çipleri (yalnız gösterim). */
export function LocaleChips({ locales }: { locales: string[] }) {
  if (locales.length === 0) return <span className="muted">—</span>;
  return (
    <span
      className="locale-chips"
      aria-label={`Diller: ${locales.map((l) => l.toUpperCase()).join(", ")}`}
    >
      {locales.map((l) => (
        <span key={l} className="locale-chip">
          {l.toUpperCase()}
        </span>
      ))}
    </span>
  );
}
