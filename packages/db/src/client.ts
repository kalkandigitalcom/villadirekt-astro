import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema/index.ts";

export type Schema = typeof schema;
export type Database = PostgresJsDatabase<Schema> & { $client: postgres.Sql };

export interface DatabaseOptions {
  url: string;
  /** Havuzdaki en fazla bağlantı. */
  maxConnections?: number;
  /** Boşta kalan bağlantının kapanma süresi (sn). */
  idleTimeoutSeconds?: number;
  /** Bağlantı açma zaman aşımı (sn). */
  connectTimeoutSeconds?: number;
  /** Uygulama adı — pg_stat_activity'de sorguların kaynağını gösterir. */
  applicationName?: string;
}

export interface DatabaseHandle {
  db: Database;
  /** Basit sağlık kontrolü: veritabanı yanıt veriyor mu? */
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

/**
 * Veritabanı bağlantısını kurar. Global tekil (singleton) YOKTUR: bağlantıyı
 * uygulamanın giriş noktası oluşturur ve ihtiyacı olana parametre olarak verir.
 * Bu, testlerde gerçek ya da geçici veritabanı kullanmayı kolaylaştırır.
 */
export function createDatabase(options: DatabaseOptions): DatabaseHandle {
  const client = postgres(options.url, {
    max: options.maxConnections ?? 10,
    idle_timeout: options.idleTimeoutSeconds ?? 30,
    connect_timeout: options.connectTimeoutSeconds ?? 10,
    connection: { application_name: options.applicationName ?? "villa" },
    // Tarih kolonlarını JS Date'e ÇEVİRME: "YYYY-MM-DD" metin olarak kalsın.
    // Takvim günlerini saat dilimine bağlı Date nesnesine çevirmek eski
    // sistemdeki gün kayması hatalarının ana kaynağıydı.
    types: {
      date: {
        to: 1082,
        from: [1082],
        serialize: (value: string) => value,
        parse: (value: string) => value,
      },
    },
  });

  const db = drizzle(client, { schema, casing: "snake_case" });

  return {
    db,
    async ping() {
      try {
        await client`select 1`;
        return true;
      } catch {
        return false;
      }
    },
    close: () => client.end({ timeout: 5 }),
  };
}
