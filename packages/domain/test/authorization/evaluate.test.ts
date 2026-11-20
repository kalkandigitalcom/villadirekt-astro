import { describe, expect, it } from "vitest";
import {
  DEFAULT_ROLES,
  PERMISSIONS,
  PERMISSION_KEY_PATTERN,
  can,
  canChangeUserRole,
  canEditRolePermission,
  canManageAccount,
  canSetUserOverride,
  evaluateAuthorization,
  isPermissionKey,
  type AuthorizationSubject,
  type RoleGrant,
} from "../../src/authorization/index.ts";

const now = new Date("2026-11-20T10:00:00Z");
const role = (key: string): RoleGrant => {
  const r = DEFAULT_ROLES.find((x) => x.key === key)!;
  return { key: r.key, grantsAll: r.grantsAll, permissions: r.permissions };
};
const subject = (over: Partial<AuthorizationSubject> = {}): AuthorizationSubject => ({
  userId: "u1",
  isActive: true,
  roles: [],
  overrides: [],
  ...over,
});
const authOf = (s: Partial<AuthorizationSubject>) => evaluateAuthorization(subject(s), now);

describe("izin kataloğu", () => {
  it("her anahtar modül.işlem biçiminde ve benzersiz", () => {
    const keys = PERMISSIONS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(k).toMatch(PERMISSION_KEY_PATTERN);
  });

  it("kullanıcının örnek verdiği izinlerin hepsi katalogda", () => {
    for (const k of [
      "villas.view",
      "villas.create",
      "villas.update",
      "villas.delete",
      "reservations.view",
      "reservations.create",
      "reservations.update",
      "reservations.cancel",
      "prices.view",
      "prices.create",
      "prices.update",
      "prices.delete",
      "users.view",
      "users.assign_roles",
      "settings.update",
      "reports.view",
    ]) {
      expect(isPermissionKey(k)).toBe(true);
    }
    expect(isPermissionKey("villas.fly")).toBe(false);
  });

  it("başlangıç rolleri: 6 rol, yalnız Super Admin tüm izinli; rol izinleri katalogda", () => {
    expect(DEFAULT_ROLES.map((r) => r.key)).toEqual([
      "super_admin",
      "admin",
      "editor",
      "reservation_manager",
      "finance",
      "viewer",
    ]);
    expect(DEFAULT_ROLES.filter((r) => r.grantsAll).map((r) => r.key)).toEqual(["super_admin"]);
    for (const r of DEFAULT_ROLES)
      for (const p of r.permissions) expect(isPermissionKey(p)).toBe(true);
  });

  it("yönetim izinleri ayrıştırılmıştır: 'manage' adlı toplu izin yoktur", () => {
    expect(PERMISSIONS.filter((p) => p.action === "manage")).toEqual([]);
  });
});

/** Onaylanan rol matrisi kararları (KRR-16, 2026-11-20). */
describe("başlangıç rol matrisi kararları", () => {
  const as = (key: string) => authOf({ roles: [role(key)] });

  it("Admin rol oluşturamaz/düzenleyemez/silemez, rolleri görebilir; geri kalan her şey var", () => {
    const admin = as("admin");
    for (const p of ["roles.create", "roles.update", "roles.delete"] as const)
      expect(can(admin, p)).toBe(false);
    expect(can(admin, "roles.view")).toBe(true);
    expect(admin.permissions.size).toBe(PERMISSIONS.length - 3);
  });

  it("Editör hazırlar; yayınlayamaz ve silemez", () => {
    const editor = as("editor");
    for (const p of ["villas.create", "villas.update", "regions.create", "content.update"] as const)
      expect(can(editor, p)).toBe(true);
    for (const p of ["villas.publish", "content.publish", "reviews.approve"] as const)
      expect(can(editor, p)).toBe(false);
    expect(editor.permissions.size).toBeGreaterThan(0);
    expect([...editor.permissions].filter((p) => p.endsWith(".delete"))).toEqual([]);
  });

  it("ödemeyi yalnız Finans ve Admin onaylar; Rezervasyon Yöneticisi ödeme durumunu görür", () => {
    expect(can(as("finance"), "reservations.confirm_payment")).toBe(true);
    expect(can(as("admin"), "reservations.confirm_payment")).toBe(true);
    const rm = as("reservation_manager");
    expect(can(rm, "reservations.confirm_payment")).toBe(false);
    expect(can(rm, "reservations.view")).toBe(true);
    expect(can(rm, "payments.view")).toBe(true);
    for (const k of ["editor", "viewer"])
      expect(can(as(k), "reservations.confirm_payment")).toBe(false);
  });

  it("Görüntüleyici yalnız operasyonel ekranları görür", () => {
    const viewer = as("viewer");
    expect([...viewer.permissions].every((p) => p.endsWith(".view"))).toBe(true);
    for (const p of [
      "finance.view",
      "reports.view",
      "payments.view",
      "users.view",
      "roles.view",
      "settings.view",
      "integrations.view",
      "system.view",
      "audit.view",
      "owners.view",
      "guests.view_pii",
    ] as const)
      expect(can(viewer, p)).toBe(false);
  });

  it("kritik izinlerin hiçbiri Görüntüleyici ve Editör'de yok", () => {
    const critical = PERMISSIONS.filter((p) => p.critical).map((p) => p.key);
    for (const k of ["viewer", "editor"]) expect(critical.filter((p) => can(as(k), p))).toEqual([]);
  });
});

