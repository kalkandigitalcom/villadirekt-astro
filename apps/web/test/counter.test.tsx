// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Counter } from "../src/islands/Counter.tsx";

describe("React adası (iskelet doğrulaması)", () => {
  it("render edilir ve etkileşime yanıt verir", () => {
    render(<Counter initial={2} />);
    const button = screen.getByRole("button");
    expect(button.textContent).toBe("Sayaç: 2");
    fireEvent.click(button);
    expect(button.textContent).toBe("Sayaç: 3");
  });
});
