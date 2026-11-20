/**
 * E2E (Playwright) TOHUM VERİSİ — yalnız yerel test veritabanı için.
 *
 *   tsx scripts/e2e-seed.ts db     → E2E veritabanını sıfırdan kurar (DROP/CREATE + migration) ve Super Admin davetini üretir.
 *   tsx scripts/e2e-seed.ts http   → Çalışan API'ye gerçek HTTP ile: davet kabulü, 2FA, kullanıcı/rol, villa, rezervasyon.
 *
 * Durum (test kullanıcılarının TOTP sırları) `E2E_STATE` dosyasına (/tmp altı) yazılır; depo içine yazılmaz.
 * Bu sırlar yalnız tek kullanımlık test veritabanına aittir. Eski sistemin verisi/bağlantısı kullanılmaz.
 */
import { createDatabase, runMigrations } from "@villa/db";
import { mailOutbox, roles, villas } from "@villa/db/schema";
import { desc, eq } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import postgres from "postgres";
import { createSuperAdmin } from "../src/cli.ts";
import { saveBody } from "../test/admin/fixtures.ts";
import { base32Decode, hotp, totpStep } from "../src/security/totp.ts";

const DB_URL = must("E2E_DATABASE_URL");
const API = process.env["E2E_API"] ?? "http://127.0.0.1:4100";
const ORIGIN = must("ADMIN_ORIGIN");
const STATE = process.env["E2E_STATE"] ?? "/tmp/villa-e2e/state.json";
/** Her `db` adımında rastgele üretilir; yalnız /tmp altındaki durum dosyasında (0600) durur. */
const newPassword = () => `${randomBytes(18).toString("base64url")}-Aa1!`;

const fragment = (link: string) => {
  const token = link.split("#")[1];
  if (!token) throw new Error("Bağlantıda token yok");
  return token;
};

function must(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} gerekli`);
  return v;
}

interface User {
  email: string;
  secret: string;
  /** En son kullanılan TOTP adımı (tekrar oynatma koruması nedeniyle sonraki giriş daha büyük adım kullanmalı). */
  lastStep: number;
}
interface State {
  privatePath?: string;
  sharedListPath?: string;
  reservationCheckUrl?: string;
  password: string;
  superAdmin: User;
  viewer: User;
  reservationManager: User;
  villaId: string;
  reservationId: string;
  inviteToken?: string;
}
const readState = (): State => JSON.parse(readFileSync(STATE, "utf8")) as State;
const writeState = (s: Partial<State>) => {
  mkdirSync(dirname(STATE), { recursive: true });
  writeFileSync(STATE, JSON.stringify(s, null, 2), { mode: 0o600 });
};

async function seedDb() {
  const url = new URL(DB_URL);
  const name = url.pathname.slice(1);
  if (!/^villa_e2e\w*$/.test(name))
    throw new Error("Güvenlik: yalnız villa_e2e* veritabanı sıfırlanabilir.");
  const adminUrl = new URL(DB_URL);
  adminUrl.pathname = "/postgres";
  const admin = postgres(adminUrl.toString(), { max: 1, onnotice: () => undefined });
  await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.unsafe(`CREATE DATABASE ${name}`);
  await admin.end();
  await runMigrations(DB_URL);
  const database = createDatabase({ url: DB_URL, maxConnections: 1 });
  const { link } = await createSuperAdmin(database.db, {
    email: "root@e2e.test",
    fullName: "E2E Yönetici",
    adminOrigin: ORIGIN,
    now: new Date(),
  });
  await database.close();
  writeState({ password: newPassword(), inviteToken: fragment(link) });
}

class Client {
  jar = new Map<string, string>();
  get cookie() {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
  }
  async req(method: string, path: string, body?: unknown) {
    const res = await fetch(`${API}/admin/v1${path}`, {
      method,
      headers: {
        origin: ORIGIN,
        "content-type": "application/json",
        ...(this.cookie ? { cookie: this.cookie } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const set = res.headers.getSetCookie();
    for (const c of set) {
      const pair = c.split(";")[0] ?? "";
      const i = pair.indexOf("=");
      const [k, v] = [pair.slice(0, i), pair.slice(i + 1)];
      if (!v || /max-age=0|expires=thu, 01 jan 1970/i.test(c)) this.jar.delete(k);
      else this.jar.set(k, v);
    }
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text}`);
    return text ? (JSON.parse(text) as Record<string, unknown>) : {};
  }
}

