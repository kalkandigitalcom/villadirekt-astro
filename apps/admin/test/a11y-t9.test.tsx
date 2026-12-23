import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataTable } from "../src/components/table.tsx";

/* T9 — erişilebilirlik düzeltmelerinin kalıcılığı. */

afterEach(() => cleanup());

const rows = [{ id: "a", ad: "Birinci" }];

describe("DataTable klavye ve başlıklar", () => {
  it("satır Enter BIRAKILINCA açılır (basılıyken değil); içteki düğmenin Enter'ı satırı açmaz", () => {
    const open = vi.fn();
    render(
      <DataTable
        rows={rows}
        rowKey={(r) => r.id}
        onRowClick={open}
        columns={[
          { key: "ad", header: "Ad", render: (r) => r.ad },
          { key: "x", header: "", render: () => <button type="button">İç</button> },
        ]}
      />,
    );
    const row = screen.getByText("Birinci").closest("tr") as HTMLElement;
    fireEvent.keyDown(row, { key: "Enter" });
    expect(open).not.toHaveBeenCalled();
    fireEvent.keyUp(row, { key: "Enter" });
    expect(open).toHaveBeenCalledTimes(1);
    const inner = screen.getByRole("button", { name: "İç" });
    fireEvent.keyDown(inner, { key: "Enter" });
    fireEvent.keyUp(inner, { key: "Enter" });
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("boş başlıklı (işlem) sütun ekran okuyucuya ad verir", () => {
    render(
      <DataTable
        rows={rows}
        rowKey={(r) => r.id}
        columns={[
          { key: "ad", header: "Ad", render: (r) => r.ad },
          { key: "x", header: "", render: () => null },
        ]}
      />,
    );
    expect(screen.getByRole("columnheader", { name: "İşlem" })).toBeTruthy();
  });
});
