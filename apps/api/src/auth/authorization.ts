import {
  evaluateAuthorization,
  type EffectiveAuthorization,
  type PermissionKey,
} from "@villa/domain";
import { rolePermissions, roles, userPermissionOverrides, userRoles } from "@villa/db/schema";
import { eq } from "drizzle-orm";
import type { Database } from "@villa/db";
import type { AdminServices } from "../http/context.ts";

/**
 * Etkin izinler. Redis'te kullanıcı başına, `users.authz_version` ile etiketli tutulur:
 * rol, rol izni, ek izin, pasife alma veya şifre/2FA değişikliği sürümü artırır (DB trigger'ı),
 * bir sonraki istekte sürüm uyuşmaz ve izinler yeniden hesaplanır. Böylece değişiklik
 * oturumu kapatmadan, anında etkili olur.
 */
const TTL_SECONDS = 600;

interface Cached {
  v: number;
  sa: boolean;
  p: string[];
}

export async function loadAuthorization(
  services: AdminServices,
  userId: string,
  version: number,
): Promise<EffectiveAuthorization> {
  const key = `authz:${userId}`;
  const raw = await services.redis.get(key);
  if (raw) {
    const cached = JSON.parse(raw) as Cached;
    if (cached.v === version)
      return { userId, isSuperAdmin: cached.sa, permissions: new Set(cached.p as PermissionKey[]) };
  }

  const now = services.now();
  const { authz, overrides } = await computeAuthorization(services.db, userId, true, now);

  // Süreli bir ek izin/kısıtlama önbellek süresinden önce bitiyorsa önbellek de o an biter.
  const nextExpiry = overrides
    .map((o) => o.expiresAt?.getTime())
    .filter((t): t is number => t !== undefined && t > now.getTime())
    .sort((a, b) => a - b)[0];
  const ttl = nextExpiry
    ? Math.max(1, Math.min(TTL_SECONDS, Math.ceil((nextExpiry - now.getTime()) / 1000)))
    : TTL_SECONDS;
  const value: Cached = { v: version, sa: authz.isSuperAdmin, p: [...authz.permissions] };
  await services.redis.set(key, JSON.stringify(value), "EX", ttl);
  return authz;
}

/** `actor`, `target`ın tüm yetkilerine sahip mi? (Super Admin'i yalnız Super Admin karşılar.) */
export function coversAuthorization(
  actor: EffectiveAuthorization,
  target: EffectiveAuthorization,
): boolean {
  if (actor.isSuperAdmin) return true;
  return !target.isSuperAdmin && [...target.permissions].every((p) => actor.permissions.has(p));
}

/** Rol ve ek izin/kısıtlama kayıtlarından etkin izinleri hesaplar (önbelleksiz). */
export async function computeAuthorization(
  db: Database,
  userId: string,
  isActive: boolean,
  now: Date,
) {
  const roleRows = await db
    .select({
      id: roles.id,
      key: roles.key,
      grantsAll: roles.grantsAll,
      permission: rolePermissions.permissionKey,
    })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .leftJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
    .where(eq(userRoles.userId, userId));
  const grouped = new Map<string, { key: string; grantsAll: boolean; permissions: string[] }>();
  for (const row of roleRows) {
    const role = grouped.get(row.id) ?? { key: row.key, grantsAll: row.grantsAll, permissions: [] };
    if (row.permission) role.permissions.push(row.permission);
    grouped.set(row.id, role);
  }
  const overrides = await db
    .select({
      permission: userPermissionOverrides.permissionKey,
      effect: userPermissionOverrides.effect,
      expiresAt: userPermissionOverrides.expiresAt,
    })
    .from(userPermissionOverrides)
    .where(eq(userPermissionOverrides.userId, userId));

  const authz = evaluateAuthorization(
    {
      userId,
      isActive,
      roles: [...grouped.values()],
      overrides: overrides.map((o) => ({
        permission: o.permission,
        effect: o.effect,
        expiresAt: o.expiresAt?.toISOString() ?? null,
      })),
    },
    now,
  );

  return { authz, overrides };
}
