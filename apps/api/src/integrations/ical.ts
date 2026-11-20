import { addDays, BUSINESS_TIME_ZONE, parseCalendarDate, type CalendarDate } from "@villa/domain";

/**
 * iCal (RFC 5545) AYRIŞTIRICISI — saf, ağ/DB yok.
 *
 * Eski ayrıştırıcıya göre düzeltmeler:
 * - UTC saatli tarih ("…T220000Z") İstanbul gününe çevrilir (eskisi saat kısmını atıp bir gün kaydırabiliyordu).
 * - Gerçek takvim günü doğrulanır (30 Şubat reddedilir).
 * - `STATUS:CANCELLED` olaylar takvimi kapatmaz.
 * - DTEND yoksa: tarih-only başlangıçta 1 gece (RFC 5545 §3.6.1), DURATION:PnD destekli.
 * - VCALENDAR sarmalı zorunlu: hata sayfası "boş takvim" sanılıp tüm doluluk silinmez.
 * - Açıklama (DESCRIPTION) saklanmaz: kanal misafir adı/telefonu içerebilir (veri minimizasyonu).
 * Bilinçli sınır: RRULE (tekrarlayan olay) genişletilmez; kiralama kanalları tekrar kullanmaz.
 */
export interface IcalEvent {
  uid: string;
  start: CalendarDate;
  end: CalendarDate;
  summary: string | null;
}

export interface IcalParseResult {
  events: IcalEvent[];
  skipped: number;
  total: number;
}

export class IcalParseError extends Error {
  constructor(readonly code: "not_icalendar" | "too_many_events") {
    super(`ical_${code}`);
  }
}

export const MAX_EVENTS = 5000;
const LOCAL_MARKER = "X-VILLA-SOURCE";

function unfold(raw: string): string[] {
  const out: string[] = [];
  for (const line of raw.replace(/\r\n?/g, "\n").split("\n")) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && out.length > 0)
      out[out.length - 1] += line.slice(1);
    else out.push(line);
  }
  return out;
}

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

function prop(line: string): Prop | null {
  // Parametre değerleri tırnak içinde ':' içerebilir.
  let inQuote = false;
  let colon = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuote = !inQuote;
    else if (ch === ":" && !inQuote) {
      colon = i;
      break;
    }
  }
  if (colon < 0) return null;
  const [name = "", ...rawParams] = line.slice(0, colon).split(";");
  const params: Record<string, string> = {};
  for (const p of rawParams) {
    const eq = p.indexOf("=");
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name: name.toUpperCase(), params, value: line.slice(colon + 1) };
}

function istanbulDate(utc: Date): CalendarDate | null {
  if (Number.isNaN(utc.getTime())) return null;
  return parseCalendarDate(utc.toLocaleDateString("en-CA", { timeZone: BUSINESS_TIME_ZONE }));
}

/** DTSTART/DTEND → takvim günü. */
export function icalDate(p: Prop): CalendarDate | null {
  const v = p.value.trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(v);
  if (!m) return null;
  const [, y, mo, d, hh, mi, ss, z] = m;
  const day = parseCalendarDate(`${y}-${mo}-${d}`);
  if (!day) return null;
  if (hh !== undefined && z) return istanbulDate(new Date(`${y}-${mo}-${d}T${hh}:${mi}:${ss}Z`));
  // Tarih-only veya yerel/TZID saat: takvim günü olduğu gibi (konaklama günü saatten bağımsız).
  return day;
}

function unescapeText(v: string): string {
  return v
    .replace(/\\n/gi, " ")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\")
    .trim();
}

export function parseIcal(raw: string): IcalParseResult {
  const lines = unfold(raw);
  if (!lines.some((l) => l.trim().toUpperCase() === "BEGIN:VCALENDAR"))
    throw new IcalParseError("not_icalendar");
  const blocks: Prop[][] = [];
  let current: Prop[] | null = null;
  for (const line of lines) {
    const upper = line.trim().toUpperCase();
    if (upper === "BEGIN:VEVENT") current = [];
    else if (upper === "END:VEVENT") {
      if (current) blocks.push(current);
      current = null;
      if (blocks.length > MAX_EVENTS) throw new IcalParseError("too_many_events");
    } else if (current && line.length > 0) {
      const p = prop(line);
      if (p) current.push(p);
    }
  }
  const events: IcalEvent[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const block of blocks) {
    const get = (n: string) => block.find((p) => p.name === n);
    const uid = get("UID")?.value.trim();
    const startProp = get("DTSTART");
    const status = get("STATUS")?.value.trim().toUpperCase();
    if (
      get(LOCAL_MARKER) ||
      status === "CANCELLED" ||
      !uid ||
      uid.length > 500 ||
      !startProp ||
      seen.has(uid)
    ) {
      skipped += 1;
      continue;
    }
    const start = icalDate(startProp);
    const endProp = get("DTEND");
    let end = endProp ? icalDate(endProp) : null;
    if (!endProp && start) {
      const dur = /^P(\d{1,3})D$/.exec(get("DURATION")?.value.trim() ?? "");
      end = dur
        ? addDays(start, Number(dur[1]))
        : /^\d{8}$/.test(startProp.value.trim())
          ? addDays(start, 1)
          : null;
    }
    if (!start || !end || end <= start) {
      skipped += 1;
      continue;
    }
    seen.add(uid);
    const summary = get("SUMMARY")?.value;
    events.push({
      uid,
      start,
      end,
      summary: summary ? unescapeText(summary).slice(0, 200) || null : null,
    });
  }
  return { events, skipped, total: blocks.length };
}
