import { mailOutbox, sessions, users } from "@villa/db/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createSuperAdmin } from "../../src/cli.ts";
import {
  auditActions,
  bootstrapSuperAdmin,
  Client,
  createTestEnv,
  ensureSession,
  hasInfra,
  inviteUser,
  lastMailLink,
  ORIGIN,
  PASSWORD,
  totpFor,
  type LoggedIn,
  type TestEnv,
} from "./harness.ts";

/**
 * KİMLİK DOĞRULAMA VE OTURUM GÜVENLİĞİ — gerçek PostgreSQL + Redis ile uçtan uca.
 */
describe.skipIf(!hasInfra)("kimlik doğrulama", () => {
  let env: TestEnv;
  let root: LoggedIn;

  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
  });
  afterAll(() => env?.close());
  beforeEach(() => ensureSession(env, root));

  const login = async (client: Client, email: string, password = PASSWORD, rememberMe = false) =>
    client.post("/auth/login", { email, password, rememberMe });

  describe("kurulum ve 2FA zorunluluğu", () => {
    it("CLI ilk Super Admin'i oluşturur; aktif Super Admin varken ikinciyi reddeder", async () => {
      await expect(
        createSuperAdmin(env.database.db, {
          email: "second@example.com",
          fullName: "İkinci",
          adminOrigin: ORIGIN,
          now: env.clock.now(),
        }),
      ).rejects.toThrow(/zaten var/);
      expect(root.recoveryCodes).toHaveLength(10);
    });

    it("şifre adımı oturum AÇMAZ; 2FA tamamlanmadan korumalı uçlara erişilemez", async () => {
      const client = new Client(env);
      const res = await login(client, root.email);
      expect(await res.json()).toEqual({ next: "totp" });
      expect([...client.cookies.keys()]).toEqual(["__Host-villa_mfa"]);
      expect((await client.get("/me")).status).toBe(401);
    });

    it("2FA'sı kurulmamış kullanıcı yalnız kurulum adımına yönlendirilir", async () => {
      await env.services.db.transaction(async () => undefined);
      const res = await root.client.post("/users", { email: "new@example.com", fullName: "Yeni" });
      expect(res.status).toBe(201);
      const client = new Client(env);
      await client.post("/auth/invite/accept", {
        token: await lastMailLink(env, "new@example.com"),
        newPassword: PASSWORD,
      });
      expect(await (await login(client, "new@example.com")).json()).toEqual({ next: "totp_setup" });
      // Kurulum doğrulaması yerine kod doğrulaması denenemez.
      expect((await client.post("/auth/totp/verify", { code: "123456" })).status).toBe(401);
      expect((await client.post("/auth/totp/enable", { code: "123456" })).status).toBe(400);
    });
  });

  describe("şifre adımı", () => {
    it("yanlış şifre ve kayıtlı olmayan e-posta aynı yanıtı alır (kullanıcı tahmini yok)", async () => {
      const a = await login(new Client(env), root.email, "yanlis-sifre-123456");
      const b = await login(new Client(env), "yok@example.com", "yanlis-sifre-123456");
      expect(a.status).toBe(401);
      expect(b.status).toBe(401);
      const [ma, mb] = [await a.json(), await b.json()] as { error: { message: string } }[];
      expect(ma!.error.message).toBe(mb!.error.message);
      const failures = await auditActions(env, "auth.login.failed");
      expect(failures.length).toBeGreaterThanOrEqual(2);
    });

    it("aynı e-postaya çok deneme hız sınırına takılır (Retry-After ile)", async () => {
      let res: Response | undefined;
      for (let i = 0; i < 11; i++)
        res = await login(new Client(env), "brute@example.com", "yanlis-sifre-123456");
      expect(res!.status).toBe(429);
      expect(Number(res!.headers.get("retry-after"))).toBeGreaterThan(0);
    });

    it("art arda 10 hatalı şifrede hesap kilitlenir; doğru şifre de kilit süresince reddedilir", async () => {
      const victim = await inviteUser(env, root.client, "victim@example.com", ["viewer"]);
      await env.database.db
        .update(users)
        .set({ failedLoginAttempts: 9 })
        .where(eq(users.id, victim.userId));
      expect((await login(new Client(env), victim.email, "yanlis-sifre-123456")).status).toBe(401);
      expect((await login(new Client(env), victim.email)).status).toBe(429);
      env.clock.advance(31 * 60_000);
      expect((await login(new Client(env), victim.email)).status).toBe(200);
    });
  });

  describe("2FA adımı", () => {
    it("doğru kod oturum açar; aynı kod ikinci kez kullanılamaz", async () => {
      const a = new Client(env);
      await login(a, root.email);
      const code = totpFor(root.secret, env);
      const verified = await a.post("/auth/totp/verify", { code });
      expect(verified.status).toBe(200);
      // Giriş cevabı /me ile aynı: eksik alan menüde özelliğin yenilenene kadar görünmemesine yol açar
      const { me } = (await verified.json()) as { me: Record<string, unknown> };
      expect(me).toEqual(await (await a.get("/me")).json());
      expect(me).toHaveProperty("whatsappCalendar.allowed");
      expect((await a.get("/me")).status).toBe(200);

      const b = new Client(env);
      await login(b, root.email);
      expect((await b.post("/auth/totp/verify", { code })).status).toBe(401);
      env.clock.advance(30_000);
    });

    it("5 hatalı koddan sonra doğrulama düşer ve 2FA 15 dakika kilitlenir", async () => {
      // Önceki testteki tek hatalı deneme sayaçta; bu test temiz sayaçla başlar.
      await env.database.db
        .update(users)
        .set({ totpFailedAttempts: 0 })
        .where(eq(users.id, root.userId));
      const client = new Client(env);
      await login(client, root.email);
      for (let i = 0; i < 5; i++)
        expect((await client.post("/auth/totp/verify", { code: "000000" })).status).toBe(401);
      const res = await client.post("/auth/totp/verify", { code: totpFor(root.secret, env) });
      expect(res.status).toBe(401);
      expect(((await res.json()) as { error: { message: string } }).error.message).toMatch(
        /süresi/,
      );
      // 5 hatalı kod kullanıcının 2FA'sını 15 dakika kilitler (yeni doğrulama başlatmak da işe yaramaz).
      expect((await login(client, root.email)).status).toBe(429);
      env.clock.advance(16 * 60_000);
      expect((await login(client, root.email)).status).toBe(200);
      expect(
        (await client.post("/auth/totp/verify", { code: totpFor(root.secret, env) })).status,
      ).toBe(200);
      env.clock.advance(30_000);
    });

    it("kurtarma kodu bir kez kullanılır; kalan kod sayısı döner", async () => {
      const [code] = root.recoveryCodes;
      const a = new Client(env);
      await login(a, root.email);
      const res = await a.post("/auth/totp/verify", { recoveryCode: code!.toLowerCase() });
      expect(res.status).toBe(200);
      expect(
        ((await res.json()) as { remainingRecoveryCodes: number }).remainingRecoveryCodes,
      ).toBe(9);
      const b = new Client(env);
      await login(b, root.email);
      expect((await b.post("/auth/totp/verify", { recoveryCode: code })).status).toBe(401);
      expect((await auditActions(env, "auth.recovery_code.used")).length).toBe(1);
    });

    it("doğrulama çerezi süresi (10 dk) dolunca kod kabul edilmez", async () => {
      const client = new Client(env);
      await login(client, root.email);
      const cookie = client.cookies.get("__Host-villa_mfa")!;
      await env.services.redis.flushdb(); // TTL dolmuş gibi
      client.cookies.set("__Host-villa_mfa", cookie);
      expect(
        (await client.post("/auth/totp/verify", { code: totpFor(root.secret, env) })).status,
      ).toBe(401);
    });
  });

  describe("oturum çerezi ve oturum yaşam döngüsü", () => {
    it("çerezler __Host- önekli, HttpOnly, Secure, SameSite=Strict; token veritabanında hash", async () => {
      const client = new Client(env);
      await login(client, root.email);
      env.clock.advance(30_000);
      const res = await client.post("/auth/totp/verify", { code: totpFor(root.secret, env) });
      const cookie = res.headers.getSetCookie().find((c) => c.startsWith("__Host-villa_session="))!;
      expect(cookie).toMatch(/HttpOnly/);
      expect(cookie).toMatch(/Secure/);
      expect(cookie).toMatch(/SameSite=Strict/);
      expect(cookie).toMatch(/Path=\//);
      expect(cookie).not.toMatch(/Domain=/i);
      const token = client.cookies.get("__Host-villa_session")!;
      const stored = await env.database.db
        .select({ hash: sessions.refreshTokenHash })
        .from(sessions);
      expect(stored.some((s) => s.hash === token)).toBe(false);
      expect(JSON.stringify(await res.json())).not.toContain(token);
    });

    it("token 15 dakikada yenilenir; eski token 60 sn sonra gelirse oturum ailesi kapatılır", async () => {
      const client = new Client(env);
      await login(client, root.email);
      env.clock.advance(30_000);
      await client.post("/auth/totp/verify", { code: totpFor(root.secret, env) });
      const original = client.cookies.get("__Host-villa_session")!;

      env.clock.advance(16 * 60_000);
      const res = await client.get("/me");
      expect(res.status).toBe(200);
      // Üst çubuktaki "Siteyi görüntüle" için public site adresi.
      expect(((await res.json()) as { siteUrl: string | null }).siteUrl).toBe(
        "https://site.test.local",
      );
      const rotated = client.cookies.get("__Host-villa_session")!;
      expect(rotated).not.toBe(original);

      // Eşzamanlı istek: eski token kısa süre geçerli.
      const parallel = new Client(env);
      parallel.cookies.set("__Host-villa_session", original);
      expect((await parallel.get("/me")).status).toBe(200);

      // Süre aşımından sonra eski token: çalınma sayılır → tüm aile kapanır.
      env.clock.advance(61_000);
      expect((await parallel.get("/me")).status).toBe(401);
      expect((await client.get("/me")).status).toBe(401);
      expect((await auditActions(env, "auth.session.reuse_detected")).length).toBe(1);
    });

    it("2 saat hareketsizlikte oturum düşer; 'beni hatırla' daha uzun sürer ama mutlak süresi vardır", async () => {
      const a = new Client(env);
      await login(a, root.email);
      env.clock.advance(30_000);
      await a.post("/auth/totp/verify", { code: totpFor(root.secret, env) });
      const b = new Client(env);
      await login(b, root.email, PASSWORD, true);
      env.clock.advance(30_000);
      const res = await b.post("/auth/totp/verify", { code: totpFor(root.secret, env) });
      expect(res.headers.getSetCookie().find((c) => c.includes("villa_session"))).toMatch(
        /Expires=/,
      );

      env.clock.advance(2 * 3600_000 + 60_000);
      expect((await a.get("/me")).status).toBe(401);
      expect((await b.get("/me")).status).toBe(200);
      env.clock.advance(15 * 24 * 3600_000);
      expect((await b.get("/me")).status).toBe(401);
    });

    it("çıkış oturumu kapatır; aynı çerez tekrar kullanılamaz", async () => {
      const client = new Client(env);
      await login(client, root.email);
      env.clock.advance(30_000);
      await client.post("/auth/totp/verify", { code: totpFor(root.secret, env) });
      const token = client.cookies.get("__Host-villa_session")!;
      expect((await client.post("/auth/logout")).status).toBe(204);
      const replay = new Client(env);
      replay.cookies.set("__Host-villa_session", token);
      expect((await replay.get("/me")).status).toBe(401);
    });

    it("pasife alınan kullanıcının açık oturumu bir sonraki istekte düşer", async () => {
      const staff = await inviteUser(env, root.client, "staff@example.com", ["viewer"]);
      expect((await staff.client.get("/me")).status).toBe(200);
      expect((await root.client.post(`/users/${staff.userId}/deactivate`)).status).toBe(200);
      expect((await staff.client.get("/me")).status).toBe(401);
    });
  });

  describe("CSRF", () => {
    it("Origin başlığı olmayan veya farklı origin'den gelen durum değiştiren istek reddedilir", async () => {
      const none = await root.client.request("POST", "/auth/logout", {}, { origin: "" });
      expect(none.status).toBe(403);
      const evil = await root.client.request(
        "POST",
        "/auth/logout",
        {},
        { origin: "https://evil.example" },
      );
      expect(evil.status).toBe(403);
      const crossSite = await root.client.request(
        "POST",
        "/auth/logout",
        {},
        { "sec-fetch-site": "cross-site" },
      );
      expect(crossSite.status).toBe(403);
      expect((await root.client.get("/me")).status).toBe(200);
    });
  });

  describe("şifre değiştirme ve sıfırlama", () => {
    it("şifre değişince diğer oturumlar kapanır, bu cihaz açık kalır; bildirim e-postası gider", async () => {
      const user = await inviteUser(env, root.client, "changer@example.com", ["viewer"]);
      const other = new Client(env);
      await login(other, user.email);
      env.clock.advance(30_000);
      await other.post("/auth/totp/verify", { code: totpFor(user.secret, env) });
      expect((await other.get("/me")).status).toBe(200);

      expect(
        (
          await user.client.post("/me/password", {
            currentPassword: "yanlis-sifre-12",
            newPassword: "yeni-guclu-sifre-2026",
          })
        ).status,
      ).toBe(400);
      expect(
        (await user.client.post("/me/password", { currentPassword: PASSWORD, newPassword: "kisa" }))
          .status,
      ).toBe(400);
      expect(
        (
          await user.client.post("/me/password", {
            currentPassword: PASSWORD,
            newPassword: "yeni-guclu-sifre-2026",
          })
        ).status,
      ).toBe(204);
      expect((await user.client.get("/me")).status).toBe(200);
      expect((await other.get("/me")).status).toBe(401);
      const mails = await env.database.db
        .select({ template: mailOutbox.template })
        .from(mailOutbox)
        .where(eq(mailOutbox.toEmail, user.email));
      expect(mails.map((m) => m.template)).toContain("auth.password_changed");
    });

    it("şifremi unuttum: yanıt her durumda 202; bağlantı tek kullanımlık ve süreli", async () => {
      const user = await inviteUser(env, root.client, "forgot@example.com", ["viewer"]);
      const anon = new Client(env);
      expect(
        (await anon.post("/auth/password-reset/request", { email: "yok@example.com" })).status,
      ).toBe(202);
      expect((await anon.post("/auth/password-reset/request", { email: user.email })).status).toBe(
        202,
      );
      const token = await lastMailLink(env, user.email);
      expect(
        (await anon.post("/auth/password-reset/confirm", { token, newPassword: "kisa" })).status,
      ).toBe(400);
      expect(
        (
          await anon.post("/auth/password-reset/confirm", {
            token,
            newPassword: "unutulmaz-sifre-2026",
          })
        ).status,
      ).toBe(204);
      expect(
        (
          await anon.post("/auth/password-reset/confirm", {
            token,
            newPassword: "baska-sifre-2026x",
          })
        ).status,
      ).toBe(400);
      expect((await user.client.get("/me")).status).toBe(401); // tüm oturumlar kapandı
      expect((await login(new Client(env), user.email, "unutulmaz-sifre-2026")).status).toBe(200);

      await anon.post("/auth/password-reset/request", { email: user.email });
      const late = await lastMailLink(env, user.email);
      env.clock.advance(61 * 60_000);
      expect(
        (
          await anon.post("/auth/password-reset/confirm", {
            token: late,
            newPassword: "gec-kalmis-sifre-2026",
          })
        ).status,
      ).toBe(400);
    });

    it("Super Admin 'şifremi unuttum' ile sıfırlayamaz (KRR-20): bağlantı değil bilgilendirme gider", async () => {
      await new Client(env).post("/auth/password-reset/request", { email: root.email });
      const [mail] = await env.database.db
        .select({ template: mailOutbox.template, payload: mailOutbox.payload })
        .from(mailOutbox)
        .where(eq(mailOutbox.toEmail, root.email));
      expect(mail!.template).toBe("auth.password_reset_super_admin_denied");
      expect(JSON.stringify(mail!.payload)).not.toContain("link");
    });
  });

  describe("kendi hesabı", () => {
    it("açık oturumlarını görür ve başka bir oturumu kapatabilir", async () => {
      const user = await inviteUser(env, root.client, "devices@example.com", ["viewer"]);
      const phone = new Client(env);
      await login(phone, user.email);
      env.clock.advance(30_000);
      await phone.post("/auth/totp/verify", { code: totpFor(user.secret, env) });
      const list = (await (await user.client.get("/me/sessions")).json()) as {
        id: string;
        current: boolean;
      }[];
      expect(list).toHaveLength(2);
      const other = list.find((s) => !s.current)!;
      expect((await user.client.delete(`/me/sessions/${other.id}`)).status).toBe(204);
      expect((await phone.get("/me")).status).toBe(401);
      expect((await user.client.get("/me")).status).toBe(200);
      // Başkasının oturumu bulunamaz.
      expect((await root.client.delete(`/me/sessions/${list[0]!.id}`)).status).toBe(404);
    });

    it("kurtarma kodları güncel 2FA koduyla yenilenir; eskiler geçersiz olur", async () => {
      const user = await inviteUser(env, root.client, "codes@example.com", ["viewer"]);
      env.clock.advance(30_000);
      expect((await user.client.post("/me/recovery-codes", { code: "000000" })).status).toBe(401);
      const res = await user.client.post("/me/recovery-codes", { code: totpFor(user.secret, env) });
      expect(res.status).toBe(200);
      const { recoveryCodes } = (await res.json()) as { recoveryCodes: string[] };
      expect(recoveryCodes).toHaveLength(10);
      const c = new Client(env);
      await login(c, user.email);
      expect(
        (await c.post("/auth/totp/verify", { recoveryCode: user.recoveryCodes[0] })).status,
      ).toBe(401);
      expect((await c.post("/auth/totp/verify", { recoveryCode: recoveryCodes[0] })).status).toBe(
        200,
      );
    });

    it("hiçbir yanıt ve denetim kaydı şifre, hash, token veya 2FA secret'ı içermez", async () => {
      const rows = (await env.database.db.execute(
        "SELECT before::text, after::text FROM audit_events" as never,
      )) as unknown as { before: string | null; after: string | null }[];
      const text = JSON.stringify(rows);
      expect(text).not.toContain(PASSWORD);
      expect(text).not.toMatch(/\$scrypt\$/);
      expect(text).not.toMatch(/totp_secret|password_hash/);
      expect(text).not.toContain(root.secret);
    });
  });
});
