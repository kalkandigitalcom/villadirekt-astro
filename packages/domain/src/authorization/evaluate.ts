import { PERMISSION_KEYS, type PermissionKey } from "./permissions.ts";

/**
 * YETKİ DEĞERLENDİRMESİ (saf).
 *
 * Etkin izinler = (rollerin izinleri ∪ kullanıcıya özel EK izinler) − kullanıcıya özel KISITLAMALAR.
 * - Kısıtlama (deny) her zaman kazanır.
 * - Süresi dolmuş ek izin/kısıtlama dikkate alınmaz.
 * - Pasif kullanıcının hiçbir izni yoktur.
 * - Super Admin rolü (grantsAll) tüm izinleri verir; ona kısıtlama tanımlanamaz (DB de engeller).
 * - Katalogda olmayan anahtar hiçbir zaman izin sayılmaz (varsayılan: reddet).
 *
 * API her istekte bu sonucu kullanır; arayüz yalnız görünümü buna göre şekillendirir.
 */
export interface RoleGrant {
  readonly key: string;
  readonly grantsAll: boolean;
  readonly permissions: readonly string[];
}

export type OverrideEffect = "grant" | "deny";

export interface PermissionOverride {
  readonly permission: string;
  readonly effect: OverrideEffect;
  /** ISO zaman damgası; null = süresiz. */
  readonly expiresAt: string | null;
}

export interface AuthorizationSubject {
  readonly userId: string;
  readonly isActive: boolean;
  readonly roles: readonly RoleGrant[];
  readonly overrides: readonly PermissionOverride[];
}

export interface EffectiveAuthorization {
  readonly userId: string;
  readonly isSuperAdmin: boolean;
  readonly permissions: ReadonlySet<PermissionKey>;
}

export function evaluateAuthorization(
  subject: AuthorizationSubject,
  now: Date,
): EffectiveAuthorization {
  if (!subject.isActive)
    return { userId: subject.userId, isSuperAdmin: false, permissions: new Set() };

  if (subject.roles.some((r) => r.grantsAll)) {
    return { userId: subject.userId, isSuperAdmin: true, permissions: new Set(PERMISSION_KEYS) };
  }

  const live = subject.overrides.filter(
    (o) => o.expiresAt === null || new Date(o.expiresAt).getTime() > now.getTime(),
  );
  const result = new Set<PermissionKey>();
  for (const role of subject.roles) {
    for (const p of role.permissions)
      if (PERMISSION_KEYS.has(p as PermissionKey)) result.add(p as PermissionKey);
  }
  for (const o of live) {
    if (o.effect === "grant" && PERMISSION_KEYS.has(o.permission as PermissionKey))
      result.add(o.permission as PermissionKey);
  }
  for (const o of live) {
    if (o.effect === "deny") result.delete(o.permission as PermissionKey);
  }
  return { userId: subject.userId, isSuperAdmin: false, permissions: result };
}

export function can(auth: EffectiveAuthorization, permission: PermissionKey): boolean {
  return auth.permissions.has(permission);
}

/** Birden fazla izinden HEPSİ gerekiyorsa. */
export function canAll(
  auth: EffectiveAuthorization,
  permissions: readonly PermissionKey[],
): boolean {
  return permissions.every((p) => auth.permissions.has(p));
}

/* ───────────── Yetki yükseltme engeli ─────────────
 * Kimse sahip olmadığı bir yetkiyi başkasına veremez. Kimse kendi yetkisini değiştiremez.
 * Aynı kurallar veritabanı trigger'larında da uygulanır (savunma derinliği).
 */

export type AuthzDenial =
  | "MISSING_PERMISSION"
  | "SELF_MODIFICATION"
  | "SUPER_ADMIN_ONLY"
  | "ESCALATION"
  | "PROTECTED_ROLE"
  | "DENY_ON_SUPER_ADMIN";

export type AuthzDecision =
  { readonly ok: true } | { readonly ok: false; readonly reason: AuthzDenial };

const allow: AuthzDecision = { ok: true };
const deny = (reason: AuthzDenial): AuthzDecision => ({ ok: false, reason });

/** Bir kullanıcıya rol atama veya kullanıcıdan rol kaldırma. */
export function canChangeUserRole(
  actor: EffectiveAuthorization,
  targetUserId: string,
  role: RoleGrant,
): AuthzDecision {
  if (!can(actor, "users.assign_roles")) return deny("MISSING_PERMISSION");
  if (actor.userId === targetUserId) return deny("SELF_MODIFICATION");
  if (role.grantsAll) return actor.isSuperAdmin ? allow : deny("SUPER_ADMIN_ONLY");
  return role.permissions.every((p) => actor.permissions.has(p as PermissionKey))
    ? allow
    : deny("ESCALATION");
}

/** Kullanıcıya özel ek izin veya kısıtlama tanımlama. */
export function canSetUserOverride(
  actor: EffectiveAuthorization,
  targetUserId: string,
  permission: PermissionKey,
  context: { readonly targetIsSuperAdmin: boolean; readonly effect: OverrideEffect },
): AuthzDecision {
  if (!can(actor, "users.manage_permissions")) return deny("MISSING_PERMISSION");
  if (actor.userId === targetUserId) return deny("SELF_MODIFICATION");
  if (context.effect === "deny" && context.targetIsSuperAdmin) return deny("DENY_ON_SUPER_ADMIN");
  return actor.permissions.has(permission) ? allow : deny("ESCALATION");
}

/** Rol oluşturma / rol izni ekleme-çıkarma. */
export function canEditRolePermission(
  actor: EffectiveAuthorization,
  role: RoleGrant,
  permission: PermissionKey,
): AuthzDecision {
  if (!can(actor, "roles.update")) return deny("MISSING_PERMISSION");
  if (role.grantsAll) return deny("PROTECTED_ROLE");
  return actor.permissions.has(permission) ? allow : deny("ESCALATION");
}

/**
 * Bir kullanıcı hesabı üzerinde yönetim işlemi (KRR-20).
 * - İşlem için ilgili izin gerekir.
 * - Kimse kendi hesabını pasife alamaz, silemez, e-postasını yönetimden değiştiremez,
 *   kendi kimlik bilgilerini yönetimden sıfırlayamaz (kendi şifresini "şifre değiştir" ile değiştirir).
 * - Super Admin hesabı üzerindeki bu işlemleri yalnız BAŞKA bir Super Admin yapabilir.
 * Aynı kurallar veritabanı trigger'ında da uygulanır.
 */
export type AccountAction =
  "update_profile" | "update_email" | "deactivate" | "delete" | "reset_credentials";

const ACCOUNT_PERMISSION: Record<AccountAction, PermissionKey> = {
  update_profile: "users.update",
  update_email: "users.update",
  deactivate: "users.deactivate",
  delete: "users.delete",
  reset_credentials: "users.reset_credentials",
};

export function canManageAccount(
  actor: EffectiveAuthorization,
  target: { readonly userId: string; readonly isSuperAdmin: boolean },
  action: AccountAction,
): AuthzDecision {
  if (!can(actor, ACCOUNT_PERMISSION[action])) return deny("MISSING_PERMISSION");
  if (actor.userId === target.userId) return deny("SELF_MODIFICATION");
  if (target.isSuperAdmin && !actor.isSuperAdmin) return deny("SUPER_ADMIN_ONLY");
  return allow;
}
