import { createDatabase, runMigrations, type DatabaseHandle } from "@villa/db";
import { mailOutbox, roles, userRoles, users } from "@villa/db/schema";
import { desc, eq, sql } from "drizzle-orm";
import { Redis } from "ioredis";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { createApp, type App } from "../../src/app.ts";
import { createSuperAdmin } from "../../src/cli.ts";
import type { AdminServices } from "../../src/http/context.ts";
import { DataCipher } from "../../src/security/crypto.ts";
import { MemoryTransport } from "../../src/mail/transport.ts";
import { fakeHttp } from "../support/fake-http.ts";
import { MemoryStorage } from "../../src/storage/memory.ts";
import type { ObjectStorage } from "../../src/storage/storage.ts";
import { base32Decode, hotp, totpStep } from "../../src/security/totp.ts";

export const TEST_DATABASE_URL = process.env["TEST_DATABASE_URL"];
export const TEST_REDIS_URL = process.env["TEST_REDIS_URL"];
export const hasInfra = Boolean(TEST_DATABASE_URL && TEST_REDIS_URL);

export const ORIGIN = "https://admin.test.local";
export const PASSWORD = "Çok-güçlü-bir-şifre-2026";

/** Testin kontrol ettiği saat: oturum süreleri ve TOTP adımları zamanı ilerleterek denenir. */
export class Clock {
  constructor(public ms = Date.now()) {}
  now = () => new Date(this.ms);
  advance(ms: number) {
    this.ms += ms;
  }
}

export interface TestEnv {
  app: App;
  /** Sahte dış istek yanıtları (URL önekine göre); `http.calls` yapılan istekleri tutar. */
  routes: Parameters<typeof fakeHttp>[0];
  http: ReturnType<typeof fakeHttp>;
  mailer: MemoryTransport;
  storage: MemoryStorage;
  services: AdminServices;
  clock: Clock;
  database: DatabaseHandle;
  roleIds: Record<string, string>;
  close(): Promise<void>;
}

