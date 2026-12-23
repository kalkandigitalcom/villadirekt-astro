import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeTime, TimeField } from "../src/components/time-field.tsx";

/* Saat alanı: 24 saat (AM/PM yok), tıklayınca liste, elle yazım düzeltilir, hatalı saat uyarılır. */

afterEach(cleanup);

function Harness({ initial = null as string | null, spy = (_: string | null) => {} }) {
  const [v, setV] = useState<string | null>(initial);
  return (
    <TimeField
      label="Giriş saati"
      value={v}
      onChange={(x) => {
        setV(x);
        spy(x);
      }}
    />
  );
}

describe("saat alanı", () => {
  it("elle yazım SS:DD'ye çevrilir; geçersiz null", () => {
    expect(normalizeTime("16")).toBe("16:00");
    expect(normalizeTime("930")).toBe("09:30");
    expect(normalizeTime("9.15")).toBe("09:15");
    expect(normalizeTime("2359")).toBe("23:59");
    expect(normalizeTime("7:5")).toBe("07:05");
    for (const bad of ["24", "25:00", "12:60", "abc", "1:2:3"])
      expect(normalizeTime(bad)).toBeNull();
  });

  it("tıklayınca 24 saatlik liste açılır (00:00–23:30, AM/PM yok); seçilen değer yazılır", () => {
    const spy = vi.fn();
    render(<Harness initial="16:00" spy={spy} />);
    const input = screen.getByRole("combobox", { name: "Giriş saati" }) as HTMLInputElement;
    expect(input.type).toBe("text");
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.click(input);
    const options = screen.getAllByRole("option").map((o) => o.textContent);
    expect(options).toHaveLength(48);
    expect(options[0]).toBe("00:00");
    expect(options[47]).toBe("23:30");
    expect(options.some((o) => /AM|PM|ÖÖ|ÖS/.test(o ?? ""))).toBe(false);
    expect(screen.getByRole("option", { name: "16:00" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    fireEvent.click(screen.getByRole("option", { name: "16:30" }));
    expect(spy).toHaveBeenLastCalledWith("16:30");
    expect(input.value).toBe("16:30");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("klavye: ↓ açar ve ilerler, Enter seçer, Esc kapatır", () => {
    const spy = vi.fn();
    render(<Harness initial="10:00" spy={spy} />);
    const input = screen.getByRole("combobox", { name: "Giriş saati" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getByRole("listbox")).toBeTruthy();
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(spy).toHaveBeenLastCalledWith("10:30");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("elle yazılan saat çıkışta düzeltilir; hatalıysa uyarı; × temizler", () => {
    const spy = vi.fn();
    render(<Harness spy={spy} />);
    const input = screen.getByRole("combobox", { name: "Giriş saati" }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "930" } });
    fireEvent.blur(input);
    expect(spy).toHaveBeenLastCalledWith("09:30");
    expect(input.value).toBe("09:30");
    fireEvent.change(input, { target: { value: "25:00" } });
    fireEvent.blur(input);
    expect(screen.getByRole("alert").textContent).toMatch(/SS:DD/);
    expect(spy).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Giriş saati temizle" }));
    expect(spy).toHaveBeenLastCalledWith(null);
    expect(input.value).toBe("");
  });
});
