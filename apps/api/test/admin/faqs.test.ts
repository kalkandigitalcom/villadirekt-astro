import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { expectStatus, json } from "./fixtures.ts";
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

interface Row {
  id: string;
  isActive: boolean;
  question: string | null;
  locales: string[];
  updatedAt: string;
}

/** SSS yönetimi ve ana sayfadaki SSS bölümü. */
describe.skipIf(!hasInfra)("SSS — yönetim ve site", () => {
  let env: TestEnv;
  let root: LoggedIn;
  let editor: LoggedIn;
  let viewer: LoggedIn;

  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
    editor = await inviteUser(env, root.client, "editor-sss@example.com", ["editor"]);
    viewer = await inviteUser(env, root.client, "viewer-sss@example.com", ["viewer"]);
  });
  afterAll(() => env?.close());
  beforeEach(async () => {
    for (const u of [root, editor, viewer]) await ensureSession(env, u);
  });

  const pubHome = async () =>
    json<{ faqs: { question: string; answer: string }[] }>(
      await expectStatus(
        await env.app.request("/public/v1/home/tr", { headers: { "x-real-ip": "198.51.100.9" } }),
        200,
      ),
    );
  const body = (question: string, isActive = true) => ({
    isActive,
    translations: [{ locale: "tr", question, answer: `${question} — cevap.\nİkinci satır.` }],
  });
  const list = async () => (await json<{ items: Row[] }>(await root.client.get("/faqs"))).items;

  it("ekleme sona gelir; sıralama ana sayfaya yansır; pasif soru sitede görünmez", async () => {
    expect((await viewer.client.post("/faqs", body("Görüntüleyici"))).status).toBe(403);
    expect((await root.client.post("/faqs", { isActive: true, translations: [] })).status).toBe(
      400,
    );
    expect(
      (
        await root.client.post("/faqs", {
          translations: [{ locale: "en", question: "Only en", answer: "x" }],
        })
      ).status,
    ).toBe(400); // varsayılan dil (tr) zorunlu
    const a = await json<{ id: string }>(
      await expectStatus(await root.client.post("/faqs", body("Giriş saati kaçta?")), 201),
    );
    const b = await json<{ id: string }>(
      await expectStatus(await root.client.post("/faqs", body("Depozito var mı?")), 201),
    );
    await expectStatus(await root.client.post("/faqs", body("Taslak soru", false)), 201);
    expect((await list()).map((r) => r.question)).toEqual([
      "Giriş saati kaçta?",
      "Depozito var mı?",
      "Taslak soru",
    ]);
    expect((await pubHome()).faqs.map((f) => f.question)).toEqual([
      "Giriş saati kaçta?",
      "Depozito var mı?",
    ]);
    expect((await pubHome()).faqs[0]!.answer).toBe("Giriş saati kaçta? — cevap.\nİkinci satır.");

    const ids = (await list()).map((r) => r.id);
    await expectStatus(await editor.client.put("/faqs/order", { ids: [ids[2], b.id, a.id] }), 200);
    expect((await pubHome()).faqs.map((f) => f.question)).toEqual([
      "Depozito var mı?",
      "Giriş saati kaçta?",
    ]);
    // Eksik/fazla kimlikle sıralama reddedilir (liste başka biri tarafından değiştirilmiş olabilir).
    expect((await root.client.put("/faqs/order", { ids: [a.id, b.id] })).status).toBe(409);
    expect((await auditActions(env, "faq.")).map((r) => r.action)).toEqual(
      expect.arrayContaining(["faq.create", "faq.reorder"]),
    );
  });

  it("Editör düzenler ama yayına alamaz/kaldıramaz ve yayındakini silemez; eski sürümle kayıt 409", async () => {
    const created = await json<{ id: string; updatedAt: string }>(
      await expectStatus(
        await root.client.post("/faqs", body("Evcil hayvan kabul ediliyor mu?")),
        201,
      ),
    );
    expect((await editor.client.post("/faqs", body("Editör yayında"))).status).toBe(403);
    await expectStatus(await editor.client.post("/faqs", body("Editör taslağı", false)), 201);
    const updated = await json<{ updatedAt: string; translations: { question: string }[] }>(
      await expectStatus(
        await editor.client.put(`/faqs/${created.id}`, {
          ...body("Evcil hayvan kabul ediliyor mu? (güncel)"),
          expectedUpdatedAt: created.updatedAt,
        }),
        200,
      ),
    );
    expect(updated.translations[0]!.question).toBe("Evcil hayvan kabul ediliyor mu? (güncel)");
    expect(
      (
        await editor.client.put(`/faqs/${created.id}`, {
          ...body("Eski sürüm"),
          expectedUpdatedAt: created.updatedAt,
        })
      ).status,
    ).toBe(409);
    expect((await editor.client.put(`/faqs/${created.id}`, body("Kapat", false))).status).toBe(403);
    expect((await editor.client.delete(`/faqs/${created.id}`)).status).toBe(403);
    // Listeden yayın anahtarı: aynı yetki ister, siteye hemen yansır.
    const toggle = (who: typeof root, isActive: boolean) =>
      who.client.post(`/faqs/${created.id}/publish`, { isActive });
    const onSite = async () => (await pubHome()).faqs.some((f) => f.question.includes("(güncel)"));
    expect((await toggle(editor, false)).status).toBe(403);
    expect(await onSite()).toBe(true);
    await expectStatus(await toggle(root, false), 200);
    expect(await onSite()).toBe(false);
    await expectStatus(await toggle(root, true), 200);
    expect(await onSite()).toBe(true);
    await expectStatus(await root.client.put(`/faqs/${created.id}`, body("Kapat", false)), 200);
    expect((await pubHome()).faqs.map((f) => f.question)).not.toContain("Kapat");
    await expectStatus(await root.client.delete(`/faqs/${created.id}`), 204);
    expect((await root.client.get(`/faqs/${created.id}`)).status).toBe(404);
  });
});
