import { describe, expect, it } from "vitest";
import { normalizeKtbDocumentNumber } from "../../src/catalog/index.ts";

describe("KTB belge numarası", () => {
  it.each([
    ["07-6195", "07-6195"],
    ["  07-6195 ", "07-6195"],
    ["07 - 6195", "07-6195"],
    ["07–6195", "07-6195"],
    ["81-1", "81-1"],
    ["01-1234567", "01-1234567"],
  ])("%s → %s", (raw, value) => {
    expect(normalizeKtbDocumentNumber(raw)).toEqual({ ok: true, value });
  });

  it.each(["7-6195", "00-1", "82-1", "07-", "07-12345678", "076195", "07/6195", "AB-1234"])(
    "desteklenmeyen biçim: %s",
    (raw) => {
      expect(normalizeKtbDocumentNumber(raw)).toEqual({ ok: false, reason: "UNSUPPORTED_FORMAT" });
    },
  );

  it("boş", () => {
    expect(normalizeKtbDocumentNumber("  ")).toEqual({ ok: false, reason: "EMPTY" });
    expect(normalizeKtbDocumentNumber(null)).toEqual({ ok: false, reason: "EMPTY" });
  });
});
