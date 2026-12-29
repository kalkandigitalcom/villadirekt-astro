import {
  AuditQuerySchema,
  RoleCreateRequestSchema,
  RolePermissionsRequestSchema,
  RoleUpdateRequestSchema,
  type Role,
} from "@villa/contracts";
import {
  canEditRolePermission,
  isPermissionKey,
  PERMISSIONS,
  type PermissionKey,
} from "@villa/domain";
import {
  auditEvents,
  regionTranslations,
  rolePermissions,
  roles,
  users,
  villas,
  villaTranslations,
} from "@villa/db/schema";
import type { Database } from "@villa/db";
import { and, asc, desc, eq, ilike, inArray, like, lt, or, sql, type SQL } from "drizzle-orm";
import type { Context } from "hono";
import type { AppEnv } from "../http/context.ts";
import { outer, single, withActor } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, parseQuery, uuidParam } from "../http/validate.ts";
import { access, AdminRouter } from "./router.ts";
import { enforce } from "./users-routes.ts";

/**
 * ROLLER — dinamik: yeni rol oluşturmak, düzenlemek, silmek kod değişikliği gerektirmez.
 * Varsayılan olarak yalnız Super Admin'de (roles.create/update/delete). Super Admin rolü korumalıdır.
 */
async function loadRoles(c: Context<AppEnv>, ids?: string[]): Promise<Role[]> {
  const { db } = c.get("services");
  const rows = await db
    .select({
      id: roles.id,
      key: roles.key,
      name: roles.name,
      description: roles.description,
      isSystem: roles.isSystem,
      grantsAll: roles.grantsAll,
      permissions: sql<
        string[]
      >`coalesce((SELECT array_agg(rp.permission_key ORDER BY rp.permission_key) FROM role_permissions rp WHERE rp.role_id = "roles"."id"), '{}')`,
      userCount: sql<number>`(SELECT count(*)::int FROM user_roles ur WHERE ur.role_id = "roles"."id")`,
    })
    .from(roles)
    .where(ids ? inArray(roles.id, ids) : undefined)
    .orderBy(desc(roles.grantsAll), asc(roles.name));
  return rows;
}

async function loadRole(c: Context<AppEnv>, id: string): Promise<Role> {
  const [role] = await loadRoles(c, [id]);
  if (!role) throw new AppError("NOT_FOUND", "Rol bulunamadı.");
  return role;
}

function validPermissions(keys: readonly string[]): PermissionKey[] {
  const invalid = keys.filter((k) => !isPermissionKey(k));
  if (invalid.length > 0)
    throw new AppError(
      "VALIDATION_FAILED",
      "Tanımsız izin.",
      invalid.map((k) => ({ path: "permissions", message: `Tanımsız izin: ${k}` })),
    );
  return [...new Set(keys)] as PermissionKey[];
}

