import { externalCalendarEvents, externalCalendarSources } from "@villa/db/schema";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createVilla, expectStatus, json } from "./fixtures.ts";
import {
  bootstrapSuperAdmin,
  createTestEnv,
  ensureSession,
  hasInfra,
  inviteUser,
  type LoggedIn,
  type TestEnv,
} from "./harness.ts";

interface EventRow {
  id: string;
  villaTitle: string;
  sourceName: string;
  checkIn: string;
  isActive: boolean;
  manuallyDeactivated: boolean;
}
interface EventList {
  items: EventRow[];
  total: number;
  counts: { active: number; inactive: number; manual: number };
}

/** Tüm villaların iCal kaynakları ve kayıtları (kanallardan gelen dolu tarihler). */
describe.skipIf(!hasInfra)("iCal kayıtları listesi", () => {
  let env: TestEnv;
  let root: LoggedIn;
  let viewer: LoggedIn;
  let a = "";
  let b = "";
  let srcA = "";

  const day = (offset: number) => {
    const d = new Date(env.clock.ms + offset * 86_400_000);
    return d.toISOString().slice(0, 10);
  };

  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
    viewer = await inviteUser(env, root.client, "viewer-ical@example.com", ["viewer"]);
    a = (await createVilla(root, "Villa Alfa")).id;
    b = (await createVilla(root, "Villa Beta")).id;
    const [sa, sb] = await env.database.db
      .insert(externalCalendarSources)
      .values([
        {
          villaId: a,
          name: "Airbnb",
          kind: "ical",
          icalUrl: "https://airbnb.example/a.ics",
          lastEventCount: 3,
        },
        {
          villaId: b,
          name: "Booking",
          kind: "ical",
          icalUrl: "https://booking.example/b.ics",
          lastError: "http_404",
        },
      ])
      .returning();
    srcA = sa!.id;
    const ev = (
      sourceId: string,
      villaId: string,
      uid: string,
      from: number,
      to: number,
      isActive = true,
    ) => ({
      sourceId,
      villaId,
      externalUid: uid,
      period: `[${day(from)},${day(to)})`,
      isActive,
      summary: `Rezervasyon ${uid}`,
    });
    await env.database.db
      .insert(externalCalendarEvents)
      .values([
        ev(sa!.id, a, "a1", 10, 14),
        ev(sa!.id, a, "a2", 30, 33),
        ev(sa!.id, a, "a-old", -20, -15),
        ev(sb!.id, b, "b1", 5, 8),
        ev(sb!.id, b, "b-gone", 40, 42, false),
      ]);
  });
  afterAll(() => env?.close());
  beforeEach(async () => {
    for (const u of [root, viewer]) await ensureSession(env, u);
  });

  const list = async (q = "") =>
    json<EventList>(await expectStatus(await root.client.get(`/calendar/events${q}`), 200));

  it("kaynaklar: tüm villalar, yaklaşan aktif kayıt sayısı ve hata kodu", async () => {
    const res = await json<{
      items: {
        name: string;
        villaTitle: string;
        upcomingCount: number;
        lastError: string | null;
      }[];
    }>(await expectStatus(await viewer.client.get("/calendar/sources"), 200));
    expect(res.items.map((s) => [s.villaTitle, s.name, s.upcomingCount, s.lastError])).toEqual([
      ["Villa Alfa", "Airbnb", 2, null],
      ["Villa Beta", "Booking", 1, "http_404"],
    ]);
  });

  it("kayıtlar: yaklaşan aktifler tarih sırasıyla; geçmiş ayrı; kanalda olmayan ve elle kapatılan ayrı sayılır", async () => {
    let r = await list();
    expect(r.items.map((e) => `${e.villaTitle}/${e.sourceName}`)).toEqual([
      "Villa Beta/Booking",
      "Villa Alfa/Airbnb",
      "Villa Alfa/Airbnb",
    ]);
    expect(r.counts).toEqual({ active: 3, inactive: 1, manual: 0 });
    expect((await list("?when=past")).items).toHaveLength(1);
    expect((await list("?status=inactive")).items.map((e) => e.isActive)).toEqual([false]);
    expect((await list(`?villaId=${b}&status=all`)).total).toBe(2);
    expect((await list(`?sourceId=${srcA}&when=all`)).total).toBe(3);

    // Elle kapatma: aktiflerden düşer, "elle kapatılan"a geçer; yeniden açılınca geri döner.
    const first = r.items[1]!;
    await expectStatus(await root.client.post(`/calendar/events/${first.id}/deactivate`), 200);
    r = await list();
    expect(r.counts).toEqual({ active: 2, inactive: 1, manual: 1 });
    expect((await list("?status=manual")).items.map((e) => e.id)).toEqual([first.id]);
    expect((await viewer.client.post(`/calendar/events/${first.id}/activate`)).status).toBe(403);
    await expectStatus(await root.client.post(`/calendar/events/${first.id}/activate`), 200);
    expect((await list()).counts.active).toBe(3);
    expect((await root.client.get("/calendar/events?status=bozuk")).status).toBe(400);
  });
});
