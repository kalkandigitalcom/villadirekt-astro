import { expect, it } from "vitest";
import { rangeTr } from "../src/lib/dates.ts";

it("dönem ay adıyla yazılır", () => {
  expect(rangeTr("2027-04-15", "2027-04-30")).toBe("15 – 30 Nisan 2027");
  expect(rangeTr("2027-06-15", "2027-09-15")).toBe("15 Haziran – 15 Eylül 2027");
  expect(rangeTr("2027-12-20", "2028-01-05")).toBe("20 Aralık 2027 – 5 Ocak 2028");
  expect(rangeTr("2027-12-31", "2027-12-31")).toBe("31 Aralık 2027");
});
