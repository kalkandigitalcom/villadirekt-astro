import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context, MiddlewareHandler } from "hono";
import { isIP } from "node:net";
import type { AdminServices, AppEnv } from "./context.ts";

/**
 * İstemci IP'si. Proxy arkasında yalnız proxy'nin yazdığı `X-Real-IP` güvenilir kabul edilir
 * (istemcinin gönderdiği `X-Forwarded-For` taklit edilebilir). Proxy yoksa soket adresi.
 */
export function clientIp(c: Context, trustProxy: boolean): string | null {
  if (trustProxy) {
    const header = c.req.header("x-real-ip")?.trim();
    return header && isIP(header) ? header : null;
  }
  try {
    return getConnInfo(c).remote.address ?? null;
  } catch {
    return null;
  }
}

export function attachServices(services: AdminServices): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    c.set("services", services);
    c.set("ip", clientIp(c, services.trustProxy));
    c.header("Cache-Control", "no-store");
    await next();
  };
}
