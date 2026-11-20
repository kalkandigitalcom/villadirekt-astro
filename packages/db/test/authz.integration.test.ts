import { DEFAULT_ROLES, PERMISSIONS } from "@villa/domain";
import type { Sql, TransactionSql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createTestDatabase,
  pgErrorCode,
  TEST_DATABASE_URL,
  type TestDatabase,
} from "./harness.ts";

/**
 * YETKİLENDİRME (ADR 0010). API her işlemde yetkiyi kontrol eder; bu testler API'de bir
 * hata olsa bile yetki tablolarının veritabanı seviyesinde kötüye kullanılamadığını kanıtlar.
 */
async function asActor<T>(sql: Sql, actorId: string, fn: (tx: TransactionSql) => Promise<T>) {
  return sql.begin(async (tx) => {
    await tx`SELECT set_config('app.actor_id', ${actorId}, true)`;
    return fn(tx);
  }) as Promise<T>;
}

async function asSystem<T>(sql: Sql, fn: (tx: TransactionSql) => Promise<T>) {
  return sql.begin(async (tx) => {
    await tx`SELECT set_config('app.authz_system', 'on', true)`;
    return fn(tx);
  }) as Promise<T>;
}

describe.skipIf(!TEST_DATABASE_URL)("yetkilendirme (RBAC)", () => {
  let db: TestDatabase;
  const roleIds: Record<string, string> = {};
  const users: Record<string, string> = {};

  const createUser = async (name: string, roles: string[]) => {
    const [user] = await db.sql<{ id: string }[]>`
      INSERT INTO users (email, full_name) VALUES (${`${name}@example.com`}, ${name}) RETURNING id`;
    await asSystem(db.sql, async (tx) => {
      for (const role of roles)
        await tx`INSERT INTO user_roles (user_id, role_id) VALUES (${user!.id}, ${roleIds[role]!})`;
    });
    users[name] = user!.id;
    return user!.id;
  };
  const has = async (user: string, permission: string) => {
    const [row] = await db.sql<
      { ok: boolean }[]
    >`SELECT user_has_permission(${users[user]!}, ${permission}) AS ok`;
    return row!.ok;
  };
  const assign = (actor: string, user: string, role: string) =>
    asActor(
      db.sql,
      users[actor]!,
      (tx) =>
        tx`INSERT INTO user_roles (user_id, role_id) VALUES (${users[user]!}, ${roleIds[role]!})`,
    );
  const unassign = (actor: string, user: string, role: string) =>
    asActor(
      db.sql,
      users[actor]!,
      (tx) =>
        tx`DELETE FROM user_roles WHERE user_id = ${users[user]!} AND role_id = ${roleIds[role]!}`,
    );

  beforeAll(async () => {
    db = await createTestDatabase();
    for (const r of await db.sql<{ id: string; key: string }[]>`SELECT id, key FROM roles`)
      roleIds[r.key] = r.id;
    await createUser("root", ["super_admin"]);
    await createUser("root2", ["super_admin"]);
    await createUser("admin", ["admin"]);
    await createUser("editor", ["editor"]);
    await createUser("reception", ["reservation_manager"]);
    await createUser("plain", []);
  });
  afterAll(() => db?.drop());

  describe("referans verisi", () => {
    it("veritabanındaki izinler domain kataloğuyla birebir aynıdır", async () => {
      const rows = await db.sql<
        { key: string; module: string; action: string; isCritical: boolean }[]
      >`
        SELECT key, module, action, is_critical FROM permissions ORDER BY key`;
      expect(rows).toEqual(
        [...PERMISSIONS]
          .sort((a, b) => a.key.localeCompare(b.key))
          .map((p) => ({ key: p.key, module: p.module, action: p.action, isCritical: p.critical })),
      );
    });

    it("başlangıç rolleri DEFAULT_ROLES ile aynıdır; yalnız Super Admin korumalıdır", async () => {
      const rows = await db.sql<
        { key: string; grantsAll: boolean; isSystem: boolean; permissions: string[] }[]
      >`
        SELECT r.key, r.grants_all, r.is_system,
               coalesce(array_agg(rp.permission_key ORDER BY rp.permission_key) FILTER (WHERE rp.permission_key IS NOT NULL), '{}') AS permissions
          FROM roles r LEFT JOIN role_permissions rp ON rp.role_id = r.id
         GROUP BY r.id ORDER BY r.key`;
      expect(rows).toEqual(
        [...DEFAULT_ROLES]
          .sort((a, b) => a.key.localeCompare(b.key))
          .map((r) => ({
            key: r.key,
            grantsAll: r.grantsAll,
            isSystem: r.grantsAll,
            permissions: [...r.permissions].sort(),
          })),
      );
    });

    it("izin anahtarı biçimi ve module.action tutarlılığı zorlanır", async () => {
      expect(
        await pgErrorCode(
          asSystem(
            db.sql,
            (tx) =>
              tx`INSERT INTO permissions (key, module, action, description) VALUES ('Villas.View', 'Villas', 'View', 'x')`,
          ),
        ),
      ).toBe("23514");
      expect(
        await pgErrorCode(
          asSystem(
            db.sql,
            (tx) =>
              tx`INSERT INTO permissions (key, module, action, description) VALUES ('a.b', 'a', 'c', 'x')`,
          ),
        ),
      ).toBe("23514");
    });

    it("tek bir 'tüm yetkiler' rolü olabilir", async () => {
      expect(
        await pgErrorCode(
          asSystem(
            db.sql,
            (tx) =>
              tx`INSERT INTO roles (key, name, is_system, grants_all) VALUES ('root_two', 'Root 2', true, true)`,
          ),
        ),
      ).toBe("23505");
    });
  });

  describe("etkin izin", () => {
    it("varsayılan ret: rolü olmayan kullanıcının hiçbir izni yoktur", async () => {
      expect(await has("plain", "dashboard.view")).toBe(false);
    });

    it("Super Admin her izne sahiptir; Admin rol yönetimine sahip değildir", async () => {
      expect(await has("root", "roles.manage")).toBe(true);
      expect(await has("admin", "users.manage")).toBe(true);
      expect(await has("admin", "roles.manage")).toBe(false);
      expect(await has("editor", "reservations.view_pii")).toBe(false);
    });

    it("birden çok rolün izinleri birleşir", async () => {
      const id = await createUser("multi", ["editor", "reservation_manager"]);
      expect(id).toBeTruthy();
      expect(await has("multi", "villas.publish")).toBe(true);
      expect(await has("multi", "reservations.cancel")).toBe(true);
    });

    it("kullanıcıya özel ek izin ve kısıtlama; kısıtlama kazanır, süresi dolan yok sayılır", async () => {
      await createUser("custom", ["editor"]);
      await asActor(db.sql, users["admin"]!, async (tx) => {
        await tx`INSERT INTO user_permission_overrides (user_id, permission_key, effect, reason) VALUES (${users["custom"]!}, 'reports.view', 'grant', 'Aylık rapor')`;
        await tx`INSERT INTO user_permission_overrides (user_id, permission_key, effect, reason) VALUES (${users["custom"]!}, 'villas.publish', 'deny', 'Onay sürecinde')`;
      });
      expect(await has("custom", "reports.view")).toBe(true);
      expect(await has("custom", "villas.publish")).toBe(false);
      expect(await has("custom", "villas.update")).toBe(true);
      await asActor(
        db.sql,
        users["admin"]!,
        (tx) =>
          tx`INSERT INTO user_permission_overrides (user_id, permission_key, effect, reason, created_at, expires_at)
           VALUES (${users["custom"]!}, 'finance.view', 'grant', 'Geçici', now() - interval '2 days', now() - interval '1 day')`,
      );
      expect(await has("custom", "finance.view")).toBe(false);
    });

    it("pasif kullanıcının hiçbir izni yoktur", async () => {
      await createUser("leaver", ["admin"]);
      await db.sql`UPDATE users SET is_active = false WHERE id = ${users["leaver"]!}`;
      expect(await has("leaver", "dashboard.view")).toBe(false);
    });
  });

  describe("yetki değişikliği kuralları", () => {
    it("işlemi yapan kişi olmadan yetki tablolarına yazılamaz", async () => {
      expect(
        await pgErrorCode(
          db.sql`INSERT INTO user_roles (user_id, role_id) VALUES (${users["plain"]!}, ${roleIds["viewer"]!})`,
        ),
      ).toBe("42501");
      expect(await pgErrorCode(db.sql`DELETE FROM role_permissions`)).toBe("42501");
    });

    it("users.manage izni olmayan rol atayamaz", async () => {
      expect(await pgErrorCode(assign("editor", "plain", "viewer"))).toBe("42501");
    });

    it("kimse kendi rolünü veya kendi ek iznini değiştiremez", async () => {
      expect(await pgErrorCode(assign("admin", "admin", "finance"))).toBe("42501");
      expect(
        await pgErrorCode(
          asActor(
            db.sql,
            users["admin"]!,
            (tx) =>
              tx`INSERT INTO user_permission_overrides (user_id, permission_key, effect, reason) VALUES (${users["admin"]!}, 'roles.manage', 'grant', 'kendime')`,
          ),
        ),
      ).toBe("42501");
    });

    it("sahip olunmayan izin verilemez (yetki yükseltme)", async () => {
      // Admin'de roles.manage yok: bu izni ek izin olarak veremez.
      expect(
        await pgErrorCode(
          asActor(
            db.sql,
            users["admin"]!,
            (tx) =>
              tx`INSERT INTO user_permission_overrides (user_id, permission_key, effect, reason) VALUES (${users["plain"]!}, 'roles.manage', 'grant', 'yükseltme')`,
          ),
        ),
      ).toBe("42501");
      // Kendisinde olmayan izni içeren rolü atayamaz.
      const [role] = await asActor(db.sql, users["root"]!, async (tx) => {
        const rows = await tx<
          { id: string }[]
        >`INSERT INTO roles (key, name) VALUES ('role_admin', 'Rol Yöneticisi') RETURNING id`;
        await tx`INSERT INTO role_permissions (role_id, permission_key) VALUES (${rows[0]!.id}, 'roles.manage')`;
        return rows;
      });
      roleIds["role_admin"] = role!.id;
      expect(await pgErrorCode(assign("admin", "plain", "role_admin"))).toBe("42501");
      await assign("admin", "plain", "viewer");
      expect(await has("plain", "dashboard.view")).toBe(true);
    });

    it("Super Admin rolünü yalnız Super Admin atayabilir ve kaldırabilir", async () => {
      expect(await pgErrorCode(assign("admin", "editor", "super_admin"))).toBe("42501");
      expect(await pgErrorCode(unassign("admin", "root2", "super_admin"))).toBe("42501");
    });

    it("Super Admin'e kısıtlama tanımlanamaz; kısıtlaması olan kullanıcı Super Admin yapılamaz", async () => {
      expect(
        await pgErrorCode(
          asActor(
            db.sql,
            users["root"]!,
            (tx) =>
              tx`INSERT INTO user_permission_overrides (user_id, permission_key, effect, reason) VALUES (${users["root2"]!}, 'roles.manage', 'deny', 'deneme')`,
          ),
        ),
      ).toBe("42501");
      expect(await pgErrorCode(assign("root", "custom", "super_admin"))).toBe("42501");
    });

    it("Super Admin rolü değiştirilemez, silinemez, izin satırı alamaz", async () => {
      const root = users["root"]!;
      const sa = roleIds["super_admin"]!;
      expect(
        await pgErrorCode(
          asActor(db.sql, root, (tx) => tx`UPDATE roles SET name = 'X' WHERE id = ${sa}`),
        ),
      ).toBe("42501");
      expect(
        await pgErrorCode(asActor(db.sql, root, (tx) => tx`DELETE FROM roles WHERE id = ${sa}`)),
      ).toBe("42501");
      expect(
        await pgErrorCode(
          asActor(
            db.sql,
            root,
            (tx) =>
              tx`INSERT INTO role_permissions (role_id, permission_key) VALUES (${sa}, 'villas.view')`,
          ),
        ),
      ).toBe("42501");
      expect(
        await pgErrorCode(
          asActor(
            db.sql,
            root,
            (tx) =>
              tx`INSERT INTO roles (key, name, is_system, grants_all) VALUES ('fake_root', 'Sahte', true, true)`,
          ),
        ),
      ).toBe("42501");
    });

    it("diğer başlangıç rolleri Super Admin tarafından düzenlenebilir", async () => {
      await asActor(db.sql, users["root"]!, async (tx) => {
        await tx`UPDATE roles SET name = 'Editör' WHERE id = ${roleIds["editor"]!}`;
        await tx`INSERT INTO role_permissions (role_id, permission_key) VALUES (${roleIds["editor"]!}, 'reports.view')`;
      });
      expect(await has("editor", "reports.view")).toBe(true);
      expect(
        await pgErrorCode(
          asActor(
            db.sql,
            users["admin"]!,
            (tx) => tx`UPDATE roles SET name = 'Yazar' WHERE id = ${roleIds["editor"]!}`,
          ),
        ),
      ).toBe("42501");
    });

    it("atanmış rol silinemez (önce kullanıcılardan kaldırılmalı)", async () => {
      expect(
        await pgErrorCode(
          asActor(
            db.sql,
            users["root"]!,
            (tx) => tx`DELETE FROM roles WHERE id = ${roleIds["editor"]!}`,
          ),
        ),
      ).toBe("23503");
    });
  });

  describe("son Super Admin", () => {
    it("Super Admin diğerini düşürebilir ama son Super Admin'in rolü alınamaz", async () => {
      await unassign("root", "root2", "super_admin");
      expect(await has("root2", "roles.manage")).toBe(false);
      // root kendi rolünü kaldıramaz (kendi kendini değiştirme) — sistem modunda bile son kişi korunur.
      expect(await pgErrorCode(unassign("root", "root", "super_admin"))).toBe("42501");
      expect(
        await pgErrorCode(
          asSystem(
            db.sql,
            (tx) =>
              tx`DELETE FROM user_roles WHERE user_id = ${users["root"]!} AND role_id = ${roleIds["super_admin"]!}`,
          ),
        ),
      ).toBe("42501");
    });

    it("son Super Admin pasife alınamaz ve silinemez", async () => {
      expect(
        await pgErrorCode(db.sql`UPDATE users SET is_active = false WHERE id = ${users["root"]!}`),
      ).toBe("42501");
      expect(
        await pgErrorCode(
          asSystem(db.sql, (tx) => tx`DELETE FROM users WHERE id = ${users["root"]!}`),
        ),
      ).toBe("42501");
    });

    it("iki Super Admin eşzamanlı olarak birbirini düşüremez", async () => {
      await assign("root", "root2", "super_admin");
      const results = await Promise.allSettled([
        asActor(db.sql, users["root"]!, async (tx) => {
          await tx`DELETE FROM user_roles WHERE user_id = ${users["root2"]!} AND role_id = ${roleIds["super_admin"]!}`;
          await tx`SELECT pg_sleep(0.2)`;
        }),
        asActor(db.sql, users["root2"]!, async (tx) => {
          await tx`SELECT pg_sleep(0.05)`;
          await tx`DELETE FROM user_roles WHERE user_id = ${users["root"]!} AND role_id = ${roleIds["super_admin"]!}`;
        }),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const [row] = await db.sql<{ count: number }[]>`
        SELECT count(*)::int AS count FROM user_roles WHERE role_id = ${roleIds["super_admin"]!}`;
      expect(row!.count).toBe(1);
    });
  });

  describe("denetim ve önbellek", () => {
    it("her yetki değişikliği işlemi yapanla birlikte denetim kaydına yazılır", async () => {
      await assign("admin", "reception", "viewer");
      const [event] = await db.sql<
        {
          actorId: string;
          actorEmail: string;
          action: string;
          entityId: string;
          after: { roleId: string; grantedByUserId: string };
        }[]
      >`
        SELECT actor_id, actor_email, action, entity_id, after FROM audit_events
         WHERE action = 'authz.user_roles.insert' AND entity_id = ${users["reception"]!}::text
           AND after ->> 'role_id' = ${roleIds["viewer"]!}`;
      expect(event).toMatchObject({
        actorId: users["admin"],
        actorEmail: "admin@example.com",
        entityId: users["reception"],
        after: { roleId: roleIds["viewer"], grantedByUserId: users["admin"] },
      });
    });

    it("rol veya izin değişince etkilenen kullanıcıların yetki sürümü artar", async () => {
      const version = async (u: string) =>
        (
          await db.sql<
            { v: number }[]
          >`SELECT authz_version AS v FROM users WHERE id = ${users[u]!}`
        )[0]!.v;
      const before = await version("reception");
      const editorBefore = await version("editor");
      await asActor(
        db.sql,
        users["root"]!,
        (tx) =>
          tx`DELETE FROM role_permissions WHERE role_id = ${roleIds["reservation_manager"]!} AND permission_key = 'inquiries.manage'`,
      );
      expect(await version("reception")).toBe(before + 1);
      expect(await version("editor")).toBe(editorBefore);
      expect(await has("reception", "inquiries.manage")).toBe(false);
    });
  });
});
