import { useEffect, useRef, useState, type ReactNode } from "react";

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
  rowClassName,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  caption?: string;
  /** Satıra ek sınıf (ör. duruma göre renk). Renk tek başına bilgi taşımamalı (WCAG 1.4.1). */
  rowClassName?: (row: T) => string;
}) {
  // Yatay kaydırma gerekirse alan klavyeyle odaklanabilir olur (WCAG 2.1.1, axe scrollable-region-focusable).
  const wrap = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const check = () => setScrolls(el.scrollWidth > el.clientWidth + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div
      className="table-wrap"
      ref={wrap}
      {...(scrolls
        ? { tabIndex: 0, role: "region", "aria-label": caption ?? "Tablo (yatay kaydırılabilir)" }
        : {})}
    >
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
                {c.header || <span className="sr-only">İşlem</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              role="row"
              className={`${onRowClick ? "clickable" : ""} ${rowClassName?.(row) ?? ""}`.trim()}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              // Enter tuş BIRAKILINCA açar: basılıyken açılırsa, açılan panelde odaklanan düğme aynı
              // tuş vuruşuyla tetiklenip paneli hemen kapatıyordu (T9 klavye denetimi).
              // Yalnız satırın kendisi odaktayken; içteki bağlantı/düğmenin Enter'ı satırı açmaz.
              onKeyDown={
                onRowClick
                  ? (e) =>
                      e.key === "Enter" && e.target === e.currentTarget
                        ? e.preventDefault()
                        : undefined
                  : undefined
              }
              onKeyUp={
                onRowClick
                  ? (e) =>
                      e.key === "Enter" && e.target === e.currentTarget
                        ? onRowClick(row)
                        : undefined
                  : undefined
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
