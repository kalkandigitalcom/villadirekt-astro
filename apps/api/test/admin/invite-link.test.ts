import { mailOutbox } from "@villa/db/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  bootstrapSuperAdmin,
  Client,
  createTestEnv,
  ensureSession,
  hasInfra,
  inviteUser,
  PASSWORD,
  type LoggedIn,
  type TestEnv,
} from "./harness.ts";

interface Invite {
  link: string;
  expiresAt: string;
  emailed: boolean;
}
const tokenOf = (i: Invite) => i.link.split("#")[1]!;

describe.skipIf(!hasInfra)("davet bağlantısı", () => {
  let env: TestEnv;
  let root: LoggedIn;
  let admin: LoggedIn;
  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
    admin = await inviteUser(env, root.client, "admin@example.com", ["admin"]);
  });
  afterAll(() => env?.close());
  beforeEach(async () => {
    setMailer("memory");
    for (const u of [root, admin]) await ensureSession(env, u);
  });
  const setMailer = (name: string) =>
    Object.defineProperty(env.mailer, "name", { value: name, configurable: true });
  const mails = (to: string) =>
    env.database.db.select().from(mailOutbox).where(eq(mailOutbox.toEmail, to));
  const create = async (by: LoggedIn, email: string, roles: string[]) => {
    const res = await by.client.post("/users", {
      email,
      fullName: "Yeni Kişi",
      roleIds: roles.map((r) => env.roleIds[r]),
    });
    expect(res.status).toBe(201);
    return (await res.json()) as { id: string; invite: Invite };
  };
  const accept = async (i: Invite) =>
    (
      await new Client(env).post("/auth/invite/accept", {
        token: tokenOf(i),
        newPassword: PASSWORD,
      })
    ).status;

  it("mail açıkken aynı bağlantı hem döner hem e-postayla gider; bir kez kullanılır", async () => {
    const u = await create(root, "a@example.com", ["viewer"]);
    expect(u.invite.emailed).toBe(true);
    const [mail] = await mails("a@example.com");
    expect((mail!.payload as { link: string }).link).toBe(u.invite.link);
    expect(await accept(u.invite)).toBe(204);
    expect(await accept(u.invite)).toBe(400);
    expect((await root.client.post(`/users/${u.id}/invite`)).status).toBe(409);
  });

  it("mail kapalıyken kuyruğa yazılmaz, eski bekleyen davet silinir, yeni bağlantı eskisini geçersiz kılar", async () => {
    const u = await create(root, "b@example.com", ["viewer"]);
    expect(await mails("b@example.com")).toHaveLength(1);
    setMailer("paused");
    const res = await root.client.post(`/users/${u.id}/invite`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const next = (await res.json()) as Invite;
    expect(next.emailed).toBe(false);
    expect(await mails("b@example.com")).toHaveLength(0);
    expect(await accept(u.invite)).toBe(400);
    expect(await accept(next)).toBe(204);
  });

  it("kimse kendisinden yetkili hesabın bağlantısını alamaz", async () => {
    const u = await create(root, "c@example.com", ["super_admin"]);
    expect((await admin.client.post(`/users/${u.id}/invite`)).status).toBe(403);
    expect(await accept(u.invite)).toBe(204);
  });

  it("davetten sonra verilen üst yetki, daveti yapanın bağlantısıyla ele geçirilemez", async () => {
    const u = await create(admin, "d@example.com", ["viewer"]);
    await root.client.put(`/users/${u.id}/roles`, { roleIds: [env.roleIds["super_admin"]] });
    expect(await accept(u.invite)).toBe(400);
    const fresh = (await (await root.client.post(`/users/${u.id}/invite`)).json()) as Invite;
    expect(await accept(fresh)).toBe(204);
  });

  it("pasife alınan veya silinen yöneticinin gönderdiği davet geçersiz olur", async () => {
    const other = await inviteUser(env, root.client, "admin2@example.com", ["admin"]);
    const first = await create(other, "e@example.com", ["viewer"]);
    expect((await root.client.post(`/users/${other.userId}/deactivate`)).status).toBe(200);
    expect(await accept(first.invite)).toBe(400);

    const third = await inviteUser(env, root.client, "admin3@example.com", ["admin"]);
    const second = await create(third, "f@example.com", []);
    expect((await root.client.delete(`/users/${third.userId}`)).status).toBe(204);
    expect(await accept(second.invite)).toBe(400);
  });
});
