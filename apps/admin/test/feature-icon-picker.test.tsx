import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FeatureIconPicker } from "../src/features/catalog/icon-picker.tsx";

afterEach(() => cleanup());

describe("özellik ikon seçici", () => {
  it("boşken addan öneri gösterir; arama süzer; seçim ve otomatiğe dönüş", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <FeatureIconPicker value={null} name="Özel Havuz" onChange={onChange} />,
    );
    expect(screen.getByText(/Otomatik: addan önerildi/)).toBeTruthy();
    expect(screen.getAllByText("Havuz").length).toBeGreaterThan(0);
    fireEvent.change(screen.getByPlaceholderText(/İkon ara/), { target: { value: "klima" } });
    const buttons = screen.getAllByRole("button", { pressed: false });
    expect(buttons.map((b) => b.getAttribute("title"))).toContain("Klima");
    expect(buttons.map((b) => b.getAttribute("title"))).not.toContain("Havuz");
    fireEvent.click(screen.getByTitle("Klima"));
    expect(onChange).toHaveBeenLastCalledWith("air-vent");
    rerender(<FeatureIconPicker value="air-vent" name="Özel Havuz" onChange={onChange} />);
    expect(screen.getByTitle("Klima").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByText("Otomatiğe dön"));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});
