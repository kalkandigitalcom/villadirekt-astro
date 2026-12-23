import { afterEach, describe, expect, it } from "vitest";
import { useState } from "react";
import { act, cleanup, render, screen, fireEvent } from "@testing-library/react";

afterEach(cleanup);
import { RichEditor } from "../src/components/rich-editor.tsx";
import { toEditorHtml } from "../src/components/rich-html.ts";

type Ed = HTMLElement & {
  editor: { commands: { setContent: (h: string, o: object) => void; selectAll: () => void } };
};

function Harness({ initial, out }: { initial: string; out: { v: string } }) {
  const [v, setV] = useState(initial);
  return (
    <RichEditor
      label="Açıklama"
      value={v}
      onChange={(h) => {
        out.v = h;
        setV(h);
      }}
    />
  );
}

describe("toEditorHtml", () => {
  it("eski düz metni kaçışlayıp paragraflara böler; HTML'i aynen bırakır", () => {
    expect(toEditorHtml("A & <b>\nikinci satır\n\nYeni paragraf")).toBe(
      "<p>A &amp; &lt;b&gt;<br>ikinci satır</p><p>Yeni paragraf</p>",
    );
    expect(toEditorHtml("<p>x</p>")).toBe("<p>x</p>");
    expect(toEditorHtml("  ")).toBe("");
    expect(toEditorHtml(null)).toBe("");
  });
});

describe("RichEditor", () => {
  it("eski düz metni paragraflarla gösterir, değiştirilmedikçe değeri değiştirmez", () => {
    const out = { v: "unchanged" };
    render(<Harness initial={"Birinci\n\nİkinci"} out={out} />);
    const box = screen.getByRole("textbox", { name: "Açıklama" });
    expect(box.querySelectorAll("p")).toHaveLength(2);
    expect(out.v).toBe("unchanged");
  });

  it("biçimli içerik HTML olarak döner; boşaltılınca boş metin", () => {
    const out = { v: "" };
    render(<Harness initial="" out={out} />);
    const box = screen.getByRole("textbox", { name: "Açıklama" }) as Ed;
    act(() =>
      box.editor.commands.setContent("<h2>Başlık</h2><ul><li><p>Havuz</p></li></ul>", {
        emitUpdate: true,
      }),
    );
    expect(out.v).toBe("<h2>Başlık</h2><ul><li><p>Havuz</p></li></ul>");
    expect(
      (screen.getByRole("combobox", { name: "Metin türü" }) as HTMLSelectElement).value,
    ).toBeTruthy();
    act(() => box.editor.commands.setContent("", { emitUpdate: true }));
    expect(out.v).toBe("");
  });

  it("bağlantı: güvensiz adres reddedilir", () => {
    const out = { v: "" };
    render(<Harness initial="<p>metin</p>" out={out} />);
    fireEvent.click(screen.getByRole("button", { name: "Bağlantı" }));
    const input = screen.getByLabelText("Bağlantı adresi");
    fireEvent.change(input, { target: { value: "javascript:alert(1)" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByRole("alert").textContent).toMatch(/https:\/\//);
    expect(out.v).toBe("");
  });
});
