import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { PhoneField, splitPhone } from "../src/components/phone-field.tsx";

afterEach(() => cleanup());

function Demo({ start = "" }: { start?: string }) {
  const [v, setV] = useState(start);
  return (
    <>
      <PhoneField label="Telefon" home="DE" value={v} onChange={setV} />
      <output>{v}</output>
    </>
  );
}
const number = () => screen.getByLabelText("Telefon") as HTMLInputElement;
const code = () => screen.getByLabelText("Numaranın ülke kodu") as HTMLSelectElement;
const out = () => screen.getByRole("status").textContent;

describe("telefon alanı", () => {
  it("ülke seçilir, numara kodsuz yazılır; baştaki sıfır düşer", () => {
    render(<Demo />);
    expect(code().value).toBe("DE");
    fireEvent.change(number(), { target: { value: "0171 234 5678" } });
    expect(out()).toBe("+491712345678");
    expect(number().value).toBe("0171 234 5678");
    fireEvent.change(code(), { target: { value: "TR" } });
    expect(out()).toBe("+901712345678");
    fireEvent.change(number(), { target: { value: "" } });
    expect(out()).toBe("");
    expect(code().value).toBe("TR");
  });

  it("kodlu numara yapıştırılınca ülke kendiliğinden seçilir", () => {
    render(<Demo />);
    fireEvent.change(number(), { target: { value: "+90 (555) 123 45 67" } });
    expect(code().value).toBe("TR");
    expect(number().value).toBe("555 123 45 67");
    expect(out()).toBe("+905551234567");
  });

  it("kayıtlı numara ayrılır; kodsuz eski kayıt ülke seçilene kadar aynen kalır", () => {
    expect(splitPhone("00971501234567")?.code).toBe("AE");
    expect(splitPhone("0555 123 45 67")).toBeNull();
    render(<Demo start="0555 123 45 67" />);
    expect(code().value).toBe("");
    expect(out()).toBe("0555 123 45 67");
    fireEvent.change(code(), { target: { value: "TR" } });
    expect(out()).toBe("+905551234567");
  });

  it("İtalya'da baştaki sıfır korunur", () => {
    render(<Demo />);
    fireEvent.change(code(), { target: { value: "IT" } });
    fireEvent.change(number(), { target: { value: "06 1234 5678" } });
    expect(out()).toBe("+390612345678");
  });
});
