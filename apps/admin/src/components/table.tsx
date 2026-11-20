import type { ReactNode } from "react";

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  /** Mobilde gizle (kart görünümünde gereksiz sütun). */
  hideOnMobile?: boolean;
  align?: "right";
}

/**
 * Masaüstünde tablo, dar ekranda kart listesi (CSS, `data-label` ile).
 * Rol öznitelikleri açıkça verilir: tarayıcılar `display` değiştirilen tablolarda tablo anlamını
 * erişilebilirlik ağacından düşürür; mobil kart görünümünde ekran okuyucu satır/hücre bilgisini kaybetmesin.
 */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  onRowClick,
  caption,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  caption?: string;
}) {
  return (
    <div className="table-wrap">
      <table className="table" role="table">
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead role="rowgroup">
          <tr role="row">
            {columns.map((c) => (
              <th
                key={c.key}
                className={`${c.align === "right" ? "num" : ""} ${c.hideOnMobile ? "hide-mobile" : ""}`}
                scope="col"
                role="columnheader"
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              role="row"
              className={onRowClick ? "clickable" : ""}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              onKeyDown={
                onRowClick ? (e) => (e.key === "Enter" ? onRowClick(row) : undefined) : undefined
              }
              tabIndex={onRowClick ? 0 : undefined}
            >
              {columns.map((c) => (
                <td
                  key={c.key}
                  role="cell"
                  data-label={c.header}
                  className={`${c.align === "right" ? "num" : ""} ${c.hideOnMobile ? "hide-mobile" : ""}`}
                >
                  {c.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