describe("etkin izin hesabı", () => {
  it("varsayılan: hiçbir izin yok", () => {
    expect(authOf({}).permissions.size).toBe(0);
  });

  it("birden fazla rolün izinleri birleşir", () => {
    const a = authOf({ roles: [role("editor"), role("finance")] });
    expect(can(a, "content.update")).toBe(true);
    expect(can(a, "finance.view")).toBe(true);
    expect(can(a, "users.assign_roles")).toBe(false);
  });

  it("kullanıcıya özel ek izin eklenir; kısıtlama her zaman kazanır", () => {
    const a = authOf({
      roles: [role("editor")],
      overrides: [
        { permission: "reports.view", effect: "grant", expiresAt: null },
        { permission: "villas.update", effect: "deny", expiresAt: null },
        { permission: "finance.view", effect: "grant", expiresAt: null },
        { permission: "finance.view", effect: "deny", expiresAt: null },
      ],
    });
    expect(can(a, "reports.view")).toBe(true);
    expect(can(a, "villas.update")).toBe(false);
    expect(can(a, "finance.view")).toBe(false);
  });

  it("süresi dolmuş ek izin/kısıtlama dikkate alınmaz", () => {
    const a = authOf({
      roles: [role("editor")],
      overrides: [
        { permission: "reports.view", effect: "grant", expiresAt: "2026-11-19T00:00:00Z" },
        { permission: "villas.update", effect: "deny", expiresAt: "2026-11-19T00:00:00Z" },
        { permission: "finance.view", effect: "grant", expiresAt: "2026-12-01T00:00:00Z" },
      ],
    });
    expect(can(a, "reports.view")).toBe(false);
    expect(can(a, "villas.update")).toBe(true);
    expect(can(a, "finance.view")).toBe(true);
  });

  it("pasif kullanıcının hiçbir izni yok (Super Admin olsa bile)", () => {
    const a = authOf({ isActive: false, roles: [role("super_admin")] });
    expect(a.permissions.size).toBe(0);
    expect(a.isSuperAdmin).toBe(false);
  });

  it("Super Admin tüm izinlere sahip; kısıtlama uygulanmaz", () => {
    const a = authOf({
      roles: [role("super_admin")],
      overrides: [{ permission: "roles.update", effect: "deny", expiresAt: null }],
    });
    expect(a.isSuperAdmin).toBe(true);
    expect(a.permissions.size).toBe(PERMISSIONS.length);
  });

  it("katalogda olmayan izin hiçbir yoldan kazanılamaz", () => {
    const a = authOf({
      roles: [{ key: "x", grantsAll: false, permissions: ["villas.fly"] }],
      overrides: [{ permission: "admin.everything", effect: "grant", expiresAt: null }],
    });
    expect(a.permissions.size).toBe(0);
  });
});

