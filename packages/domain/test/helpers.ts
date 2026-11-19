import { calendarDate, type CalendarDate } from "../src/calendar/calendar-date.ts";
import { dateRange, type DateRange } from "../src/calendar/date-range.ts";
import { fromDecimal, type Currency, type Money } from "../src/money/money.ts";

/** Kısa test yardımcıları. */
export const d = (value: string): CalendarDate => calendarDate(value);
export const r = (start: string, end: string): DateRange => dateRange(d(start), d(end));
/** "10000" veya "10000.50" gibi TAM birimden Money. */
export const m = (major: string | number, currency: Currency = "TRY"): Money =>
  fromDecimal(String(major), currency);
