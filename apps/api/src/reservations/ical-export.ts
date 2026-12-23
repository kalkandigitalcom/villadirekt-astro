import { addDays, type CalendarDate } from "@villa/domain";
import { villaBlocks, villaIcalExports } from "@villa/db/schema";
import type { Database } from "@villa/db";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { AdminServices } from "../http/context.ts";
import type { Tx } from "../http/db.ts";
import { randomToken, sha256Hex } from "../security/crypto.ts";
import { parseRange } from "../admin/villas-routes.ts";

/**
 * iCAL DIŞA AKTARMA — villanın doluluğunu Airbnb/Booking gibi kanallara verir.
 *
 * - Bağlantı villa başına tek gizli token'dır; arama SHA-256 hash'iyle yapılır. Admin tekrar kopyalayabilsin
 *   diye token ayrıca uygulama anahtarıyla şifreli saklanır. Yenilenince eski bağlantı hemen geçersiz olur.
 * - İçerik: rezervasyon (bekleyen + onaylı) ve elle kapatılan dönemler. Harici (iCal'dan gelen) bloklar
 *   VERİLMEZ: Airbnb'den gelen tarih Airbnb'ye geri gitmesin (yankı). Ayrıca her olayda X-VILLA-SOURCE
 *   işareti var; kendi ayrıştırıcımız bu işaretli olayları içe almaz.
 * - Kişisel veri yok: başlık yalnız "Dolu" (misafir adı, telefon, not, tutar verilmez).
 * - Bitmiş dönemler verilmez (çıkışı bugünden önce); ileriye en çok 2 yıl.
 */
export const EXPORT_PATH = "/public/v1/ical";
const HORIZON_DAYS = 730;

export function exportPath(token: string) {
  return `${EXPORT_PATH}/${token}.ics`;
}

export function exportLink(services: Pick<AdminServices, "integrations">, token: string) {
  const origin = services.integrations.publicApiOrigin;
  const path = exportPath(token);
  return { url: origin ? `${origin}${path}` : null, path };
}

/** Villanın mevcut bağlantısı (yoksa null). */
export async function readExport(
  services: Pick<AdminServices, "db" | "cipher" | "integrations">,
  villaId: string,
) {
  const [row] = await services.db
    .select()
    .from(villaIcalExports)
    .where(eq(villaIcalExports.villaId, villaId));
  if (!row) return null;
  const token = services.cipher.decrypt(row.tokenEncrypted).toString("utf8");
  return { ...exportLink(services, token), createdAt: row.createdAt.toISOString() };
}

/** Yeni bağlantı üretir; varsa eskisinin yerine geçer (eski bağlantı artık çalışmaz). */
export async function rotateExport(
  tx: Database | Tx,
  services: Pick<AdminServices, "cipher">,
  input: { villaId: string; actorId: string | null; now: Date },
) {
  const token = randomToken();
  const values = {
    tokenHash: sha256Hex(token),
    tokenEncrypted: services.cipher.encrypt(Buffer.from(token, "utf8")),
    createdByUserId: input.actorId,
    createdAt: input.now,
  };
  await tx
    .insert(villaIcalExports)
    .values({ villaId: input.villaId, ...values })
    .onConflictDoUpdate({ target: villaIcalExports.villaId, set: values });
  return token;
}

/** Token → villa kimliği. Biçim hatalı ya da bilinmeyen token null (ayrıntı verilmez). */
export async function resolveExportToken(db: Database, token: string): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [row] = await db
    .select({ villaId: villaIcalExports.villaId })
    .from(villaIcalExports)
    .where(eq(villaIcalExports.tokenHash, sha256Hex(token)));
  return row?.villaId ?? null;
}

const ymd = (d: CalendarDate) => d.replaceAll("-", "");
const stamp = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");

/** Doluluk takvimi (RFC 5545). Satır sonları CRLF; tüm satırlar 75 oktetin altında kalır. */
export async function buildExportCalendar(
  db: Database,
  input: { villaId: string; today: CalendarDate; now: Date; host: string },
): Promise<string> {
  const end = addDays(input.today, HORIZON_DAYS);
  const rows = await db
    .select({ id: villaBlocks.id, period: villaBlocks.period, updatedAt: villaBlocks.updatedAt })
    .from(villaBlocks)
    .where(
      and(
        eq(villaBlocks.villaId, input.villaId),
        inArray(villaBlocks.kind, ["reservation", "owner"]),
        sql`${villaBlocks.period} && daterange(${input.today}::date, ${end}::date)`,
      ),
    )
    .orderBy(asc(villaBlocks.period));
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Villa Platform//iCal Export//TR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];
  const dtstamp = stamp(input.now);
  for (const r of rows) {
    const { start, end: checkOut } = parseRange(r.period);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${r.id}@${input.host}`,
      `DTSTAMP:${dtstamp}`,
      `LAST-MODIFIED:${stamp(r.updatedAt)}`,
      `DTSTART;VALUE=DATE:${ymd(start)}`,
      `DTEND;VALUE=DATE:${ymd(checkOut)}`,
      "SUMMARY:Dolu",
      "TRANSP:OPAQUE",
      "X-VILLA-SOURCE:1",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}
