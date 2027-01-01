import { PERMISSIONS } from "@villa/domain";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  auditActions,
  bootstrapSuperAdmin,
  Client,
  createTestEnv,
  ensureSession,
  hasInfra,
  inviteUser,
  PASSWORD,
  rolesOf,
  totpFor,
  type LoggedIn,
  type TestEnv,
} from "./harness.ts";

/**
 * YETKİLENDİRME (RBAC) VE KULLANICI YÖNETİMİ — API seviyesinde.
 * Aynı kuralların veritabanı karşılıkları packages/db/test altında ayrıca test edilir.
 */
describe.skipIf(!hasInfra)("yetkilendirme ve kullanıcı yönetimi", () => {
  let env: TestEnv;
  let root: LoggedIn;
  let admin: LoggedIn;
  let editor: LoggedIn;
  let viewer: LoggedIn;

  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
    admin = await inviteUser(env, root.client, "admin@example.com", ["admin"]);
    editor = await inviteUser(env, root.client, "editor@example.com", ["editor"]);
    viewer = await inviteUser(env, root.client, "viewer@example.com", ["viewer"]);
  });
  afterAll(() => env?.close());
  beforeEach(async () => {
    for (const u of [root, admin, editor, viewer]) await ensureSession(env, u);
  });

  const json = async <T>(res: Response) => (await res.json()) as T;

  describe("varsayılan ret", () => {
    it("her /admin/v1 rotası erişim kuralını bildirir (rota tarama)", () => {
      const declared = new Set(env.app.adminRoutes.map((r) => `${r.method} ${r.path}`));
      const actual = env.app.routes
        .filter((r) => r.path.startsWith("/admin/v1/") && r.method !== "ALL")
        .map((r) => `${r.method} ${r.path.replace(/\/$/, "")}`);
      expect(actual.length).toBeGreaterThan(20);
      for (const route of actual) expect(declared, route).toContain(route);
    });

    it("yalnız giriş, 2FA, şifre sıfırlama, davet kabulü ve panel markası anonimdir", () => {
      const anonymous = env.app.adminRoutes
        .filter((r) => r.access.kind === "public")
        .map((r) => r.path);
      expect(anonymous.sort()).toEqual(
        [
          "/admin/v1/auth/branding",
          "/admin/v1/auth/invite/accept",
          "/admin/v1/auth/login",
          "/admin/v1/auth/password-reset/confirm",
          "/admin/v1/auth/password-reset/request",
          "/admin/v1/auth/totp/enable",
          "/admin/v1/auth/totp/setup",
          "/admin/v1/auth/totp/verify",
          // oturum yerine cihazın kendi anahtarı
          "/admin/v1/whatsapp/device/sync",
        ].sort(),
      );
    });

    it("anonim olmayan her rota oturumsuz istekte 401 döner", async () => {
      const anon = new Client(env);
      for (const route of env.app.adminRoutes.filter((r) => r.access.kind !== "public")) {
        const path = route.path
          .replace("/admin/v1", "")
          .replace(":permission", "villas.view")
          .replace(/:[a-zA-Z]+/g, "00000000-0000-4000-8000-000000000000");
        const res = await anon.request(route.method, path, route.method === "GET" ? undefined : {});
        expect(res.status, `${route.method} ${route.path}`).toBe(401);
      }
    });

    it("izni olmayan kullanıcı her izinli rotada 403 alır", async () => {
      const noRole = await inviteUser(env, root.client, "norole@example.com", []);
      for (const route of env.app.adminRoutes.filter(
        (r) => r.access.kind === "permission" || r.access.kind === "anyOf",
      )) {
        const path = route.path
          .replace("/admin/v1", "")
          .replace(":permission", "villas.view")
          .replace(/:[a-zA-Z]+/g, "00000000-0000-4000-8000-000000000000");
        const res = await noRole.client.request(
          route.method,
          path,
          route.method === "GET" ? undefined : {},
        );
        expect(res.status, `${route.method} ${route.path}`).toBe(403);
      }
      expect(
        (await json<{ permissions: string[] }>(await noRole.client.get("/me"))).permissions,
      ).toEqual([]);
    });
  });

  describe("etkin izinler ve anında etki", () => {
    it("/me rolün izinlerini döner; Super Admin tüm izinlere sahip", async () => {
      const me = await json<{ isSuperAdmin: boolean; permissions: string[] }>(
        await root.client.get("/me"),
      );
      expect(me.isSuperAdmin).toBe(true);
      expect(me.permissions).toHaveLength(PERMISSIONS.length);
      const v = await json<{ permissions: string[] }>(await viewer.client.get("/me"));
      expect(v.permissions).toContain("villas.view");
      expect(v.permissions).not.toContain("users.view");
    });

    it("rol atanınca/kaldırılınca yetki aynı oturumda, yeniden giriş olmadan değişir", async () => {
      expect((await viewer.client.get("/users")).status).toBe(403);
      expect(
        (
          await root.client.put(`/users/${viewer.userId}/roles`, {
            roleIds: [env.roleIds["viewer"], env.roleIds["admin"]],
          })
        ).status,
      ).toBe(200);
      expect((await viewer.client.get("/users")).status).toBe(200);
      expect(
        (
          await root.client.put(`/users/${viewer.userId}/roles`, {
            roleIds: [env.roleIds["viewer"]],
          })
        ).status,
      ).toBe(200);
      expect((await viewer.client.get("/users")).status).toBe(403);
    });

    it("rolün izni değişince o role sahip herkes anında etkilenir", async () => {
      const viewerRole = env.roleIds["viewer"]!;
      const role = await json<{ permissions: string[] }>(
        await root.client.get(`/roles/${viewerRole}`),
      );
      expect((await viewer.client.get("/audit-events")).status).toBe(403);
      await root.client.put(`/roles/${viewerRole}/permissions`, {
        permissions: [...role.permissions, "audit.view"],
      });
      expect((await viewer.client.get("/audit-events")).status).toBe(200);
      await root.client.put(`/roles/${viewerRole}/permissions`, { permissions: role.permissions });
      expect((await viewer.client.get("/audit-events")).status).toBe(403);
    });

    it("kişiye özel kısıtlama rolden gelen izni anında kaldırır; ek izin süreli verilebilir", async () => {
      expect((await admin.client.get("/users")).status).toBe(200);
      const deny = await root.client.put(`/users/${admin.userId}/overrides/users.view`, {
        effect: "deny",
        reason: "Denetim süresince",
      });
      expect(deny.status).toBe(200);
      expect((await admin.client.get("/users")).status).toBe(403);
      await root.client.delete(`/users/${admin.userId}/overrides/users.view`);
      expect((await admin.client.get("/users")).status).toBe(200);

      const expiresAt = new Date(env.clock.ms + 3600_000).toISOString();
      const grant = await admin.client.put(`/users/${editor.userId}/overrides/reports.view`, {
        effect: "grant",
        reason: "Sezon raporu",
        expiresAt,
      });
      expect(grant.status).toBe(200);
      const detail = await json<{
        effectivePermissions: string[];
        overrides: { grantedBy: string }[];
      }>(grant);
      expect(detail.effectivePermissions).toContain("reports.view");
      expect(detail.overrides[0]!.grantedBy).toBe(admin.email);
      expect(
        (
          await admin.client.put(`/users/${editor.userId}/overrides/reports.view`, {
            effect: "grant",
            reason: "geçmiş",
            expiresAt: new Date(env.clock.ms - 1000).toISOString(),
          })
        ).status,
      ).toBe(400);
    });
  });

  describe("yetki yükseltme engeli", () => {
    it("kimse kendi rolünü veya kendi iznini değiştiremez", async () => {
      expect(
        (
          await admin.client.put(`/users/${admin.userId}/roles`, {
            roleIds: [env.roleIds["admin"], env.roleIds["finance"]],
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await admin.client.put(`/users/${admin.userId}/overrides/roles.update`, {
            effect: "grant",
            reason: "kendime",
          })
        ).status,
      ).toBe(403);
    });

    it("Admin sahip olmadığı rol yönetimi iznini kimseye veremez, rol oluşturamaz/düzenleyemez", async () => {
      expect(
        (
          await admin.client.put(`/users/${editor.userId}/overrides/roles.update`, {
            effect: "grant",
            reason: "yükseltme",
          })
        ).status,
      ).toBe(403);
      expect(
        (await admin.client.post("/roles", { key: "hacker", name: "Hacker", permissions: [] }))
          .status,
      ).toBe(403);
      expect(
        (
          await admin.client.put(`/roles/${env.roleIds["editor"]}/permissions`, {
            permissions: ["villas.delete"],
          })
        ).status,
      ).toBe(403);
      expect((await admin.client.get("/roles")).status).toBe(200);
    });

    it("Super Admin rolünü yalnız Super Admin atar; Admin atayamaz", async () => {
      expect(
        (
          await admin.client.put(`/users/${editor.userId}/roles`, {
            roleIds: [env.roleIds["editor"], env.roleIds["super_admin"]],
          })
        ).status,
      ).toBe(403);
      expect((await rolesOf(env, editor.userId)).map((r) => r.key)).toEqual(["editor"]);
    });

    it("Super Admin rolü düzenlenemez, silinemez; Super Admin'e kısıtlama konamaz", async () => {
      const sa = env.roleIds["super_admin"]!;
      expect((await root.client.patch(`/roles/${sa}`, { name: "X" })).status).toBe(403);
      expect((await root.client.delete(`/roles/${sa}`)).status).toBe(403);
      expect(
        (await root.client.put(`/roles/${sa}/permissions`, { permissions: ["villas.view"] }))
          .status,
      ).toBe(403);
      const second = await inviteUser(env, root.client, "root2@example.com", ["super_admin"]);
      expect(
        (
          await root.client.put(`/users/${second.userId}/overrides/villas.view`, {
            effect: "deny",
            reason: "deneme",
          })
        ).status,
      ).toBe(409);
    });
  });

  describe("dinamik roller (kod değişikliği gerektirmez)", () => {
    it("Super Admin yeni rol oluşturur, izin verir, atar; kullanıcı yetkiyi hemen kullanır", async () => {
      const create = await root.client.post("/roles", {
        key: "audit_reader",
        name: "Denetim Okuyucu",
        description: "Yalnız denetim kayıtları",
        permissions: ["dashboard.view", "audit.view"],
      });
      expect(create.status).toBe(201);
      const role = await json<{ id: string; permissions: string[] }>(create);
      expect(role.permissions).toEqual(["audit.view", "dashboard.view"]);
      expect(
        (await root.client.post("/roles", { key: "audit_reader", name: "Kopya" })).status,
      ).toBe(409);
      expect(
        (
          await root.client.post("/roles", {
            key: "x_role",
            name: "X",
            permissions: ["villas.fly"],
          })
        ).status,
      ).toBe(400);

      const reader = await inviteUser(env, root.client, "reader@example.com", []);
      await root.client.put(`/users/${reader.userId}/roles`, { roleIds: [role.id] });
      expect((await reader.client.get("/audit-events")).status).toBe(200);
      expect((await reader.client.get("/users")).status).toBe(403);

      expect((await root.client.delete(`/roles/${role.id}`)).status).toBe(409);
      await root.client.put(`/users/${reader.userId}/roles`, { roleIds: [] });
      expect((await root.client.delete(`/roles/${role.id}`)).status).toBe(204);
      expect((await reader.client.get("/audit-events")).status).toBe(403);
    });

    it("başlangıç rolleri (Super Admin hariç) düzenlenebilir", async () => {
      const editorRole = env.roleIds["editor"]!;
      const res = await root.client.patch(`/roles/${editorRole}`, { name: "İçerik Editörü" });
      expect(res.status).toBe(200);
      expect((await json<{ name: string }>(res)).name).toBe("İçerik Editörü");
    });

    it("izin kataloğu listelenir", async () => {
      const list = await json<{ key: string }[]>(await root.client.get("/permissions"));
      expect(list.map((p) => p.key)).toEqual(PERMISSIONS.map((p) => p.key));
      expect((await viewer.client.get("/permissions")).status).toBe(403);
    });
  });

  describe("kullanıcı hesabı yönetimi ve Super Admin koruması (KRR-20)", () => {
    it("davet: kullanıcı oluşturulur, bağlantıyla şifre belirler, ilk girişte 2FA kurar", async () => {
      const list = await json<
        { email: string; invitationPending: boolean; totpEnabled: boolean }[]
      >(await admin.client.get("/users?search=viewer"));
      expect(list).toEqual([
        expect.objectContaining({
          email: viewer.email,
          invitationPending: false,
          totpEnabled: true,
        }),
      ]);
      expect(
        (await admin.client.post("/users", { email: viewer.email, fullName: "Kopya" })).status,
      ).toBe(409);
      expect(
        (await editor.client.post("/users", { email: "x@example.com", fullName: "X" })).status,
      ).toBe(403);
    });

    it("Admin normal kullanıcıyı yönetir: e-posta, pasife alma, 2FA sıfırlama, oturum kapatma", async () => {
      const staff = await inviteUser(env, admin.client, "ops@example.com", ["viewer"]);
      expect(
        (await admin.client.patch(`/users/${staff.userId}`, { email: "ops2@example.com" })).status,
      ).toBe(200);
      expect((await staff.client.get("/me")).status).toBe(401); // e-posta değişince oturum kapanır

      const reset = await admin.client.post(`/users/${staff.userId}/mfa-reset`);
      expect(reset.status).toBe(200);
      expect((await json<{ totpEnabled: boolean }>(reset)).totpEnabled).toBe(false);
      const again = new Client(env);
      expect(
        await json(
          await again.post("/auth/login", { email: "ops2@example.com", password: PASSWORD }),
        ),
      ).toEqual({
        next: "totp_setup",
      });

      expect((await admin.client.post(`/users/${staff.userId}/deactivate`)).status).toBe(200);
      expect(
        (
          await new Client(env).post("/auth/login", {
            email: "ops2@example.com",
            password: PASSWORD,
          })
        ).status,
      ).toBe(401);
      expect((await admin.client.post(`/users/${staff.userId}/activate`)).status).toBe(200);
      expect((await admin.client.post(`/users/${staff.userId}/sessions/revoke`)).status).toBe(204);
      expect((await admin.client.post(`/users/${staff.userId}/password-reset`)).status).toBe(202);
    });

    it("Admin, Super Admin hesabında hiçbir yönetim işlemi yapamaz", async () => {
      const id = root.userId;
      expect((await admin.client.patch(`/users/${id}`, { email: "hack@example.com" })).status).toBe(
        403,
      );
      expect((await admin.client.patch(`/users/${id}`, { fullName: "Değişti" })).status).toBe(403);
      expect((await admin.client.post(`/users/${id}/deactivate`)).status).toBe(403);
      expect((await admin.client.post(`/users/${id}/mfa-reset`)).status).toBe(403);
      expect((await admin.client.post(`/users/${id}/password-reset`)).status).toBe(403);
      expect((await admin.client.post(`/users/${id}/sessions/revoke`)).status).toBe(403);
      expect((await admin.client.delete(`/users/${id}`)).status).toBe(403);
      expect((await root.client.get("/me")).status).toBe(200);
    });

    it("kimse kendi hesabını yönetim uçlarından değiştiremez", async () => {
      for (const res of [
        await admin.client.post(`/users/${admin.userId}/deactivate`),
        await admin.client.delete(`/users/${admin.userId}`),
        await admin.client.post(`/users/${admin.userId}/mfa-reset`),
        await root.client.post(`/users/${root.userId}/deactivate`),
      ])
        expect(res.status).toBe(403);
    });

    it("başka bir Super Admin, Super Admin'i yönetebilir; son aktif Super Admin korunur", async () => {
      const second = await inviteUser(env, root.client, "root3@example.com", ["super_admin"]);
      expect((await root.client.post(`/users/${second.userId}/mfa-reset`)).status).toBe(200);
      expect((await root.client.post(`/users/${second.userId}/deactivate`)).status).toBe(200);
      expect((await root.client.post(`/users/${second.userId}/activate`)).status).toBe(200);

      // Diğer Super Admin'leri düşür: root tek kalınca rolünü bırakamaz, silinemez.
      const users = await json<{ id: string; isSuperAdmin: boolean; isActive: boolean }[]>(
        await root.client.get("/users?status=all"),
      );
      for (const u of users.filter((x) => x.isSuperAdmin && x.id !== root.userId))
        expect((await root.client.put(`/users/${u.id}/roles`, { roleIds: [] })).status).toBe(200);
      expect((await root.client.put(`/users/${root.userId}/roles`, { roleIds: [] })).status).toBe(
        403,
      );
    });

    it("kritik işlemler denetim kaydında, işlemi yapanla birlikte", async () => {
      const actions = await auditActions(env, "");
      const names = new Set(actions.map((a) => a.action));
      for (const expected of [
        "auth.login.success",
        "auth.totp.enabled",
        "auth.invite.accepted",
        "user.insert",
        "user.update",
        "user.mfa_reset",
        "user.sessions.revoked",
        "user.password_reset.sent",
        "authz.user_roles.insert",
        "authz.user_roles.delete",
        "authz.user_permission_overrides.insert",
        "authz.role_permissions.insert",
        "authz.roles.insert",
        "authz.roles.delete",
      ])
        expect(names, expected).toContain(expected);
      const roleChange = actions.find(
        (a) => a.action === "authz.user_roles.insert" && a.actor_id === admin.userId,
      );
      expect(roleChange).toBeDefined();
      const res = await root.client.get("/audit-events?action=authz.&limit=5");
      expect(res.status).toBe(200);
      expect((await json<unknown[]>(res)).length).toBe(5);
      // Yetki kayıtları kişinin/rolün adını ve işlemi yapanı taşır; birden çok önek ve arama birlikte çalışır.
      type Ev = { action: string; actorName: string | null; entityTitle: string | null };
      const list = async (qs: string) =>
        json<Ev[]>(await root.client.get(`/audit-events?limit=200&${qs}`));
      const mixed = await list("action=user.,authz.user_roles");
      expect(new Set(mixed.map((e) => e.action.split(".")[0]))).toEqual(new Set(["user", "authz"]));
      const granted = mixed.filter((e) => e.action === "authz.user_roles.insert");
      expect(granted.some((e) => e.entityTitle && e.actorName)).toBe(true);
      const gone = await list("deleted=1");
      expect(gone.length).toBeGreaterThan(0);
      expect(gone.every((e) => e.action.includes(".delete"))).toBe(true);
      expect(await list("search=boyle-bir-kayit-yok")).toEqual([]);
      const actors = await json<{ id: string }[]>(await root.client.get("/audit-events/actors"));
      expect(actors.map((a) => a.id)).toContain(admin.userId);
      expect((await editor.client.get("/audit-events/actors")).status).toBe(403);
      expect((await editor.client.get("/audit-events")).status).toBe(403);
    });
  });

  describe("girdi doğrulama", () => {
    it("geçersiz gövde, uuid ve izin anahtarı anlaşılır hatayla reddedilir", async () => {
      const bad = await admin.client.post("/users", { email: "değil-eposta", fullName: "" });
      expect(bad.status).toBe(400);
      const body = await json<{ error: { issues: { path: string }[] } }>(bad);
      expect(body.error.issues.map((i) => i.path).sort()).toEqual(["email", "fullName"]);
      expect((await admin.client.get("/users/not-a-uuid")).status).toBe(404);
      expect(
        (
          await admin.client.put(`/users/${editor.userId}/overrides/villas.fly`, {
            effect: "grant",
            reason: "xxx",
          })
        ).status,
      ).toBe(404);
      const raw = await admin.client.request("POST", "/users", undefined, {
        "content-type": "application/json",
      });
      expect(raw.status).toBe(400);
    });

    it("büyük gövde reddedilir", async () => {
      const res = await admin.client.post("/users", {
        email: "a@b.co",
        fullName: "x".repeat(70_000),
      });
      expect(res.status).toBe(400);
    });

    it("TOTP yalnız 6 hane kabul edilir; kod alanları sızdırılmaz", async () => {
      const c = new Client(env);
      await c.post("/auth/login", { email: viewer.email, password: PASSWORD });
      expect((await c.post("/auth/totp/verify", { code: "12" })).status).toBe(400);
      expect(
        (await c.post("/auth/totp/verify", { code: totpFor(viewer.secret, env, 5) })).status,
      ).toBe(401);
    });
  });
});
