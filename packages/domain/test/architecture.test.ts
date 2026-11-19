import { describe, expect, it } from "vitest";
import pkg from "../package.json" with { type: "json" };

/**
 * Mimari koruma testi: domain paketi çalışma zamanı bağımlılığı EDİNEMEZ.
 * Bir gün biri buraya bir kütüphane eklerse bu test bilinçli olarak kırılır;
 * karar bir ADR ile verilmeden geçilmemelidir (bkz. docs/adr/0002).
 */
describe("@villa/domain mimari sınırı", () => {
  it("çalışma zamanı bağımlılığı yoktur", () => {
    expect("dependencies" in pkg ? pkg.dependencies : {}).toEqual({});
  });

  it("peer bağımlılığı yoktur", () => {
    expect("peerDependencies" in pkg ? pkg.peerDependencies : {}).toEqual({});
  });
});
