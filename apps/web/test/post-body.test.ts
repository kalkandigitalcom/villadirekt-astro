import { describe, expect, it } from "vitest";
import { postBody } from "../src/lib/post-body.ts";

describe("blog yazısı gövdesi", () => {
  it("ara başlıklara kimlik verir, içindekileri düz metinle çıkarır, okuma süresini hesaplar", () => {
    const b = postBody(
      `<p>${"kelime ".repeat(400)}</p><h2>Kaputaş &amp; <strong>Patara</strong></h2><p>x</p><h2 style="text-align:left">Kalkan</h2><h2></h2>`,
    );
    expect(b.toc).toEqual([
      { id: "b-1", text: "Kaputaş & Patara" },
      { id: "b-2", text: "Kalkan" },
    ]);
    expect(b.html).toContain('<h2 id="b-1">Kaputaş &amp; <strong>Patara</strong></h2>');
    expect(b.html).toContain('<h2 id="b-2">Kalkan</h2>');
    expect(b.minutes).toBe(2);
  });
});