/** Her test dosyası: migration'ları uygulanmış boş veritabanı + izole Redis anahtar alanı. */
export async function createTestEnv(options: { storage?: ObjectStorage } = {}): Promise<TestEnv> {
  const name = `villa_api_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const admin = postgres(TEST_DATABASE_URL!, { max: 1, onnotice: () => undefined });
  await admin.unsafe(`CREATE DATABASE ${name}`);
  const url = new URL(TEST_DATABASE_URL!);
  url.pathname = `/${name}`;
  await runMigrations(url.toString());
  const database = createDatabase({ url: url.toString(), maxConnections: 5 });
  const redis = new Redis(TEST_REDIS_URL!, { keyPrefix: `${name}:`, lazyConnect: false });
  const clock = new Clock();
  // Varsayılan bellek deposu; yerel dosya deposu testleri kendi deposunu verir (o testlerde `env.storage`
  // bellek deposu yardımcıları kullanılmaz).
  const storage = (options.storage ?? new MemoryStorage()) as MemoryStorage;
  const routes: Parameters<typeof fakeHttp>[0] = {};
  const http = fakeHttp(routes);
  const mailer = new MemoryTransport();
  const services: AdminServices = {
    storage,
    db: database.db,
    redis,
    cipher: new DataCipher(Buffer.alloc(32, 9)),
    adminOrigin: ORIGIN,
    trustProxy: true,
    totpIssuer: "Villa Test",
    now: clock.now,
    http,
    mailer,
    integrations: {
      publicSiteOrigin: "https://site.test.local",
      publicApiOrigin: "https://api.test.local",
      mail: {
        from: "rezervasyon@site.test.local",
        fromName: "Test Villa",
        adminNotifyTo: ["ops@example.com"],
      },
    },
  };
  const app = createApp({ version: "test", healthChecks: {}, admin: services });
  const roleIds: Record<string, string> = {};
  for (const r of await database.db.select({ id: roles.id, key: roles.key }).from(roles))
    roleIds[r.key] = r.id;
  return {
    app,
    routes,
    http,
    mailer,
    storage,
    services,
    clock,
    database,
    roleIds,
    async close() {
      const keys = await redis.keys("*");
      if (keys.length > 0) await redis.del(...keys.map((k) => k.slice(name.length + 1)));
      redis.disconnect();
      await database.close();
      await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.end({ timeout: 5 });
    },
  };
}

/** Basit çerez kavanozu: tarayıcı gibi `Set-Cookie`'leri saklar ve geri gönderir. */
export class Client {
  cookies = new Map<string, string>();
  constructor(
    readonly env: TestEnv,
    readonly ip = `10.0.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`,
  ) {}

  async request(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    const h: Record<string, string> = {
      "x-real-ip": this.ip,
      "user-agent": "vitest",
      ...(method !== "GET" ? { origin: ORIGIN } : {}),
      ...headers,
    };
    if (this.cookies.size > 0)
      h["cookie"] = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    if (body !== undefined) h["content-type"] = "application/json";
    const res = await this.env.app.request(`/admin/v1${path}`, {
      method,
      headers: h,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(";");
      const [k, v] = pair!.split("=") as [string, string];
      if (/max-age=0/i.test(line) || v === "") this.cookies.delete(k);
      else this.cookies.set(k, v);
    }
    return res;
  }
  get = (path: string) => this.request("GET", path);
  post = (path: string, body?: unknown, headers?: Record<string, string>) =>
    this.request("POST", path, body ?? {}, headers);
  put = (path: string, body: unknown) => this.request("PUT", path, body);
  patch = (path: string, body: unknown) => this.request("PATCH", path, body);
  delete = (path: string) => this.request("DELETE", path);
}

/** Davet bağlantısındaki token'ı outbox'tan okur (gerçekte e-postayla gider). */
export async function lastMailLink(env: TestEnv, to: string): Promise<string> {
  const [mail] = await env.database.db
    .select({ payload: mailOutbox.payload })
    .from(mailOutbox)
    .where(eq(mailOutbox.toEmail, to))
    .orderBy(desc(mailOutbox.createdAt))
    .limit(1);
  const link = (mail?.payload as { link?: string } | undefined)?.link;
  if (!link) throw new Error(`${to} için bağlantı yok`);
  return link.split("#")[1]!;
}

export function totpFor(secretBase32: string, env: TestEnv, offsetSteps = 0): string {
  return hotp(base32Decode(secretBase32), totpStep(env.clock.ms) + offsetSteps);
}

export interface LoggedIn {
  client: Client;
  userId: string;
  email: string;
  secret: string;
  recoveryCodes: string[];
}

/** Şifre belirlenmiş, 2FA kurulmuş, oturum açmış kullanıcı (davet → kabul → giriş → 2FA kurulumu). */
export async function onboard(
  env: TestEnv,
  client: Client,
  email: string,
  token: string,
): Promise<LoggedIn> {
  let res = await client.post("/auth/invite/accept", { token, newPassword: PASSWORD });
  if (res.status !== 204) throw new Error(`davet kabulü: ${res.status} ${await res.text()}`);
  res = await client.post("/auth/login", { email, password: PASSWORD });
  if (res.status !== 200) throw new Error(`giriş: ${res.status} ${await res.text()}`);
  res = await client.post("/auth/totp/setup");
  const { secret } = (await res.json()) as { secret: string };
  res = await client.post("/auth/totp/enable", { code: totpFor(secret, env) });
  if (res.status !== 200) throw new Error(`2FA: ${res.status} ${await res.text()}`);
  const body = (await res.json()) as { me: { user: { id: string } }; recoveryCodes: string[] };
  // Aynı TOTP adımı tekrar kullanılamaz: sonraki girişler için saati bir adım ilerlet.
  env.clock.advance(30_000);
  return { client, userId: body.me.user.id, email, secret, recoveryCodes: body.recoveryCodes };
}

export async function bootstrapSuperAdmin(
  env: TestEnv,
  email = "root@example.com",
): Promise<LoggedIn> {
  const { link } = await createSuperAdmin(env.database.db, {
    email,
    fullName: "Kök Yönetici",
    adminOrigin: ORIGIN,
    now: env.clock.now(),
  });
  return onboard(env, new Client(env), email, link.split("#")[1]!);
}

/** Yönetici panelden kullanıcı davet eder; kullanıcı daveti kabul edip 2FA kurar. */
export async function inviteUser(
  env: TestEnv,
  inviter: Client,
  email: string,
  roleKeys: string[],
): Promise<LoggedIn> {
  const res = await inviter.post("/users", {
    email,
    fullName: email.split("@")[0],
    roleIds: roleKeys.map((k) => env.roleIds[k]),
  });
  if (res.status !== 201) throw new Error(`davet: ${res.status} ${await res.text()}`);
  return onboard(env, new Client(env), email, await lastMailLink(env, email));
}

export async function userIdOf(env: TestEnv, email: string) {
  const [u] = await env.database.db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email));
  return u!.id;
}

export async function rolesOf(env: TestEnv, userId: string) {
  return env.database.db
    .select({ key: roles.key })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(eq(userRoles.userId, userId));
}

export async function auditActions(env: TestEnv, prefix: string) {
  const rows = await env.database.db.execute(
    sql`SELECT action, actor_id, entity_id FROM audit_events WHERE action LIKE ${`${prefix}%`} ORDER BY created_at`,
  );
  return rows as unknown as { action: string; actor_id: string | null; entity_id: string | null }[];
}

/** Oturum düşmüşse (testte saat ilerletildi) yeniden giriş yapar. */
export async function ensureSession(env: TestEnv, user: LoggedIn): Promise<void> {
  if ((await user.client.get("/me")).status === 200) return;
  env.clock.advance(30_000);
  let res = await user.client.post("/auth/login", { email: user.email, password: PASSWORD });
  if (res.status !== 200) throw new Error(`yeniden giriş: ${res.status} ${await res.text()}`);
  res = await user.client.post("/auth/totp/verify", { code: totpFor(user.secret, env) });
  if (res.status !== 200) throw new Error(`yeniden 2FA: ${res.status} ${await res.text()}`);
  env.clock.advance(30_000);
}
