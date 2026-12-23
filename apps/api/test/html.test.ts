import { describe, expect, it } from "vitest";
import { plainExcerpt, richTextFromStored, sanitizeRichText } from "../src/content/html.ts";

describe("zengin metin yardımcıları", () => {
  it("editör HTML'i temizlenir: betik, olay özniteliği, güvensiz bağlantı atılır", () => {
    expect(
      sanitizeRichText(
        '<p onclick="x()">A<script>alert(1)</script> <a href="javascript:x">b</a></p><table style="min-width:75px"><colgroup><col></colgroup><tbody><tr><td colspan="1" rowspan="1"><p>c</p></td></tr></tbody></table>',
      ),
    ).toBe(
      '<p>A <a>b</a></p><table><tbody><tr><td colspan="1" rowspan="1"><p>c</p></td></tr></tbody></table>',
    );
  });

  it("saklanan eski düz metin kaçışlanıp paragraflara bölünür; HTML yeniden temizlenir", () => {
    expect(richTextFromStored("A & <b>\nikinci\n\nYeni")).toBe(
      "<p>A &amp; &lt;b&gt;<br>ikinci</p><p>Yeni</p>",
    );
    expect(richTextFromStored("<p>x<img src=y></p>")).toBe("<p>x</p>");
    expect(richTextFromStored("   ")).toBeNull();
    expect(richTextFromStored(null)).toBeNull();
  });

  it("düz metin özeti: bloklar boşlukla ayrılır, varlıklar çözülür", () => {
    expect(
      plainExcerpt("<h2>Başlık</h2><p>Kaş &amp; Kalkan</p><ul><li><p>Havuz</p></li></ul>", 500),
    ).toBe("Başlık Kaş & Kalkan Havuz");
    expect(plainExcerpt("Eski düz metin\n\nikinci", 500)).toBe("Eski düz metin ikinci");
  });
});
