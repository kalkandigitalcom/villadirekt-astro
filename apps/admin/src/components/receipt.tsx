import type { ReactNode } from "react";

/** Fiş satırı (tutar dökümü): etiket solda, değer sağda; `strong` toplam satırını vurgular. */
export function ReceiptLine({
  label,
  value,
  strong,
}: {
  label: string;
  value: ReactNode;
  strong?: boolean;
}) {
  return (
    <div className={`receipt-line ${strong ? "is-total" : ""}`}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
