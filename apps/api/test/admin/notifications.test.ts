import {
  contactMessages,
  externalCalendarSources,
  offerRequests,
  villaReviews,
  villas,
} from "@villa/db/schema";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { expectStatus, json } from "./fixtures.ts";
import {
  bootstrapSuperAdmin,
  createTestEnv,
  ensureSession,
  hasInfra,
  type LoggedIn,
  type TestEnv,
} from "./harness.ts";

interface Body {
  asOf: string;
  unseen: number;
  counts: Record<string, number | null>;
  items: { id: string; kind: string; name: string | null }[];
}

describe.skipIf(!hasInfra)("panel bildirimleri", () => {
  let env: TestEnv;
  let root: LoggedIn;
  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
  });
  afterAll(() => env?.close());
  beforeEach(() => ensureSession(env, root));
  const load = async () =>
    json<Body>(await expectStatus(await root.client.get("/notifications"), 200));

  it("teklif, mesaj, onaysız yorum ve çalışmayan takvim listelenir; görüldü yalnız yeni sayısını sıfırlar", async () => {
    const db = env.database.db;
    const now = env.services.now();
    const ago = (h: number) => new Date(now.getTime() - h * 3_600_000);
    const [v] = await db.insert(villas).values({ maxGuests: 4 }).returning();
    await db
      .insert(offerRequests)
      .values({ fullName: "Max Weber", phone: "+491711234567", createdAt: ago(1) });
    await db.insert(contactMessages).values([
      { fullName: "Ali Can", message: "Merhaba deneme", createdAt: ago(2) },
      { fullName: "Eski", message: "Merhaba deneme", createdAt: ago(24 * 40), isRead: true },
    ]);
    await db.insert(villaReviews).values({
      villaId: v!.id,
      guestName: "Lisa",
      rating: 5,
      comment: "Çok güzeldi, teşekkürler",
      createdAt: ago(3),
    });
    const ical = { villaId: v!.id, isActive: true, lastError: "404" };
    await db.insert(externalCalendarSources).values([
      { ...ical, name: "Airbnb", icalUrl: "https://a.example/1.ics", lastSuccessAt: ago(10) },
      { ...ical, name: "Booking", icalUrl: "https://a.example/2.ics", lastSuccessAt: ago(1) },
    ]);
    const first = await load();
    expect(first.items.map((x) => x.kind)).toEqual(["offer", "message", "review", "ical"]);
    expect(first.items[0]?.name).toBe("Max Weber");
    expect(first.unseen).toBe(4);
    expect(first.counts).toEqual({
      reservations: 0,
      offers: 1,
      messages: 1,
      reviews: 1,
      ical: 1,
      whatsapp: 0,
    });
    await expectStatus(await root.client.post("/notifications/seen", { until: first.asOf }), 204);
    // Geri tarih yazılamaz
    await expectStatus(
      await root.client.post("/notifications/seen", { until: "2020-01-01T00:00:00.000Z" }),
      204,
    );
    const second = await load();
    expect(second.unseen).toBe(0);
    expect(second.items).toHaveLength(4);
    expect(second.counts["offers"]).toBe(1);
  });
});
