import { z } from "zod";

/** ADMIN: kullanıcı, rol ve izin yönetimi sözleşmesi. */
const permissionKey = z.string().regex(/^[a-z][a-z_]*\.[a-z][a-z_]*$/, "Geçersiz izin anahtarı");
const fullName = z.string().trim().min(1).max(120);
const email = z.email().max(254).trim().toLowerCase();

export const RoleRefSchema = z.object({ id: z.uuid(), key: z.string(), name: z.string() });

export const UserSummarySchema = z.object({
  id: z.uuid(),
  email: z.string(),
  fullName: z.string(),
  isActive: z.boolean(),
  isSuperAdmin: z.boolean(),
  totpEnabled: z.boolean(),
  invitationPending: z.boolean(),
  lastLoginAt: z.string().nullable(),
  roles: z.array(RoleRefSchema),
});
export type UserSummary = z.infer<typeof UserSummarySchema>;

export const PermissionOverrideSchema = z.object({
  permission: permissionKey,
  effect: z.enum(["grant", "deny"]),
  reason: z.string(),
  expiresAt: z.string().nullable(),
  grantedBy: z.string().nullable(),
});

export const UserDetailSchema = UserSummarySchema.extend({
  overrides: z.array(PermissionOverrideSchema),
  /** Etkin izinler (rol + ek izin − kısıtlama). */
  effectivePermissions: z.array(z.string()),
  createdAt: z.string(),
});
export type UserDetail = z.infer<typeof UserDetailSchema>;

/** Davet: bağlantı yalnız bu yanıtta görünür (veritabanında hash'i durur). `emailed`: e-posta da kuyruğa yazıldı mı. */
export const UserInviteSchema = z.object({
  link: z.string(),
  expiresAt: z.string(),
  emailed: z.boolean(),
});
export type UserInvite = z.infer<typeof UserInviteSchema>;
export type UserCreateResponse = UserDetail & { invite: UserInvite };

export const UserListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.enum(["active", "inactive", "all"]).default("active"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const UserCreateRequestSchema = z.object({
  email,
  fullName,
  roleIds: z.array(z.uuid()).max(20).default([]),
});
export const UserUpdateRequestSchema = z
  .object({ email: email.optional(), fullName: fullName.optional() })
  .refine((v) => v.email !== undefined || v.fullName !== undefined, "Değişiklik yok");

export const UserRolesRequestSchema = z.object({ roleIds: z.array(z.uuid()).max(20) });

export const OverrideRequestSchema = z.object({
  effect: z.enum(["grant", "deny"]),
  reason: z.string().trim().min(3).max(500),
  expiresAt: z.iso.datetime({ offset: true }).nullable().default(null),
});

export const PermissionSchema = z.object({
  key: z.string(),
  module: z.string(),
  action: z.string(),
  description: z.string(),
  critical: z.boolean(),
});

export const RoleSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  isSystem: z.boolean(),
  grantsAll: z.boolean(),
  permissions: z.array(z.string()),
  userCount: z.number().int(),
});
export type Role = z.infer<typeof RoleSchema>;

export const RoleCreateRequestSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{1,49}$/, "Küçük harf, rakam ve alt çizgi (2–50)"),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500).nullable().default(null),
  permissions: z.array(permissionKey).max(200).default([]),
});
export const RoleUpdateRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(500).nullable().optional(),
  })
  .refine((v) => v.name !== undefined || v.description !== undefined, "Değişiklik yok");
export const RolePermissionsRequestSchema = z.object({
  permissions: z.array(permissionKey).max(200),
});

export const AuditQuerySchema = z.object({
  /** İşlem öneki; virgülle birden çok ("user.,authz."). */
  action: z.string().max(200).optional(),
  /** Yalnız silme işlemleri. */
  deleted: z.enum(["1"]).optional(),
  /** Kaydın adında veya işlemi yapan kişide arar. */
  search: z.string().trim().max(100).optional(),
  actorId: z.uuid().optional(),
  entityType: z.string().max(50).optional(),
  entityId: z.string().max(100).optional(),
  before: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const AuditEventSchema = z.object({
  id: z.uuid(),
  createdAt: z.string(),
  actorId: z.string().nullable(),
  actorEmail: z.string().nullable(),
  action: z.string(),
  entityType: z.string().nullable(),
  entityId: z.string().nullable(),
  entityTitle: z.string().nullable(),
  changedFields: z.array(z.string()).nullable(),
  before: z.unknown(),
  after: z.unknown(),
  ip: z.string().nullable(),
});
