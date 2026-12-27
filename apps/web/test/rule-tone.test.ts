import { describe, expect, it } from "vitest";
import { ruleTone } from "../src/lib/rule-tone.ts";

describe("ev kuralının yönü", () => {
  it.each([
    "Rauchen in Innenräumen nicht erlaubt",
    "Keine Haustiere erlaubt",
    "Keine Männergruppen erlaubt",
    "İç Mekanlarda Sigara İçilmez",
    "Bu Villada Evcil Hayvan Kabul Edilmiyor",
    "Parti Düzenlenemez",
    "Ek Misafir Kabul Edilmez",
    "Bebekler için uygun değil",
    "Sigara içmek yasaktır",
    "No pets allowed",
    "Smoking is not allowed",
    "Not suitable for babies",
  ])("yasak: %s", (x) => expect(ruleTone(x)).toBe("no"));
  it.each([
    "Für Babys geeignet (0–2)",
    "Kinderfreundlich (2–12)",
    "Bebekler İçin Uygun (0-2)",
    "Evcil hayvan kabul edilir",
    "Pets allowed",
    "Child-friendly",
  ])("izinli: %s", (x) => expect(ruleTone(x)).toBe("yes"));
  it.each(["Giriş saati 16:00", "Anreise ab 16 Uhr", "Kaution bei Ankunft"])("belirsiz: %s", (x) =>
    expect(ruleTone(x)).toBeNull(),
  );
});
