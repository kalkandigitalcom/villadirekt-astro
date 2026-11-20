import { auditEvents, users } from "@villa/db/schema";
import { eq } from "drizzle-orm";
import type { Context } from "hono";
import type { Database } from "@villa/db";
import type { AppEnv } from "./context.ts";
import type { Tx } from "./db.ts";

export interface AuditEntry {
  action: string;
  actorId?: string | null | undefined;
  entityType?: string | undefined;
  entityId?: string | undefined;
  entityTitle?: string | null | undefined;
  before?: unknown;
  after?: unknown;
}

/**
 * Uygulama olaylarını denetim kaydına yazar (giriş, çıkış, 2FA, şifre, oturum işlemleri).
 * Yetki ve hesap tablolarındaki değişiklikleri veritabanı trigger'ları zaten kaydeder.
 * Hiçbir kayıtta şifre, token veya 2FA secret'ı bulunmaz.
 */
export async function audit(executor: Database | Tx, c: Context<AppEnv>, entry: AuditEntry) {
  const actorId = entry.actorId ?? null;
  let actorEmail: string | null = null;
  if (actorId) {
    const [row] = await executor
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, actorId));
    actorEmail = row?.email ?? null;
  }
  await executor.insert(auditEvents).values({
    actorId,
    actorEmail,
    action: entry.action,
    entityType: entry.entityType ?? null,
    entityId: entry.entityId ?? null,
    entityTitle: entry.entityTitle ?? null,
    before: entry.before ?? null,
    after: entry.after ?? null,
    ip: c.get("ip"),
    userAgent: c.req.header("user-agent")?.slice(0, 300) ?? null,
    route: `${c.req.method} ${c.req.routePath}`,
  });
}