export function rolesRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/roles");

  r.on("GET", "/", access.permission("roles.view"), async (c) => c.json(await loadRoles(c)));
  r.on("GET", "/:id", access.permission("roles.view"), async (c) =>
    c.json(await loadRole(c, uuidParam(c, "id"))),
  );

  r.on("POST", "/", access.permission("roles.create"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const input = await parseBody(c, RoleCreateRequestSchema);
    const permissions = validPermissions(input.permissions);
    const draft = { key: input.key, grantsAll: false, permissions: [] };
    for (const p of permissions) enforce(canEditRolePermission(auth.authz, draft, p));
    const [exists] = await db.select({ id: roles.id }).from(roles).where(eq(roles.key, input.key));
    if (exists) throw new AppError("CONFLICT", "Bu anahtarla bir rol zaten var.");
    const id = await withActor(db, auth.userId, async (tx) => {
      const role = single(
        await tx
          .insert(roles)
          .values({ key: input.key, name: input.name, description: input.description })
          .returning({ id: roles.id }),
      );
      if (permissions.length > 0)
        await tx
          .insert(rolePermissions)
          .values(permissions.map((permissionKey) => ({ roleId: role.id, permissionKey })));
      return role.id;
    });
    return c.json(await loadRole(c, id), 201);
  });

  r.on("PATCH", "/:id", access.permission("roles.update"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const input = await parseBody(c, RoleUpdateRequestSchema);
    const role = await loadRole(c, id);
    if (role.isSystem) throw new AppError("FORBIDDEN", "Super Admin rolü değiştirilemez.");
    await withActor(db, auth.userId, (tx) =>
      tx
        .update(roles)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
        })
        .where(eq(roles.id, id)),
    );
    return c.json(await loadRole(c, id));
  });

  /** Rol izinlerini verilen listeye eşitler. Değişiklik o role sahip herkes için anında etkilidir. */
  r.on("PUT", "/:id/permissions", access.permission("roles.update"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const wanted = new Set(
      validPermissions((await parseBody(c, RolePermissionsRequestSchema)).permissions),
    );
    const role = await loadRole(c, id);
    const current = new Set(role.permissions);
    const added = [...wanted].filter((p) => !current.has(p));
    const removed = [...current].filter((p) => !wanted.has(p as PermissionKey)) as PermissionKey[];
    for (const p of [...added, ...removed]) enforce(canEditRolePermission(auth.authz, role, p));
    await withActor(db, auth.userId, async (tx) => {
      if (added.length > 0)
        await tx
          .insert(rolePermissions)
          .values(added.map((permissionKey) => ({ roleId: id, permissionKey })));
      if (removed.length > 0)
        await tx
          .delete(rolePermissions)
          .where(
            and(eq(rolePermissions.roleId, id), inArray(rolePermissions.permissionKey, removed)),
          );
    });
    return c.json(await loadRole(c, id));
  });

  r.on("DELETE", "/:id", access.permission("roles.delete"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const role = await loadRole(c, id);
    if (role.isSystem) throw new AppError("FORBIDDEN", "Super Admin rolü silinemez.");
    if (role.userCount > 0)
      throw new AppError(
        "CONFLICT",
        `Bu rol ${role.userCount} kullanıcıya atanmış; önce rolü kullanıcılardan kaldırın.`,
      );
    await withActor(db, auth.userId, (tx) => tx.delete(roles).where(eq(roles.id, id)));
    return c.body(null, 204);
  });

  return r;
}

export function permissionsRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/permissions");
  r.on("GET", "/", access.anyOf("roles.view", "users.manage_permissions"), (c) =>
    c.json(
      PERMISSIONS.map((p) => ({
        key: p.key,
        module: p.module,
        action: p.action,
        description: p.description,
        critical: p.critical,
      })),
    ),
  );
  return r;
}