const nextCode = (secret: string, after: number) => {
  const step = Math.max(totpStep(Date.now()), after + 1);
  return { code: hotp(base32Decode(secret), step), step };
};

async function onboard(
  email: string,
  token: string,
  password: string,
): Promise<{ client: Client; user: User }> {
  const client = new Client();
  await client.req("POST", "/auth/invite/accept", { token, newPassword: password });
  await client.req("POST", "/auth/login", { email, password });
  const { secret } = (await client.req("POST", "/auth/totp/setup")) as { secret: string };
  const { code, step } = nextCode(secret, -1);
  await client.req("POST", "/auth/totp/enable", { code });
  return { client, user: { email, secret, lastStep: step } };
}

async function inviteToken(db: ReturnType<typeof createDatabase>["db"], email: string) {
  const [m] = await db
    .select()
    .from(mailOutbox)
    .where(eq(mailOutbox.toEmail, email))
    .orderBy(desc(mailOutbox.createdAt))
    .limit(1);
  const link = (m?.payload as { link?: string } | undefined)?.link;
  if (!link)
    throw new Error(`${email} için davet bağlantısı yok (MAIL_WORKER_ENABLED=false olmalı)`);
  return fragment(link);
}

async function seedHttp() {
  const state = readState();
  const database = createDatabase({ url: DB_URL, maxConnections: 2 });
  const db = database.db;
  if (!state.inviteToken) throw new Error("Önce `db` adımı çalıştırılmalı");
  const root = await onboard("root@e2e.test", state.inviteToken, state.password);
  const roleIds = Object.fromEntries(
    (await db.select({ id: roles.id, key: roles.key }).from(roles)).map((r) => [r.key, r.id]),
  );
  const invite = async (email: string, role: string) => {
    await root.client.req("POST", "/users", {
      email,
      fullName: email.split("@")[0],
      roleIds: [roleIds[role]],
    });
    return onboard(email, await inviteToken(db, email), state.password);
  };
  const viewer = await invite("viewer@e2e.test", "viewer");
  const rm = await invite("rm@e2e.test", "reservation_manager");

  const region = (await root.client.req("POST", "/regions", {
    parentId: null,
    translations: [{ locale: "tr", name: "Kalkan" }],
  })) as { id: string };
  const villa = (await root.client.req("POST", "/villas", {
    realTitle: "E2E Villa",
    regionId: region.id,
    translations: [{ locale: "tr", title: "E2E Villa" }],
  })) as { id: string };
  await db.update(villas).set({ isActive: true, maxGuests: 8 }).where(eq(villas.id, villa.id));
  const y = new Date().getUTCFullYear() + 1;
  await root.client.req("POST", `/villas/${villa.id}/prices`, {
    firstNight: `${y}-01-01`,
    lastNight: `${y}-12-30`,
    nightlyAmount: "5000",
    currency: "TRY",
  });
  const resv = (await root.client.req("POST", "/reservations", {
    villaId: villa.id,
    checkIn: `${y}-07-01`,
    checkOut: `${y}-07-05`,
    guestName: "Deneme Misafir",
    phone: "+905321112233",
    guests: 2,
  })) as { id: string };

  // ── Public site içeriği (Faz 8) ──
  await root.client.req("PATCH", "/settings/locales/en", { isEnabled: true });
  const settings = (await root.client.req("GET", "/settings")) as Record<string, unknown> & {
    updatedAt: string;
    prepaymentPercent: number;
    maxStayNights: number;
  };
  await root.client.req("PUT", "/settings", {
    ...settings,
    expectedUpdatedAt: settings.updatedAt,
    siteName: "Kalkan Villaları",
    contactEmail: "info@e2e.test",
    contactPhone: "+90 242 000 00 00",
    multilingualEnabled: true,
    translations: [
      {
        locale: "tr",
        heroTitle: "Kalkan'da size özel villalar",
        heroSubtitle: "Denize yakın, havuzlu villalar",
        defaultMetaDescription: "Kalkan ve Kaş'ta kiralık villalar.",
      },
      {
        locale: "en",
        heroTitle: "Private villas in Kalkan",
        defaultMetaDescription: "Holiday villas in Kalkan and Kaş.",
      },
    ],
  });
  await root.client.req("PATCH", `/regions/${region.id}`, {
    translations: [{ locale: "en", name: "Kalkan" }],
  });
  const villaDoc = (await root.client.req("GET", `/villas/${villa.id}`)) as Record<string, unknown>;
  // Slug değişikliği: eski adres yönlendirmesi oluşur (e2e-villa → e2e-deniz-villasi)
  await root.client.req("PUT", `/villas/${villa.id}`, {
    ...saveBody(villaDoc),
    translations: [
      {
        locale: "tr",
        title: "E2E Deniz Villası",
        slug: "e2e-deniz-villasi",
        description: "Denize 300 metre.\n\nÖzel havuz ve geniş bahçe.",
      },
      {
        locale: "en",
        title: "E2E Sea Villa",
        slug: "e2e-sea-villa",
        description: "300 metres to the sea.",
      },
    ],
  });
  const page = (await root.client.req("POST", "/pages", {
    isActive: true,
    translations: [
      {
        locale: "tr",
        title: "Hakkımızda",
        body: "<p>Kalkan'da 15 yıldır <strong>villa kiralama</strong>.</p><script>alert(1)</script>",
        seoDescription: "Biz kimiz",
      },
      {
        locale: "en",
        title: "About us",
        slug: "about-us",
        body: "<p>Villa rentals in Kalkan.</p>",
      },
    ],
  })) as { id: string };
  const cat = (await root.client.req("POST", "/blog/categories", {
    translations: [
      { locale: "tr", name: "Kalkan Rehberi" },
      { locale: "en", name: "Kalkan Guide" },
    ],
  })) as { id: string };
  await root.client.req("POST", "/blog/posts", {
    categoryId: cat.id,
    isActive: true,
    author: "Editör",
    translations: [
      {
        locale: "tr",
        title: "Kalkan'ın En Güzel Plajları",
        excerpt: "Kaputaş ve diğerleri",
        body: "<h2>Kaputaş</h2><p>Turkuaz deniz.</p>",
      },
    ],
  });
  await root.client.req("POST", "/menu", {
    sourceType: "page",
    sourceId: page.id,
    translations: [
      { locale: "tr", name: "Hakkımızda" },
      { locale: "en", name: "About" },
    ],
  });
  await root.client.req("POST", "/menu", {
    sourceType: "region",
    sourceId: region.id,
    translations: [
      { locale: "tr", name: "Kalkan Villaları" },
      { locale: "en", name: "Kalkan villas" },
    ],
  });
  await root.client.req("POST", "/menu", {
    sourceType: "blog",
    translations: [
      { locale: "tr", name: "Blog" },
      { locale: "en", name: "Blog" },
    ],
  });
  const draftVilla = (await root.client.req("POST", "/villas", {
    realTitle: "Gizli Villa",
    translations: [{ locale: "tr", title: "Gizli Koy Villası" }],
  })) as { id: string };
  const privateLink = (await root.client.req("POST", `/villas/${draftVilla.id}/private-link`)) as {
    path: string;
  };
  const sharedList = (await root.client.req("POST", "/shared-lists", {
    title: "Ayşe Hanım için seçtiklerimiz",
    villaIds: [villa.id, draftVilla.id],
  })) as { path: string };
  const share = (await root.client.req("POST", `/reservations/${resv.id}/share-links`)) as {
    url: string;
  };

  await database.close();
  writeState({
    privatePath: privateLink.path,
    sharedListPath: sharedList.path,
    reservationCheckUrl: share.url,
    password: state.password,
    superAdmin: root.user,
    viewer: viewer.user,
    reservationManager: rm.user,
    villaId: villa.id,
    reservationId: resv.id,
  });
}

const mode = process.argv[2];
if (mode === "db") await seedDb();
else if (mode === "http") await seedHttp();
else throw new Error("Kullanım: e2e-seed.ts db|http");
