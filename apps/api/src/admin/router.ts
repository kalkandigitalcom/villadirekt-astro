import type { PermissionKey } from "@villa/domain";
import { Hono, type Handler, type MiddlewareHandler } from "hono";
import { requireSession } from "../auth/sessions.ts";
import type { AppEnv } from "../http/context.ts";
import { AppError } from "../http/errors.ts";

/**
 * ADMIN ROTA KAYDI — varsayılan ret.
 *
 * Her admin uç noktası bu kayıt üzerinden tanımlanır ve erişim türünü AÇIKÇA bildirir:
 *   public      → anonim (giriş, şifre sıfırlama, davet kabulü)
 *   session     → yalnız oturum (kendi profili, kendi şifresi)
 *   permission  → oturum + belirtilen izin
 *   anyOf       → oturum + izinlerden en az biri
 *   superAdmin  → oturum + Super Admin (izinle verilemez)
 * Rota tarama testi, uygulamadaki her /admin/v1 rotasının bu kayıtta olduğunu doğrular:
 * izin bildirmeden eklenen bir rota testi kırar.
 */
export type Access =
  | { kind: "public" }
  | { kind: "session" }
  | { kind: "superAdmin" }
  | { kind: "permission"; permission: PermissionKey }
  | { kind: "anyOf"; permissions: readonly PermissionKey[] };

export const access = {
  public: { kind: "public" } as Access,
  session: { kind: "session" } as Access,
  superAdmin: { kind: "superAdmin" } as Access,
  permission: (permission: PermissionKey): Access => ({ kind: "permission", permission }),
  anyOf: (...permissions: PermissionKey[]): Access => ({ kind: "anyOf", permissions }),
};

export interface RouteSpec {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  access: Access;
}

const forbidden = () => new AppError("FORBIDDEN", "Bu işlem için yetkiniz yok.");

function guard(spec: Access): MiddlewareHandler<AppEnv>[] {
  if (spec.kind === "public") return [];
  const check: MiddlewareHandler<AppEnv> = async (c, next) => {
    const { authz } = c.get("auth");
    if (spec.kind === "superAdmin" && !authz.isSuperAdmin) throw forbidden();
    if (spec.kind === "permission" && !authz.permissions.has(spec.permission)) throw forbidden();
    if (spec.kind === "anyOf" && !spec.permissions.some((p) => authz.permissions.has(p)))
      throw forbidden();
    await next();
  };
  return [requireSession, check];
}

export class AdminRouter {
  readonly app = new Hono<AppEnv>();
  readonly specs: RouteSpec[] = [];
  constructor(readonly prefix: string) {}

  on(method: RouteSpec["method"], path: string, accessSpec: Access, handler: Handler<AppEnv>) {
    this.specs.push({
      method,
      path: `${this.prefix}${path === "/" ? "" : path}`,
      access: accessSpec,
    });
    this.app.on([method], [path], ...guard(accessSpec), handler);
    return this;
  }
}
