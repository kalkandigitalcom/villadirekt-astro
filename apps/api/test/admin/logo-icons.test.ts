import { mediaAssets } from "@villa/db/schema";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanup } from "../../src/jobs/maintenance.ts";
import { expectStatus, json } from "./fixtures.ts";
import {
  bootstrapSuperAdmin,
  createTestEnv,
  ensureSession,
  hasInfra,
  inviteUser,
  type LoggedIn,
  type TestEnv,
} from "./harness.ts";

/** Logo ve simgeler: site favicon'u, panel logosu ve panel simgesi. */
describe.skipIf(!hasInfra)("Logo ve simgeler", () => {
  let env: TestEnv;
  let root: LoggedIn;
  let editor: LoggedIn;
  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
    editor = await inviteUser(env, root.client, "editor-logo@example.com", ["editor"]);
  });
  afterAll(() => env?.close());
  beforeEach(async () => {
    for (const u of [root, editor]) await ensureSession(env, u);
  });

  const png = (w: number, h: number) =>
    sharp({
      create: { width: w, height: h, channels: 4, background: { r: 200, g: 60, b: 30, alpha: 1 } },
    })
      .png()
      .toBuffer();
  async function upload(user: LoggedIn, purpose: string, file: Buffer) {
    const res = await user.client.post("/assets/uploads", {
      purpose,
      contentType: "image/png",
      byteSize: file.length,
      name: "Simge",
    });
    if (res.status !== 201) return { status: res.status, id: "" };
    const { assetId, upload: up } = await json<{ assetId: string; upload: { url: string } }>(res);
    env.storage.simulateUpload(up.url, file, "image/png");
    const done = await user.client.post(`/assets/${assetId}/complete`);
    return { status: done.status, id: assetId };
  }
  const variantSizes = async (id: string) => {
    const [row] = await env.database.db.select().from(mediaAssets).where(eq(mediaAssets.id, id));
    return (row!.variants as { width: number; height: number }[]).map(
      (v) => `${v.width}x${v.height}`,
    );
  };

  it("favicon kare üretilir (geniş görsel ortalanır), sitede boyutlarıyla yayınlanır; Editör yükleyemez; küçük görsel reddedilir", async () => {
    expect((await upload(editor, "favicon", await png(600, 600))).status).toBe(403);
    expect((await upload(root, "favicon", await png(40, 40))).status).toBe(400);
    const fav = await upload(root, "favicon", await png(600, 300));
    expect(fav.status).toBe(200);
    expect(await variantSizes(fav.id)).toEqual(["512x512", "192x192", "180x180", "48x48", "32x32"]);
    await expectStatus(await root.client.put("/settings/images", { faviconAssetId: fav.id }), 200);
    const site = await json<{ favicon: { size: number; url: string }[] | null }>(
      await expectStatus(
        await env.app.request("/public/v1/site/tr", { headers: { "x-real-ip": "203.0.113.9" } }),
        200,
      ),
    );
    expect(site.favicon?.map((f) => f.size)).toEqual([32, 48, 180, 192, 512]);
    // Bağlı simge temizlik işinde silinmez.
    env.clock.advance(3 * 86_400_000);
    await ensureSession(env, root);
    await cleanup(env.services);
    expect(
      await env.database.db.select().from(mediaAssets).where(eq(mediaAssets.id, fav.id)),
    ).toHaveLength(1);
  });

  it("panel markası: oturumsuz okunur; logo ve simge değişince eskisi silinir; yanlış amaçla bağlanamaz", async () => {
    const anon = () => env.app.request("/admin/v1/auth/branding");
    expect(await json(await expectStatus(await anon(), 200))).toEqual({
      logo: null,
      logoLight: null,
      icons: [],
    });
    const logo = await upload(root, "admin_logo", await png(800, 200));
    const black = await upload(root, "admin_logo", await png(600, 150));
    const icon = await upload(root, "admin_icon", await png(256, 256));
    expect((await root.client.put("/settings/images", { adminLogoAssetId: icon.id })).status).toBe(
      400,
    );
    await expectStatus(
      await root.client.put("/settings/images", {
        adminLogoAssetId: logo.id,
        adminLogoLightAssetId: black.id,
        adminIconAssetId: icon.id,
      }),
      200,
    );
    const b = await json<{
      logo: { url: string; width: number } | null;
      logoLight: { url: string; width: number } | null;
      icons: { size: number }[];
    }>(await expectStatus(await anon(), 200));
    expect(b.logo?.width).toBe(800);
    // Beyaz logo sitenin alt bilgisinde "Web geliştirici" imzası olarak da yayınlanır.
    const site = await json<{ developerLogo: { width: number } | null }>(
      await env.app.request("/public/v1/site/tr", { headers: { "x-real-ip": "203.0.113.9" } }),
    );
    expect(site.developerLogo).not.toBeNull();
    expect(b.logoLight?.width).toBe(600);
    expect(b.icons.map((i) => i.size)).toEqual([256, 192, 64, 32]);
    // Bağlı siyah logo temizlik işinde silinmez.
    env.clock.advance(3 * 86_400_000);
    await ensureSession(env, root);
    await cleanup(env.services);
    expect(
      await env.database.db.select().from(mediaAssets).where(eq(mediaAssets.id, black.id)),
    ).toHaveLength(1);
    const logo2 = await upload(root, "admin_logo", await png(400, 100));
    await expectStatus(
      await root.client.put("/settings/images", { adminLogoAssetId: logo2.id }),
      200,
    );
    expect(
      await env.database.db.select().from(mediaAssets).where(eq(mediaAssets.id, logo.id)),
    ).toHaveLength(0);
    await expectStatus(
      await root.client.put("/settings/images", {
        adminLogoAssetId: null,
        adminLogoLightAssetId: null,
        adminIconAssetId: null,
      }),
      200,
    );
    expect(await json(await anon())).toEqual({ logo: null, logoLight: null, icons: [] });
  });
});
