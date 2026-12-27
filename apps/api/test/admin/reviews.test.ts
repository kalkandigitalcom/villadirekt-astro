import { mailOutbox, villas, villaReviews } from "@villa/db/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { processOutbox } from "../../src/mail/outbox.ts";
import { createVilla, expectStatus, json } from "./fixtures.ts";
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

interface Detail {
  slug: string;
  reviews: {
    count: number;
    average: number | null;
    items: { guestName: string; rating: number; featured: boolean; comment: string }[];
  };
}

/** Misafir yorumları: sitedeki form, moderasyon, villa sayfası ve kartlar. */
describe.skipIf(!hasInfra)("Misafir yorumları", () => {
  let env: TestEnv;
  let root: LoggedIn;
  let editor: LoggedIn;
  let villaId: string;
  let slug: string;

  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
    editor = await inviteUser(env, root.client, "editor-yorum@example.com", ["editor"]);
    const v = await createVilla(root, "Yorum Villası");
    await env.database.db.update(villas).set({ isActive: true }).where(eq(villas.id, v.id));
    villaId = v.id;
    const d = await json<{ translations: { locale: string; slug: string }[] }>(
      await root.client.get(`/villas/${v.id}`),
    );
    slug = d.translations.find((t) => t.locale === "tr")!.slug;
  });
  afterAll(() => env?.close());
  beforeEach(async () => {
    for (const u of [root, editor]) await ensureSession(env, u);
  });

  let ipN = 1;
  const send = (body: Record<string, unknown>, id = villaId, ip = `198.51.100.${ipN++}`) =>
    env.app.request(`/public/v1/villas/${id}/reviews`, {
      method: "POST",
      headers: { "x-real-ip": ip, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const detail = async () =>
    json<Detail>(
      await expectStatus(
        await env.app.request(`/public/v1/villas/tr/${slug}`, {
          headers: { "x-real-ip": "203.0.113.5" },
        }),
        200,
      ),
    );
  const ok = { guestName: "Ayşe K.", rating: 5, comment: "Harika bir tatildi, her şey temizdi." };

  it("form: doğrulama, bot tuzağı, onay bekler, yöneticiye bildirim; IP başına saatte 3", async () => {
    expect((await send({ ...ok, comment: "kısa" })).status).toBe(400);
    expect((await send({ ...ok, rating: 6 })).status).toBe(400);
    expect((await send({ ...ok, guestName: "A" })).status).toBe(400);
    const draft = await createVilla(root, "Taslak Villa");
    expect((await send(ok, draft.id)).status).toBe(404);

    expect((await send({ ...ok, website: "http://spam.example" })).status).toBe(202);
    expect(await env.database.db.select().from(villaReviews)).toHaveLength(0);

    expect(
      (await send({ ...ok, comment: "Güzel\r\n\r\n\r\n\r\nbir   yer, tekrar geleceğiz." })).status,
    ).toBe(202);
    const [row] = await env.database.db.select().from(villaReviews);
    expect(row).toMatchObject({
      isApproved: false,
      comment: "Güzel\n\nbir   yer, tekrar geleceğiz.",
    });
    const mails = await env.database.db
      .select({ template: mailOutbox.template })
      .from(mailOutbox)
      .where(eq(mailOutbox.entityId, row!.id));
    expect(mails.map((m) => m.template)).toEqual(["admin.review_pending"]);
    env.mailer.sent.length = 0;
    await processOutbox(env.services, { batch: 50 });
    const sent = env.mailer.sent.find((m) => m.to === "ops@example.com");
    expect(sent?.subject).toBe("Onay bekleyen misafir yorumu: Yorum Villası");
    expect(sent?.html).toContain("★★★★★");
    expect((await detail()).reviews).toEqual({ count: 0, average: null, items: [] });

    const ip = "192.0.2.77";
    for (let i = 0; i < 3; i++) expect((await send(ok, villaId, ip)).status).toBe(202);
    expect((await send(ok, villaId, ip)).status).toBe(429);
    await env.database.db.delete(villaReviews);
  });

  it("moderasyon: onaylanınca sitede; ortalama yalnız onaylılardan; öne çıkan villa başına bir ve başta", async () => {
    for (const [name, rating] of [
      ["Mehmet", 4],
      ["Zeynep", 5],
      ["Can", 2],
    ] as const)
      await send({ ...ok, guestName: name, rating });
    const list = async (status = "pending") =>
      json<{
        items: { id: string; guestName: string; villaTitle: string }[];
        counts: { pending: number };
      }>(await expectStatus(await root.client.get(`/reviews?status=${status}`), 200));
    const pending = await list();
    expect(pending.counts.pending).toBe(3);
    expect(pending.items[0]!.villaTitle).toBe("Yorum Villası");
    const id = (n: string) => pending.items.find((i) => i.guestName === n)!.id;

    expect((await editor.client.post(`/reviews/${id("Mehmet")}/approve`)).status).toBe(403);
    await expectStatus(await root.client.post(`/reviews/${id("Mehmet")}/approve`), 200);
    await expectStatus(await root.client.post(`/reviews/${id("Zeynep")}/approve`), 200);
    let d = await detail();
    expect(d.reviews.count).toBe(2);
    expect(d.reviews.average).toBe(4.5);

    // Onaysız yorum öne çıkamaz; öne çıkan başa gelir, ikincisi öncekini geri alır.
    expect(
      (await root.client.post(`/reviews/${id("Can")}/feature`, { featured: true })).status,
    ).toBe(400);
    await expectStatus(
      await root.client.post(`/reviews/${id("Mehmet")}/feature`, { featured: true }),
      200,
    );
    d = await detail();
    expect(d.reviews.items[0]).toMatchObject({ guestName: "Mehmet", featured: true });
    await expectStatus(
      await root.client.post(`/reviews/${id("Zeynep")}/feature`, { featured: true }),
      200,
    );
    d = await detail();
    expect(d.reviews.items.filter((i) => i.featured).map((i) => i.guestName)).toEqual(["Zeynep"]);

    // Yayından kaldırılan öne çıkmaz ve listeden düşer.
    await expectStatus(await root.client.post(`/reviews/${id("Zeynep")}/unapprove`), 200);
    d = await detail();
    expect(d.reviews.items.map((i) => i.guestName)).toEqual(["Mehmet"]);
    expect(d.reviews.average).toBe(4);

    // Kartta puan
    const cards = await json<{ villas: { rating: { average: number; count: number } | null }[] }>(
      await env.app.request(`/public/v1/favorites/tr/villas?ids=${villaId}`, {
        headers: { "x-real-ip": "203.0.113.6" },
      }),
    );
    expect(cards.villas[0]!.rating).toEqual({ average: 4, count: 1 });

    // Anasayfa: yalnız onaylılar, öne çıkan önce; puana göre elenmez, uzun yorum kısalır.
    interface HomeReviews {
      count: number;
      average: number;
      items: {
        guestName: string;
        comment: string;
        villa: { title: string; path: string | null };
      }[];
    }
    const home = async (locale = "tr") =>
      (
        await json<{ reviews: HomeReviews }>(
          await expectStatus(
            await env.app.request(`/public/v1/home/${locale}`, {
              headers: { "x-real-ip": "203.0.113.7" },
            }),
            200,
          ),
        )
      ).reviews;
    expect((await home()).items.map((i) => i.guestName)).toEqual(["Mehmet"]);
    await root.client.post("/reviews", {
      ...ok,
      villaId,
      guestName: "Uzun",
      rating: 1,
      comment: "çok uzun yorum ".repeat(60),
    });
    await expectStatus(
      await root.client.post(`/reviews/${id("Mehmet")}/feature`, { featured: true }),
      200,
    );
    const h = await home();
    expect(h).toMatchObject({ count: 2, average: 2.5 });
    expect(h.items.map((i) => i.guestName)).toEqual(["Mehmet", "Uzun"]);
    expect(h.items[0]!.villa).toMatchObject({ title: "Yorum Villası", path: `/tr/villa/${slug}` });
    expect(h.items[1]!.comment.length).toBeLessThanOrEqual(321);
    expect(h.items[1]!.comment.endsWith("…")).toBe(true);

    expect((await editor.client.delete(`/reviews/${id("Can")}`)).status).toBe(403);
    await expectStatus(await root.client.delete(`/reviews/${id("Can")}`), 204);
    expect((await auditActions(env, "review.")).map((a) => a.action)).toEqual(
      expect.arrayContaining([
        "review.approve",
        "review.feature",
        "review.unapprove",
        "review.delete",
      ]),
    );
  });

  it("yönetici elle ekler ve düzenler (geçmiş misafir); bilinmeyen villa reddedilir", async () => {
    expect(
      (
        await root.client.post("/reviews", {
          ...ok,
          villaId: "00000000-0000-4000-8000-000000000000",
        })
      ).status,
    ).toBe(400);
    const created = await json<{ id: string; isApproved: boolean; approvedAt: string | null }>(
      await expectStatus(
        await root.client.post("/reviews", {
          ...ok,
          villaId,
          guestName: "Eski Misafir",
          stayDate: "2025-08-01",
          isFeatured: true,
        }),
        201,
      ),
    );
    expect(created.isApproved).toBe(true);
    expect(created.approvedAt).not.toBeNull();
    let d = await detail();
    expect(d.reviews.items[0]).toMatchObject({ guestName: "Eski Misafir", featured: true });
    const updated = await json<{ rating: number; isFeatured: boolean }>(
      await expectStatus(
        await root.client.put(`/reviews/${created.id}`, {
          ...ok,
          villaId,
          guestName: "Eski Misafir",
          rating: 3,
          isApproved: false,
          isFeatured: true,
        }),
        200,
      ),
    );
    expect(updated).toMatchObject({ rating: 3, isFeatured: false });
    d = await detail();
    expect(d.reviews.items.map((i) => i.guestName)).not.toContain("Eski Misafir");
  });
});