describe("yetki yükseltme engeli", () => {
  const superAdmin = authOf({ userId: "s", roles: [role("super_admin")] });
  const admin = authOf({ userId: "a", roles: [role("admin")] });
  const editor = authOf({ userId: "e", roles: [role("editor")] });

  it("rol atamak için users.assign_roles gerekir", () => {
    expect(canChangeUserRole(editor, "t", role("viewer"))).toEqual({
      ok: false,
      reason: "MISSING_PERMISSION",
    });
  });

  it("kimse kendi rolünü değiştiremez", () => {
    expect(canChangeUserRole(admin, "a", role("viewer"))).toEqual({
      ok: false,
      reason: "SELF_MODIFICATION",
    });
  });

  it("Super Admin rolünü yalnız Super Admin atayabilir", () => {
    expect(canChangeUserRole(admin, "t", role("super_admin"))).toEqual({
      ok: false,
      reason: "SUPER_ADMIN_ONLY",
    });
    expect(canChangeUserRole(superAdmin, "t", role("super_admin"))).toEqual({ ok: true });
  });

  it("sahip olmadığın izni içeren rolü atayamazsın", () => {
    const custom: RoleGrant = { key: "c", grantsAll: false, permissions: ["roles.update"] };
    expect(canChangeUserRole(admin, "t", custom)).toEqual({ ok: false, reason: "ESCALATION" });
    expect(canChangeUserRole(admin, "t", role("editor"))).toEqual({ ok: true });
  });

  it("ek izin yalnız sahip olunan izinden verilebilir; Super Admin'e kısıtlama konamaz", () => {
    expect(
      canSetUserOverride(admin, "t", "roles.update", {
        targetIsSuperAdmin: false,
        effect: "grant",
      }),
    ).toEqual({
      ok: false,
      reason: "ESCALATION",
    });
    expect(
      canSetUserOverride(admin, "t", "reports.view", {
        targetIsSuperAdmin: false,
        effect: "grant",
      }),
    ).toEqual({ ok: true });
    expect(
      canSetUserOverride(superAdmin, "t", "villas.view", {
        targetIsSuperAdmin: true,
        effect: "deny",
      }),
    ).toEqual({
      ok: false,
      reason: "DENY_ON_SUPER_ADMIN",
    });
    expect(
      canSetUserOverride(admin, "a", "reports.view", {
        targetIsSuperAdmin: false,
        effect: "grant",
      }),
    ).toEqual({
      ok: false,
      reason: "SELF_MODIFICATION",
    });
  });

  it("rol izni düzenleme: roles.update gerekir; Super Admin rolü korunur; sahip olunmayan izin eklenemez", () => {
    expect(canEditRolePermission(admin, role("editor"), "reports.view")).toEqual({
      ok: false,
      reason: "MISSING_PERMISSION",
    });
    expect(canEditRolePermission(superAdmin, role("super_admin"), "reports.view")).toEqual({
      ok: false,
      reason: "PROTECTED_ROLE",
    });
    expect(canEditRolePermission(superAdmin, role("editor"), "reports.view")).toEqual({ ok: true });
    const roleManager = authOf({
      userId: "r",
      roles: [{ key: "rm", grantsAll: false, permissions: ["roles.update"] }],
    });
    expect(canEditRolePermission(roleManager, role("editor"), "settings.update")).toEqual({
      ok: false,
      reason: "ESCALATION",
    });
  });
});

describe("hesap yönetimi ve Super Admin hesabı koruması (KRR-20)", () => {
  const superAdmin = authOf({ userId: "s", roles: [role("super_admin")] });
  const admin = authOf({ userId: "a", roles: [role("admin")] });
  const editor = authOf({ userId: "e", roles: [role("editor")] });
  const plainTarget = { userId: "t", isSuperAdmin: false };
  const saTarget = { userId: "s2", isSuperAdmin: true };
  const actions = ["update_email", "deactivate", "delete", "reset_credentials"] as const;

  it("Admin normal kullanıcıyı yönetebilir; izni olmayan yönetemez", () => {
    for (const a of actions) {
      expect(canManageAccount(admin, plainTarget, a)).toEqual({ ok: true });
      expect(canManageAccount(editor, plainTarget, a)).toEqual({
        ok: false,
        reason: "MISSING_PERMISSION",
      });
    }
  });

  it("Super Admin hesabını yalnız başka bir Super Admin yönetebilir", () => {
    for (const a of actions) {
      expect(canManageAccount(admin, saTarget, a)).toEqual({
        ok: false,
        reason: "SUPER_ADMIN_ONLY",
      });
      expect(canManageAccount(superAdmin, saTarget, a)).toEqual({ ok: true });
    }
  });

  it("kimse kendi hesabını yönetimden pasife alamaz, silemez, sıfırlayamaz", () => {
    for (const a of actions) {
      expect(canManageAccount(superAdmin, { userId: "s", isSuperAdmin: true }, a)).toEqual({
        ok: false,
        reason: "SELF_MODIFICATION",
      });
    }
  });
});
