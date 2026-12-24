import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { searchEntries, toEntries } from "../src/components/search-select.tsx";
import { SelectField } from "../src/components/ui.tsx";

const REGIONS = [
  ["", "Seçilmedi"],
  ["ant", "Antalya"],
  ["kas", "— Kaş"],
  ["isl", "— — İslamlar"],
  ["kal", "— — Kalkan"],
  ["kem", "— Kemer"],
  ["mug", "Muğla"],
  ["fet", "— Fethiye"],
  ["olu", "— — Ölüdeniz"],
  ["bod", "— Bodrum"],
].map(([value, label]) => ({ value: value!, label: label! }));

function Harness({ onForm, options = REGIONS }: { onForm?: () => void; options?: typeof REGIONS }) {
  const [v, setV] = useState("");
  return (
    <form onChange={onForm} onSubmit={onForm}>
      <SelectField
        label="Bölge"
        value={v}
        onChange={(e) => setV(e.target.value)}
        options={options}
      />
    </form>
  );
}
const field = () => screen.getByLabelText("Bölge") as HTMLSelectElement;
const search = () => screen.getByLabelText("Bölge: yazarak arayın");

afterEach(cleanup);

describe("yazarak aranabilen seçim kutusu", () => {
  it("arama Türkçe karakter farkına takılmaz; ada uyan önce, üst bölgeye uyan sonra gelir", () => {
    const names = (q: string) => searchEntries(toEntries(REGIONS), q).map((e) => e.name);
    expect(names("kas")).toEqual(["Kaş", "İslamlar", "Kalkan"]);
    expect(names("ISLAM")).toEqual(["İslamlar"]);
    expect(names("oludeniz")).toEqual(["Ölüdeniz"]);
    expect(names("kaş kal")).toEqual(["Kalkan"]);
    expect(names("")).toHaveLength(REGIONS.length);
    expect(toEntries(REGIONS)[8]!.path).toBe("Muğla › Fethiye");
    expect(toEntries([{ value: "", label: "— Yok —" }])[0]).toMatchObject({
      name: "— Yok —",
      depth: 0,
    });
  });

  it("harf yazınca açılır, Enter ile seçer; arama formun değişikliği sayılmaz", () => {
    const onForm = vi.fn();
    render(<Harness onForm={onForm} />);
    fireEvent.keyDown(field(), { key: "i" });
    fireEvent.change(search(), { target: { value: "isla" } });
    expect(onForm).not.toHaveBeenCalled();
    const list = screen.getByRole("listbox");
    expect(within(list).getAllByRole("option")).toHaveLength(1);
    expect(within(list).getByText("Antalya › Kaş")).toBeTruthy();
    fireEvent.keyDown(search(), { key: "Enter" });
    expect(field().value).toBe("isl");
    expect(onForm).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(field());
  });

  it("tıklayarak seçer, Esc vazgeçer, sonuç yoksa söyler", () => {
    const { container } = render(<Harness />);
    const open = () => fireEvent.click(container.querySelector(".ss-hit")!);
    open();
    fireEvent.click(within(screen.getByRole("listbox")).getByText("Fethiye"));
    expect(field().value).toBe("fet");
    open();
    fireEvent.change(search(), { target: { value: "zzz" } });
    expect(screen.getByText("“zzz” bulunamadı.")).toBeTruthy();
    fireEvent.keyDown(search(), { key: "Escape" });
    expect(field().value).toBe("fet");
    expect(screen.queryByLabelText("Bölge: yazarak arayın")).toBeNull();
  });

  it("kısa listeler eskisi gibi kalır", () => {
    const { container } = render(<Harness options={REGIONS.slice(0, 5)} />);
    expect(container.querySelector(".ss-hit")).toBeNull();
  });
});
