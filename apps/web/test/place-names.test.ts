import { describe, expect, it } from "vitest";
import { placeName } from "../src/lib/place-names.ts";

describe("mesafe yeri adları", () => {
  it("bilinen Türkçe ad çevrilir, parantez korunur; bilinmeyen ve Türkçe aynen kalır", () => {
    expect(placeName("Deniz", "de")).toBe("Meer");
    expect(placeName("Şehir Merkezi", "en")).toBe("Town centre");
    expect(placeName("Havaalanı (Dalaman)", "de")).toBe("Flughafen (Dalaman)");
    expect(placeName("Otobüs Terminali", "de")).toBe("Busbahnhof");
    expect(placeName("Kaputaş Plajı", "de")).toBe("Kaputaş Plajı");
    expect(placeName("Strand", "de")).toBe("Strand");
    expect(placeName("Deniz", "tr")).toBe("Deniz");
  });
});
