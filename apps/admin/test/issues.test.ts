import { describe, expect, it } from "vitest";
import { describeIssue, issuesText } from "../src/lib/issues.ts";

const label = (path: string, body: unknown) => describeIssue({ path, message: "" }, body);

describe("alan hatası etiketi", () => {
  const body = {
    translations: [{ locale: "en" }, { locale: "de" }],
    pools: [{ widthM: 1 }, { widthM: 999 }],
  };
  it("dil, gönderilen satırdan bulunur", () => {
    expect(label("translations.1.seoTitle", body)).toEqual({
      label: "SEO başlığı (DE)",
      localePath: "translations.de.seoTitle",
    });
  });
  it("dilsiz dizide sıra numarası yazılır", () => {
    expect(label("pools.1.widthM", body)).toEqual({
      label: "Havuz 2 › En (m)",
      localePath: "pools.1.widthM",
    });
  });
  it("bilinmeyen alan, boş yol ve gövdesiz istek çökmez", () => {
    expect(label("foo", undefined).label).toBe("foo");
    expect(label("", undefined).label).toBe("");
    expect(label("translations.0.title", undefined).label).toBe("Dil metinleri 1 › Başlık");
  });
  it("bildirim en çok beş satır; özel sunucu mesajı korunur", () => {
    const many = Array.from({ length: 7 }, (_, i) => ({
      path: "x",
      message: `m${i}`,
      label: "Alan",
    }));
    const text = issuesText("Geçersiz istek.", many).split("\n");
    expect(text).toHaveLength(7);
    expect(text.at(-1)).toBe("… ve 2 alan daha");
    expect(issuesText("Tarihler dolu.", []).split("\n")[0]).toBe("Tarihler dolu.");
  });
});
