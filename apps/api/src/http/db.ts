import type { Database } from "@villa/db";
import { sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";

export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * Yazma işlemleri bu transaction içinde yapılır: işlemi yapan kullanıcı veritabanına bildirilir.
 * Veritabanı yetki/hesap kurallarını, durum geçmişini ve denetim kaydını bu bilgiyle uygular.
 */
export function withActor<T>(
  db: Database,
  actorId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.actor_id', ${actorId}, true)`);
    return fn(tx);
  });
}

/** Tek satır bekleyen sorgu (INSERT … RETURNING, birincil anahtarla okuma); yoksa programlama hatasıdır. */
export function single<T>(rows: readonly T[]): T {
  const [row] = rows;
  if (row === undefined) throw new Error("Beklenen satır dönmedi");
  return row;
}

/** PostgreSQL hata kodu (Drizzle hatayı `cause` içine sarar). */
export function pgError(
  err: unknown,
): { code: string; message: string; constraint: string | null } | null {
  for (let e: unknown = err, i = 0; e && i < 4; e = (e as { cause?: unknown }).cause, i++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) {
      const constraint = (e as { constraint_name?: unknown }).constraint_name;
      return {
        code,
        message: String((e as { message?: unknown }).message ?? ""),
        constraint: typeof constraint === "string" ? constraint : null,
      };
    }
  }
  return null;
}

/**
 * Select alanındaki ALT SORGUDA dıştaki tablonun sütunu ("villas"."id"). Drizzle, tek tablolu select'te alanlardaki
 * sütunları öneksiz yazar; `${villas.id}` alt sorguda "id" olur ve içteki tablonun aynı adlı sütununa bağlanır:
 * hata vermeden yanlış satır gelir. Drizzle iç içe `sql` parçasına dokunmadığı için sütunu sarmak öneki korur. Join'li sorguda ve WHERE içinde gerekmez, zararı da yoktur.
 */
export const outer = (column: PgColumn): SQL => sql`${column}`;
