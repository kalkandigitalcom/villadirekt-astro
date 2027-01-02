import { externalCalendarEvents, villaIcalExports, villas } from "@villa/db/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ENCRYPTED_COLUMNS } from "../../src/cli.ts";
import { parseIcal } from "../../src/integrations/ical.ts";
import {
  confirmInDb,
  createRegion,
  createVilla,
  enableLegalPages,
  expectStatus,
  json,
} from "./fixtures.ts";
import {
  auditActions,
  bootstrapSuperAdmin,
  createTestEnv,
  ensureSession,
  hasInfra,
  inviteUser,
  type LoggedIn,
  type TestEnv,
} from "./harness.ts";

/* iCal dışa aktarma: gizli bağlantı (oluştur/yenile/kapat), .ics içeriği, kişisel veri yok, harici blok yok. */

const Y = 2027;
const d = (m: number, day: number) =>
  `${Y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

interface Link {
  link: { url: string | null; path: string; createdAt: string } | null;
}

describe.skipIf(!hasInfra)("iCal dışa aktarma", () => {
  let env: TestEnv;
  let root: LoggedIn;
  let rm: LoggedIn;
  let viewer: LoggedIn;
  let region: string;

  beforeAll(async () => {
    env = await createTestEnv();
    await enableLegalPages(env);
    root = await bootstrapSuperAdmin(env);
    rm = await inviteUser(env, root.client, "rm-ical@example.com", ["reservation_manager"]);
    viewer = await inviteUser(env, root.client, "viewer-ical@example.com", ["viewer"]);
    region = await createRegion(root, "Kalkan");
  });
  afterAll(() => env?.close());
  beforeEach(async () => {
    for (const u of [root, rm, viewer]) await ensureSession(env, u);
  });

  async function villa(name: string) {
    const v = await createVilla(root, name, region);
    await env.database.db.update(villas).set({ maxGuests: 8 }).where(eq(villas.id, v.id));
    await expectStatus(
      await root.client.post(`/villas/${v.id}/prices`, {
        firstNight: d(1, 1),
        lastNight: d(12, 30),
        nightlyAmount: "1000",
        currency: "TRY",
      }),
      201,
    );
    return v.id;
  }

  const ics = (path: string, ip = "198.51.100.7") =>
    env.app.request(path, { headers: { "x-real-ip": ip } });

  it("bağlantı oluştur → .ics: rezervasyon + elle kapatma; harici ve kişisel veri yok", async () => {
    const villaId = await villa("Export Villa");
    expect(
      (
        await json<Link>(
          await expectStatus(await rm.client.get(`/villas/${villaId}/ical-export`), 200),
        )
      ).link,
    ).toBeNull();
    // Görüntüleme yetkisi bağlantı oluşturamaz.
    await expectStatus(await viewer.client.post(`/villas/${villaId}/ical-export`), 403);

    const { link } = await json<Link>(
      await expectStatus(await rm.client.post(`/villas/${villaId}/ical-export`), 201),
    );
    expect(link?.url).toMatch(
      /^https:\/\/api\.test\.local\/public\/v1\/ical\/[A-Za-z0-9_-]{43}\.ics$/,
    );
    expect(link?.path).toBe(new URL(link!.url!).pathname);
    // Görüntüleyen aynı bağlantıyı okuyabilir (kopyalamak için).
    expect(
      (
        await json<Link>(
          await expectStatus(await viewer.client.get(`/villas/${villaId}/ical-export`), 200),
        )
      ).link?.path,
    ).toBe(link?.path);
    // Token düz metin saklanmaz.
    const [row] = await env.database.db
      .select()
      .from(villaIcalExports)
      .where(eq(villaIcalExports.villaId, villaId));
    const token = link!.path.split("/").pop()!.replace(".ics", "");
    expect(row?.tokenHash).not.toContain(token);
    expect(row?.tokenEncrypted.toString("utf8")).not.toContain(token);

    // Veri: bir rezervasyon, bir elle kapatma, bir harici olay, bir geçmiş kapatma.
    const confirmed = await json<{ id: string }>(
      await expectStatus(
        await rm.client.post("/reservations", {
          villaId,
          checkIn: d(7, 1),
          checkOut: d(7, 5),
          guestName: "Gizli Misafir",
          phone: "+90 532 111 22 33",
          email: "gizli@example.com",
          guests: 2,
        }),
        201,
      ),
    );
    await confirmInDb(env, confirmed.id);
    // Onay bekleyen talep dışarı aktarılmaz (tarih hâlâ açık).
    await expectStatus(
      await rm.client.post("/reservations", {
        villaId,
        checkIn: d(9, 1),
        checkOut: d(9, 4),
        guestName: "Bekleyen Misafir",
        phone: "+90 532 111 22 34",
        guests: 2,
      }),
      201,
    );
    await expectStatus(
      await rm.client.post(`/villas/${villaId}/blocks`, {
        firstNight: d(8, 10),
        lastNight: d(8, 11),
        note: "Sahip kullanımı",
      }),
      201,
    );
    await expectStatus(
      await rm.client.post(`/villas/${villaId}/blocks`, {
        firstNight: "2025-02-01",
        lastNight: "2025-02-02",
      }),
      201,
    );
    const source = await json<{ id: string }>(
      await expectStatus(
        await rm.client.post(`/villas/${villaId}/calendar-sources`, {
          name: "Airbnb",
          icalUrl: "https://example.com/export-test.ics",
        }),
        201,
      ),
    );
    await env.database.db.insert(externalCalendarEvents).values({
      sourceId: source.id,
      villaId,
      externalUid: "airbnb-1",
      period: `[${d(9, 1)},${d(9, 4)})`,
      summary: "Airbnb (Not available)",
    });

    const res = await ics(link!.path);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    const body = await res.text();
    expect(body.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(body.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(body).toContain(`DTSTART;VALUE=DATE:${d(7, 1).replaceAll("-", "")}`);
    expect(body).toContain(`DTEND;VALUE=DATE:${d(7, 5).replaceAll("-", "")}`);
    expect(body).toContain(`DTSTART;VALUE=DATE:${d(8, 10).replaceAll("-", "")}`);
    expect(body).toContain(`DTEND;VALUE=DATE:${d(8, 12).replaceAll("-", "")}`);
    expect(body.match(/BEGIN:VEVENT/g)).toHaveLength(2); // harici ve geçmiş yok
    expect(body).not.toContain("20270901"); // onay bekleyen talep yok
    expect(body).not.toContain(d(9, 1).replaceAll("-", ""));
    expect(body).not.toContain("20250201");
    for (const secret of ["Gizli", "111 22", "1112233", "gizli@", "Sahip", "Airbnb"])
      expect(body).not.toContain(secret);
    expect(body.split("\r\n").every((l) => l.length <= 75)).toBe(true);
    // Yankı koruması: kendi ayrıştırıcımız bu takvimi içe almaz.
    const parsed = parseIcal(body);
    expect(parsed.events).toHaveLength(0);
    expect(parsed.total).toBe(2);

    expect((await auditActions(env, "calendar.export")).map((a) => a.action)).toContain(
      "calendar.export.create",
    );
  });

  it("yenileyince eski bağlantı geçersiz; kapatınca 404; hatalı token 404", async () => {
    const villaId = await villa("Yenile Villa");
    const first = (
      await json<Link>(
        await expectStatus(await rm.client.post(`/villas/${villaId}/ical-export`), 201),
      )
    ).link!;
    expect((await ics(first.path)).status).toBe(200);
    const second = (
      await json<Link>(
        await expectStatus(await rm.client.post(`/villas/${villaId}/ical-export`), 201),
      )
    ).link!;
    expect(second.path).not.toBe(first.path);
    expect((await ics(first.path)).status).toBe(404);
    expect((await ics(second.path)).status).toBe(200);
    expect((await auditActions(env, "calendar.export.rotate")).length).toBeGreaterThan(0);

    await expectStatus(await viewer.client.delete(`/villas/${villaId}/ical-export`), 403);
    await expectStatus(await rm.client.delete(`/villas/${villaId}/ical-export`), 204);
    expect((await ics(second.path)).status).toBe(404);
    await expectStatus(await rm.client.delete(`/villas/${villaId}/ical-export`), 404);

    expect((await ics("/public/v1/ical/kisa.ics")).status).toBe(404);
    expect((await ics(`/public/v1/ical/${"A".repeat(43)}.ics`)).status).toBe(404);
    expect((await ics(`/public/v1/ical/${"A".repeat(43)}`)).status).toBe(404);
  });

  it("şifreli token kolonu anahtar değişimi listesinde", () => {
    expect(ENCRYPTED_COLUMNS.map((c) => `${c.table}.${c.column}`)).toContain(
      "villa_ical_exports.token_encrypted",
    );
  });
});