export function auditRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/audit-events");
  /** İşlem yapmış kişiler (süzgeç için). */
  r.on("GET", "/actors", access.permission("audit.view"), async (c) => {
    const { db } = c.get("services");
    return c.json(
      await db
        .select({ id: users.id, name: users.fullName })
        .from(users)
        .where(sql`EXISTS (SELECT 1 FROM audit_events a WHERE a.actor_id = ${outer(users.id)})`)
        .orderBy(asc(users.fullName)),
    );
  });
  r.on("GET", "/", access.permission("audit.view"), async (c) => {
    const { db } = c.get("services");
    const q = parseQuery(c, AuditQuerySchema);
    const filters: (SQL | undefined)[] = [];
    const literal = (t: string) => t.replaceAll(/[\\%_]/g, (m) => `\\${m}`);
    const prefixes = (q.action ?? "").split(",").filter(Boolean);
    if (prefixes.length)
      filters.push(or(...prefixes.map((p) => like(auditEvents.action, `${literal(p)}%`))));
    if (q.deleted) filters.push(like(auditEvents.action, "%.delete%"));
    if (q.search) {
      const term = `%${literal(q.search)}%`;
      filters.push(
        or(
          ilike(auditEvents.entityTitle, term),
          ilike(auditEvents.actorEmail, term),
          ilike(users.fullName, term),
        ),
      );
    }
    if (q.actorId) filters.push(eq(auditEvents.actorId, q.actorId));
    if (q.entityType) filters.push(eq(auditEvents.entityType, q.entityType));
    if (q.entityId) filters.push(eq(auditEvents.entityId, q.entityId));
    if (q.before) filters.push(lt(auditEvents.createdAt, new Date(q.before)));
    const rows = await db
      .select({
        id: auditEvents.id,
        createdAt: auditEvents.createdAt,
        actorId: auditEvents.actorId,
        actorEmail: auditEvents.actorEmail,
        actorName: users.fullName,
        action: auditEvents.action,
        entityType: auditEvents.entityType,
        entityId: auditEvents.entityId,
        entityTitle: auditEvents.entityTitle,
        changedFields: auditEvents.changedFields,
        before: auditEvents.before,
        after: auditEvents.after,
        ip: auditEvents.ip,
      })
      .from(auditEvents)
      .leftJoin(users, eq(users.id, auditEvents.actorId))
      .where(and(...filters))
      .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
      .limit(q.limit);
    const names = await missingTitles(db, rows);
    return c.json(
      rows.map((row) => ({
        ...row,
        entityTitle: row.entityTitle ?? names.get(row.entityId ?? "") ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
    );
  });
  return r;
}

/** Kayıtta adı olmayan villa ve bölge işlemleri (ör. görsel, fiyat) için güncel ad; silinmişse boş kalır. */
async function missingTitles(
  db: Database,
  rows: { entityType: string | null; entityId: string | null; entityTitle: string | null }[],
): Promise<Map<string, string>> {
  const idsOf = (type: string) => [
    ...new Set(
      rows
        .filter((x) => x.entityType === type && !x.entityTitle && UUID.test(x.entityId ?? ""))
        .map((x) => x.entityId ?? ""),
    ),
  ];
  const names = new Map<string, string>();
  const villaIds = idsOf("villas");
  if (villaIds.length) {
    const found = await db
      .select({
        id: villas.id,
        real: villas.realTitle,
        locale: villaTranslations.locale,
        title: villaTranslations.title,
      })
      .from(villas)
      .leftJoin(villaTranslations, eq(villaTranslations.villaId, villas.id))
      .where(inArray(villas.id, villaIds))
      .orderBy(desc(sql`${villaTranslations.locale} = 'tr'`), asc(villaTranslations.locale));
    for (const v of found) {
      const name = v.real ?? v.title;
      if (name && !names.has(v.id)) names.set(v.id, name);
    }
  }
  const regionIds = idsOf("regions");
  if (regionIds.length) {
    const found = await db
      .select({ id: regionTranslations.regionId, name: regionTranslations.name })
      .from(regionTranslations)
      .where(inArray(regionTranslations.regionId, regionIds))
      .orderBy(desc(sql`${regionTranslations.locale} = 'tr'`), asc(regionTranslations.locale));
    for (const x of found) if (!names.has(x.id)) names.set(x.id, x.name);
  }
  // Yetki kayıtlarını veritabanı yazar, ad taşımaz: kişi veya rolün güncel adı.
  const userIds = ["user_roles", "user_permission_overrides"].flatMap(idsOf);
  if (userIds.length)
    for (const u of await db
      .select({ id: users.id, name: users.fullName })
      .from(users)
      .where(inArray(users.id, userIds)))
      names.set(u.id, u.name);
  const roleIds = ["roles", "role_permissions"].flatMap(idsOf);
  if (roleIds.length)
    for (const x of await db
      .select({ id: roles.id, name: roles.name })
      .from(roles)
      .where(inArray(roles.id, roleIds)))
      names.set(x.id, x.name);
  return names;
}
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
