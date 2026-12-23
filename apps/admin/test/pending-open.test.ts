import { describe, expect, it } from "vitest";
import type { CalBlock } from "../src/features/calendar.ts";
import { occupancyRules } from "../src/features/reservations/occupancy-calendar.tsx";

const block = (over: Partial<CalBlock>): CalBlock => ({
  id: over.id ?? "b",
  kind: "reservation",
  checkIn: "2027-07-08",
  checkOut: "2027-07-12",
  firstNight: "2027-07-08",
  lastNight: "2027-07-11",
  nights: 4,
  ...over,
});

describe("onay bekleyen talep takvimi kapatmaz (0020)", () => {
  it("bekleyen talep tarihleri seçilebilir; onaylı tarihler seçilemez", () => {
    const pending = occupancyRules([block({ status: "pending" })]);
    expect(pending.checkInAllowed("2027-07-09")).toBe(true);
    expect(pending.checkOutAllowed("2027-07-07", "2027-07-13")).toBe(true);
    const confirmed = occupancyRules([block({ status: "confirmed" })]);
    expect(confirmed.checkInAllowed("2027-07-09")).toBe(false);
    expect(confirmed.checkOutAllowed("2027-07-07", "2027-07-13")).toBe(false);
  });
});
