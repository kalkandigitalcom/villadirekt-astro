import {
  auditEvents,
  exchangeRateHistory,
  exchangeRates,
  externalCalendarEvents,
  externalCalendarSources,
  jobRuns,
  kiraligimConnections,
  mailOutbox,
  reservationStatusHistory,
  reservations,
  shortGaps,
  villaBlocks,
  villaLicenseStates,
  villas,
} from "@villa/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { signWebhook } from "../../src/integrations/kiraligim/webhook.ts";
import { expirePendingRequests, expireRequestsJob } from "../../src/jobs/expire-requests.ts";
import { syncAllIcal } from "../../src/jobs/ical-sync.ts";
import { runLicenseChecks } from "../../src/jobs/ktb.ts";
import { cleanup, refreshShortGaps } from "../../src/jobs/maintenance.ts";
import { kiraligimJob, mailJob } from "../../src/jobs/registry.ts";
import { runJob } from "../../src/jobs/runner.ts";
import { refreshTcmb } from "../../src/jobs/tcmb.ts";
import { MAX_ATTEMPTS, processOutbox } from "../../src/mail/outbox.ts";
import { MailSendError } from "../../src/mail/transport.ts";
import { createRegion, createVilla, expectStatus, json } from "./fixtures.ts";
import {
  auditActions,
  bootstrapSuperAdmin,
  createTestEnv,
  ensureSession,
  hasInfra,
  inviteUser,
  type LoggedIn,
  type TestEnv,
} from "./harness.ts";

const d = (m: number, day: number, y = 2027) =>
  `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
const H = 3_600_000;

describe.skipIf(!hasInfra)("Faz 6 — işler, mail, entegrasyonlar", () => {
  let env: TestEnv;
  let root: LoggedIn;
  let rm: LoggedIn;
  let finance: LoggedIn;
  let viewer: LoggedIn;
  let region: string;

  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
    rm = await inviteUser(env, root.client, "rm@example.com", ["reservation_manager"]);
    finance = await inviteUser(env, root.client, "finance@example.com", ["finance"]);
    viewer = await inviteUser(env, root.client, "viewer@example.com", ["viewer"]);
    region = await createRegion(root, "Kalkan");
  });
  afterAll(() => env?.close());
  beforeEach(async () => {
    for (const u of [root, rm, finance, viewer]) await ensureSession(env, u);
  });

  async function villa(name: string, active = true) {
    const v = await createVilla(root, name, region);
    await env.database.db
      .update(villas)
      .set({ isActive: active, maxGuests: 8 })
      .where(eq(villas.id, v.id));
    await expectStatus(
      await root.client.post(`/villas/${v.id}/prices`, {
        firstNight: d(1, 1),
        lastNight: d(12, 30),
        nightlyAmount: "1000",
        currency: "TRY",
      }),
      201,
    );
    return v.id;
  }

  const pub = (path: string, body: unknown, ip = `198.51.100.${Math.floor(Math.random() * 250)}`) =>
    env.app.request(`/public/v1${path}`, {
      method: "POST",
      headers: { "x-real-ip": ip, "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  async function publicRequest(
    villaId: string,
    checkIn: string,
    checkOut: string,
    phone = `+90532${Math.floor(1_000_000 + Math.random() * 8_999_999)}`,
  ) {
    const res = await expectStatus(
      await pub("/reservations", {
        villaId,
        checkIn,
        checkOut,
        guestName: "Ayşe Yılmaz",
        phone,
        email: "ayse@example.com",
        guests: 2,
        termsAccepted: true,
      }),
      201,
    );
    const body = await json<{ code: string; expiresAt: string }>(res);
    const [row] = await env.database.db
      .select()
      .from(reservations)
      .where(eq(reservations.code, body.code));
    return { ...body, id: row!.id };
  }

  const row = async (id: string) =>
    (await env.database.db.select().from(reservations).where(eq(reservations.id, id)))[0]!;
  const blocks = async (villaId: string) =>
    (await env.database.db.select().from(villaBlocks).where(eq(villaBlocks.villaId, villaId)))
      .length;
  const outbox = async (entityId: string) =>
    (await env.database.db.select().from(mailOutbox).where(eq(mailOutbox.entityId, entityId)))
      .map((m) => m.template)
      .sort();

  /* ─────────────── KRR-22 ─────────────── */

  describe("KRR-22: bekleyen public talep 48 saatte otomatik reddedilir", () => {
    it("47 saatte dokunulmaz; 48 saatte ret + takvim açılır + mail + denetim + gerekçeli geçmiş; ikinci çalışma bir şey yapmaz", async () => {
      const villaId = await villa("Süre Villa");
      const req = await publicRequest(villaId, d(6, 1), d(6, 4));
      expect(new Date(req.expiresAt).getTime() - env.clock.ms).toBe(48 * H);
      env.clock.advance(47 * H);
      expect((await expirePendingRequests(env.services)).expired).toBe(0);
      expect((await row(req.id)).status).toBe("pending");
      env.clock.advance(1 * H);
      const first = await runJob(env.services, expireRequestsJob);
      expect(first).toMatchObject({ status: "succeeded", summary: { expired: 1 } });
      const r = await row(req.id);
      expect(r.status).toBe("rejected");
      expect(await blocks(villaId)).toBe(0);
      expect(await outbox(req.id)).toContain("reservation.expired");
      const history = await env.database.db
        .select()
        .from(reservationStatusHistory)
        .where(eq(reservationStatusHistory.reservationId, req.id));
      expect(history.find((h) => h.toStatus === "rejected")?.reason).toMatch(/48 saat/);
      expect((await auditActions(env, "reservation.expired")).length).toBe(1);
      // Takvim açıldı: aynı tarihlere yeni talep kabul edilir.
      await publicRequest(villaId, d(6, 1), d(6, 4));
      expect(await runJob(env.services, expireRequestsJob)).toMatchObject({
        status: "succeeded",
        summary: { expired: 0 },
      });
      expect((await outbox(req.id)).filter((t) => t === "reservation.expired")).toHaveLength(1);
    });

    it("admin kaydı, ödemesi alınmış talep ve onaylı talep etkilenmez", async () => {
      const villaId = await villa("Etkilenmez Villa");
      const admin = await json<{ id: string; expiresAt: string | null }>(
        await expectStatus(
          await rm.client.post("/reservations", {
            villaId,
            checkIn: d(7, 1),
            checkOut: d(7, 3),
            guestName: "Admin Misafir",
            phone: "+905321112233",
            guests: 2,
          }),
          201,
        ),
      );
      expect(admin.expiresAt).toBeNull();
      const paid = await publicRequest(villaId, d(7, 10), d(7, 13));
      await expectStatus(
        await finance.client.post(`/reservations/${paid.id}/ledger`, {
          kind: "payment",
          amount: "500",
          receivedOn: d(1, 1),
        }),
        201,
      );
      const confirmed = await publicRequest(villaId, d(7, 20), d(7, 23));
      await expectStatus(
        await finance.client.post(`/reservations/${confirmed.id}/confirm-payment`, {
          amount: "600",
          receivedOn: d(1, 1),
        }),
        200,
      );
      env.clock.advance(100 * H);
      await expirePendingRequests(env.services);
      expect([
        (await row(admin.id)).status,
        (await row(paid.id)).status,
        (await row(confirmed.id)).status,
      ]).toEqual(["pending", "pending", "confirmed"]);
    });

    it("admin süreyi uzatır (gerekçe + denetim); uzatılan tarihten önce reddedilmez; geçersiz uzatmalar reddedilir", async () => {
      const villaId = await villa("Uzatma Villa");
      const req = await publicRequest(villaId, d(8, 1), d(8, 4));
      const at = (h: number) => new Date(env.clock.ms + h * H).toISOString();
      const extend = (until: string, reason = "Misafir havale yapacak") =>
        rm.client.post(`/reservations/${req.id}/expiry`, { until, reason });
      expect((await extend(at(40))).status).toBe(400); // mevcut tarihten önce
      expect((await extend(at(31 * 24))).status).toBe(400); // 30 günden fazla
      expect((await extend(at(-1))).status).toBe(400); // geçmiş
      expect(
        (await rm.client.post(`/reservations/${req.id}/expiry`, { until: at(72) })).status,
      ).toBe(400); // gerekçe zorunlu
      expect(
        (
          await viewer.client.post(`/reservations/${req.id}/expiry`, {
            until: at(72),
            reason: "abc",
          })
        ).status,
      ).toBe(403);
      await expectStatus(await extend(at(72)), 200);
      const [entry] = await env.database.db
        .select()
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.action, "reservation.expiry_extend"),
            eq(auditEvents.entityId, req.id),
          ),
        );
      expect(entry?.after).toMatchObject({ reason: "Misafir havale yapacak" });
      env.clock.advance(50 * H);
      await expirePendingRequests(env.services);
      expect((await row(req.id)).status).toBe("pending");
      env.clock.advance(23 * H);
      await expirePendingRequests(env.services);
      expect((await row(req.id)).status).toBe("rejected");
      await ensureSession(env, rm); // saat ileri alındı: oturum yenilenir
      // Reddedilmiş talep uzatılamaz; yeniden açılan talepte süre işlemez (admin yönetimi).
      expect((await extend(new Date(env.clock.ms + 10 * H).toISOString())).status).toBe(409);
      await expectStatus(
        await rm.client.post(`/reservations/${req.id}/status`, {
          to: "pending",
          reason: "Misafir aradı",
        }),
        200,
      );
      expect((await row(req.id)).expiresAt).toBeNull();
      env.clock.advance(100 * H);
      await expirePendingRequests(env.services);
      expect((await row(req.id)).status).toBe("pending");
    });

    it("eşzamanlı iki iş kopyası: biri atlanır, talep bir kez işlenir, tek mail", async () => {
      const villaId = await villa("Eşzamanlı Villa");
      const reqs = await Promise.all([
        publicRequest(villaId, d(9, 1), d(9, 3)),
        publicRequest(villaId, d(9, 5), d(9, 7)),
      ]);
      env.clock.advance(49 * H);
      const outcomes = await Promise.all([
        runJob(env.services, expireRequestsJob),
        runJob(env.services, expireRequestsJob),
      ]);
      const statuses = outcomes.map((o) => o.status).sort();
      expect(statuses.filter((s) => s === "succeeded").length).toBeGreaterThanOrEqual(1);
      // Kopyalar aynı anda çalıştıysa biri atlanır; sırayla çalıştıysa ikincisi hiçbir şey bulmaz.
      for (const r of reqs) {
        expect((await row(r.id)).status).toBe("rejected");
        expect((await outbox(r.id)).filter((t) => t === "reservation.expired")).toHaveLength(1);
      }
      // Doğrudan iki fonksiyon çağrısı (kilit olmadan) da aynı talebi iki kez işlemez.
      const r3 = await publicRequest(villaId, d(9, 10), d(9, 12));
      env.clock.advance(49 * H);
      const [a, b] = await Promise.all([
        expirePendingRequests(env.services),
        expirePendingRequests(env.services),
      ]);
      expect(a.expired + b.expired).toBe(1);
      expect((await outbox(r3.id)).filter((t) => t === "reservation.expired")).toHaveLength(1);
    });
  });

  /* ─────────────── İş çalıştırıcı ─────────────── */

  it("iş kaydı: başarılı/başarısız ve hata kodu (mesaj değil) yazılır", async () => {
    const ok = await runJob(env.services, {
      name: "t-ok",
      description: "",
      schedule: "",
      run: async () => ({ n: 1 }),
    });
    const bad = await runJob(env.services, {
      name: "t-bad",
      description: "",
      schedule: "",
      run: async () => {
        throw new Error("Gizli: postgres://user:pass@host");
      },
    });
    expect(ok.status).toBe("succeeded");
    expect(bad).toMatchObject({ status: "failed", error: "error" });
    const [runRow] = await env.database.db.select().from(jobRuns).where(eq(jobRuns.job, "t-bad"));
    expect(runRow?.error).toBe("error");
    // Kilit: iş sürerken ikinci kopya atlanır.
    let release: () => void = () => undefined;
    const slow = runJob(env.services, {
      name: "t-slow",
      description: "",
      schedule: "",
      run: () => new Promise((r) => (release = () => r({})) as never),
    });
    await new Promise((r) => setTimeout(r, 100));
    expect(
      await runJob(env.services, {
        name: "t-slow",
        description: "",
        schedule: "",
        run: async () => ({}),
      }),
    ).toEqual({ status: "skipped", reason: "already_running" });
    release();
    expect((await slow).status).toBe("succeeded");
  });

  /* ─────────────── Mail ─────────────── */

  describe("mail kuyruğu", () => {
    it("gönderir; misafir verisi kaçışlı; paylaşım bağlantısı maile girer, veritabanında yalnız hash", async () => {
      const villaId = await villa("Mail Villa");
      await env.database.db.update(villas).set({ realTitle: "x" }).where(eq(villas.id, villaId));
      const res = await expectStatus(
        await pub("/reservations", {
          villaId,
          checkIn: d(10, 1),
          checkOut: d(10, 4),
          guestName: "<b>Ali</b> Veli",
          phone: "+905551112233",
          email: "ali@example.com",
          guests: 2,
          termsAccepted: true,
        }),
        201,
      );
      const { code } = await json<{ code: string }>(res);
      env.mailer.sent.length = 0;
      const r = await runJob(env.services, mailJob);
      expect(r.status).toBe("succeeded");
      const guestMail = env.mailer.sent.find((m) => m.to === "ali@example.com");
      expect(guestMail?.subject).toContain(code);
      expect(guestMail?.html).toContain("&lt;b&gt;Ali&lt;/b&gt;");
      expect(guestMail?.from).toBe('"Test Villa" <rezervasyon@site.test.local>');
      const link = /https:\/\/site\.test\.local\/tr\/rezervasyon-kontrol#([A-Za-z0-9_-]+)/.exec(
        guestMail?.html ?? "",
      );
      expect(link).not.toBeNull();
      const stored = await env.database.db.execute(
        sql`SELECT token_hash FROM reservation_share_links`,
      );
      expect(JSON.stringify(stored)).not.toContain(link![1]);
      expect(
        env.mailer.sent.some((m) => m.to === "ops@example.com" && m.subject.includes(code)),
      ).toBe(true);
      // Misafir bağlantıyla voucher görür (kimlik/adres yok, telefon maskeli)
      const check = await json<Record<string, unknown>>(
        await expectStatus(await pub("/reservation-check", { token: link![1] }), 200),
      );
      expect(check).toMatchObject({ code, status: "pending", phone: "***33" });
      expect(JSON.stringify(check)).not.toContain("identity");
      expect((await pub("/reservation-check", { token: "x".repeat(43) })).status).toBe(404);
      // Gönderilmiş davet mailinin bağlantılı yükü silinir
      const invites = await env.database.db
        .select()
        .from(mailOutbox)
        .where(eq(mailOutbox.template, "auth.invite"));
      expect(invites.every((m) => m.status === "sent" && JSON.stringify(m.payload) === "{}")).toBe(
        true,
      );
    });

    it("geçici hata → artan bekleme ile yeniden dener; kalıcı hata → bırakır; idempotency anahtarı sabit", async () => {
      const villaId = await villa("Hata Villa");
      const req = await publicRequest(villaId, d(11, 1), d(11, 3));
      env.mailer.failNext = [
        new MailSendError("http_503", true),
        new MailSendError("http_503", true),
      ];
      await processOutbox(env.services, { batch: 1 });
      let [m] = await env.database.db
        .select()
        .from(mailOutbox)
        .where(
          and(eq(mailOutbox.entityId, req.id), eq(mailOutbox.template, "reservation.received")),
        );
      if (m?.status !== "failed") {
        // ilk satır başka bir mail olabilir; kuyruğu boşaltıp hedef mesajı kontrol et
        await processOutbox(env.services, { batch: 50 });
        [m] = await env.database.db
          .select()
          .from(mailOutbox)
          .where(
            and(eq(mailOutbox.entityId, req.id), eq(mailOutbox.template, "reservation.received")),
          );
      }
      expect(m?.status).toBe("failed");
      expect(m?.lastError).toBe("http_503");
      expect(m!.nextAttemptAt.getTime()).toBeGreaterThan(env.clock.ms);
      env.mailer.failNext = [];
      env.clock.advance(30 * 60_000);
      await processOutbox(env.services, { batch: 50 });
      [m] = await env.database.db
        .select()
        .from(mailOutbox)
        .where(
          and(eq(mailOutbox.entityId, req.id), eq(mailOutbox.template, "reservation.received")),
        );
      expect(m?.status).toBe("sent");
      const keys = env.mailer.sent.filter((s) => s.idempotencyKey === m!.id);
      expect(keys).toHaveLength(1);
      // Kalıcı hata
      await env.database.db.insert(mailOutbox).values({
        template: "bilinmeyen.sablon",
        toEmail: "x@example.com",
        locale: "tr",
        payload: {},
      });
      const s = await processOutbox(env.services, { batch: 50 });
      expect(s.failedPermanently).toBe(1);
      const [dead] = await env.database.db
        .select()
        .from(mailOutbox)
        .where(eq(mailOutbox.template, "bilinmeyen.sablon"));
      expect([dead?.status, dead?.attempts, dead?.lastError]).toEqual([
        "failed",
        MAX_ATTEMPTS,
        "unknown_template",
      ]);
      // Yönetim: kuyruk görünümü (kişisel veri izni yoksa e-posta maskeli) ve yeniden deneme
      for (const u of [root, viewer]) await ensureSession(env, u);
      expect((await viewer.client.get("/system/mail")).status).toBe(403);
      const view = await json<{ failed: { id: string; toEmail: string; permanent: boolean }[] }>(
        await expectStatus(await root.client.get("/system/mail"), 200),
      );
      expect(view.failed.find((f) => f.id === dead!.id)).toMatchObject({
        toEmail: "x@example.com",
        permanent: true,
      });
      await expectStatus(await root.client.post(`/system/mail/${dead!.id}/retry`), 200);
    });

    it("iki gönderici aynı anda çalışınca her mail bir kez gider (SKIP LOCKED)", async () => {
      await processOutbox(env.services, { batch: 200 });
      const villaId = await villa("Paralel Mail Villa");
      for (let i = 0; i < 6; i++) await publicRequest(villaId, d(12, 1 + i * 2), d(12, 2 + i * 2));
      env.mailer.sent.length = 0;
      await Promise.all([
        processOutbox(env.services, { batch: 5 }),
        processOutbox(env.services, { batch: 5 }),
        processOutbox(env.services, { batch: 5 }),
      ]);
      await processOutbox(env.services, { batch: 50 });
      const ids = env.mailer.sent.map((m) => m.idempotencyKey);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.length).toBe(12);
    });
  });

  /* ─────────────── iCal ─────────────── */

  describe("iCal senkronu", () => {
    const feed = (events: string[]) =>
      `BEGIN:VCALENDAR\r\n${events.map((e) => `BEGIN:VEVENT\r\n${e}\r\nEND:VEVENT`).join("\r\n")}\r\nEND:VCALENDAR\r\n`;
    const e = (uid: string, s: string, en: string, extra = "") =>
      `UID:${uid}\r\nDTSTART;VALUE=DATE:${s.replaceAll("-", "")}\r\nDTEND;VALUE=DATE:${en.replaceAll("-", "")}${extra}`;

    it("ekler, günceller, kaybolanı pasifler, geçmişi siler; hata durumunda kayıtlara dokunmaz; elle kapatma korunur", async () => {
      const villaId = await villa("iCal Villa");
      const src = await json<{ id: string }>(
        await expectStatus(
          await rm.client.post(`/villas/${villaId}/calendar-sources`, {
            name: "Airbnb",
            icalUrl: "https://ical.example.com/a.ics",
          }),
          201,
        ),
      );
      let body = feed([
        e("a", d(6, 1), d(6, 5)),
        e("b", d(6, 10), d(6, 12)),
        e("old", "2026-01-01", "2026-01-05"),
        e("x", d(7, 1), d(7, 3), "\r\nSTATUS:CANCELLED"),
      ]);
      env.routes["https://ical.example.com/a.ics"] = () => ({ body });
      const r1 = await syncAllIcal(env.services);
      expect(r1.succeeded).toBeGreaterThanOrEqual(1);
      const events = async () =>
        env.database.db
          .select()
          .from(externalCalendarEvents)
          .where(eq(externalCalendarEvents.sourceId, src.id));
      expect((await events()).map((x) => x.externalUid).sort()).toEqual(["a", "b"]);
      expect(await blocks(villaId)).toBe(2);
      // Rezervasyon harici olayla çakışamaz
      expect(
        (
          await rm.client.post("/reservations", {
            villaId,
            checkIn: d(6, 2),
            checkOut: d(6, 4),
            guestName: "Deneme Ad",
            phone: "+905551234567",
            guests: 2,
          })
        ).status,
      ).toBe(409);
      // Elle kapat → senkron geri açmaz
      const b = (await events()).find((x) => x.externalUid === "b")!;
      await expectStatus(await rm.client.post(`/calendar/events/${b.id}/deactivate`), 200);
      // Feed hatası: kayıtlar aynen kalır, kaynağa hata yazılır
      env.routes["https://ical.example.com/a.ics"] = () => ({ status: 500, body: "err" });
      await syncAllIcal(env.services);
      expect((await events()).filter((x) => x.isActive)).toHaveLength(1);
      const [s1] = await env.database.db
        .select()
        .from(externalCalendarSources)
        .where(eq(externalCalendarSources.id, src.id));
      expect(s1?.lastError).toBe("http_500");
      env.routes["https://ical.example.com/a.ics"] = () => ({ body: "<html>bakım</html>" });
      await syncAllIcal(env.services);
      expect((await events()).filter((x) => x.isActive)).toHaveLength(1);
      // Değişiklik: a kısaldı, b hâlâ var (elle kapalı kalır), c yeni; ardından a kaybolur
      body = feed([e("a", d(6, 1), d(6, 3)), e("b", d(6, 10), d(6, 12)), e("c", d(8, 1), d(8, 4))]);
      env.routes["https://ical.example.com/a.ics"] = () => ({ body });
      await expectStatus(await rm.client.post(`/calendar/sources/${src.id}/sync`), 200);
      const after = await events();
      expect(after.find((x) => x.externalUid === "a")?.period).toBe(`[${d(6, 1)},${d(6, 3)})`);
      expect(after.find((x) => x.externalUid === "b")).toMatchObject({
        isActive: false,
        manuallyDeactivated: true,
      });
      body = feed([e("c", d(8, 1), d(8, 4))]);
      await syncAllIcal(env.services);
      expect((await events()).filter((x) => x.isActive).map((x) => x.externalUid)).toEqual(["c"]);
      // Takvim açıldı: a'nın tarihlerine rezervasyon artık kabul
      await expectStatus(
        await rm.client.post("/reservations", {
          villaId,
          checkIn: d(6, 1),
          checkOut: d(6, 3),
          guestName: "Deneme Ad",
          phone: "+905551234567",
          guests: 2,
        }),
        201,
      );
      // Elle senkron hata verirse 409 ve kayıtlar değişmez
      env.routes["https://ical.example.com/a.ics"] = () => ({ status: 404 });
      expect((await rm.client.post(`/calendar/sources/${src.id}/sync`)).status).toBe(409);
      expect((await viewer.client.post(`/calendar/sources/${src.id}/sync`)).status).toBe(403);
    });

    it("iç adrese yönlenen feed SSRF korumasıyla reddedilir (kayıt değişmez)", async () => {
      const villaId = await villa("SSRF Villa");
      expect(
        (
          await rm.client.post(`/villas/${villaId}/calendar-sources`, {
            name: "Kötü",
            icalUrl: "http://169.254.169.254/latest",
          })
        ).status,
      ).toBe(400);
      const src = await json<{ id: string }>(
        await expectStatus(
          await rm.client.post(`/villas/${villaId}/calendar-sources`, {
            name: "IP",
            icalUrl: "https://10.0.0.5/cal.ics",
          }),
          201,
        ),
      );
      await syncAllIcal(env.services);
      const [s] = await env.database.db
        .select()
        .from(externalCalendarSources)
        .where(eq(externalCalendarSources.id, src.id));
      expect(s?.lastError).toBe("blocked_address");
    });
  });

  /* ─────────────── TCMB ─────────────── */

  it("TCMB: kurlar ve geçmiş yazılır; tekrar çalışma geçmişi şişirmez; %20 sapma ve bozuk yanıt kuru değiştirmez", async () => {
    const xml = (eur: string) =>
      `<Tarih_Date Date="11/20/2026"><Currency CurrencyCode="USD"><Unit>1</Unit><ForexSelling>34.5</ForexSelling></Currency><Currency CurrencyCode="EUR"><Unit>1</Unit><ForexSelling>${eur}</ForexSelling></Currency><Currency CurrencyCode="GBP"><Unit>1</Unit><ForexSelling>43.2</ForexSelling></Currency></Tarih_Date>`;
    let body = xml("37.12345678");
    env.routes["https://www.tcmb.gov.tr/kurlar/today.xml"] = () => ({ body });
    expect(await refreshTcmb(env.services)).toMatchObject({ bulletinDate: "2026-11-20" });
    const rate = async () =>
      (
        await env.database.db.select().from(exchangeRates).where(eq(exchangeRates.currency, "EUR"))
      )[0];
    expect((await rate())?.rate).toBe("37.12345678");
    const hist = async () => (await env.database.db.select().from(exchangeRateHistory)).length;
    const n = await hist();
    await refreshTcmb(env.services);
    expect(await hist()).toBe(n);
    body = xml("60");
    await expect(refreshTcmb(env.services)).rejects.toMatchObject({ code: "tcmb_deviation_eur" });
    expect((await rate())?.rate).toBe("37.12345678");
    body = "<html>hata</html>";
    await expect(refreshTcmb(env.services)).rejects.toThrow(/tcmb_unrecognized/);
    expect((await rate())?.rate).toBe("37.12345678");
  });

  /* ─────────────── Kiraligim ─────────────── */

  describe("Kiraligim", () => {
    const API = "https://kiraligim.example.com/api/v1";
    const PROP = "1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d";
    let cursor = "c1";
    let changes: unknown[] = [];
    let expired = false;
    let villaId: string;
    let connId: string;

    beforeAll(async () => {
      villaId = await villa("Kiraligim Villa");
      connId = "6f0f0d8e-1111-4222-8333-944455556666";
      env.routes[`${API}/properties`] = () => ({
        body: JSON.stringify({ data: [{ id: PROP, name: "Uzak Villa" }], next_cursor: null }),
      });
      env.routes[`${API}/calendar-connections`] = (req) =>
        req.method === "POST"
          ? {
              status: 201,
              body: JSON.stringify({
                id: connId,
                property_id: PROP,
                external_property_id: villaId,
                status: "active",
              }),
            }
          : req.method === "DELETE"
            ? { body: JSON.stringify({ id: connId, status: "disconnected" }) }
            : {
                body: JSON.stringify({
                  id: connId,
                  property_id: PROP,
                  external_property_id: villaId,
                  status: "active",
                }),
              };
      env.routes[`${API}/calendar-connections/${connId}/snapshot`] = () => ({
        body: JSON.stringify({
          connection_id: connId,
          from: d(1, 1),
          to: d(12, 31),
          busy_dates: [{ start_date: d(6, 1), end_date: d(6, 5) }],
        }),
      });
      env.routes[`${API}/calendar-changes`] = () => {
        if (expired) {
          expired = false;
          return { status: 410, body: JSON.stringify({ error: { code: "cursor_expired" } }) };
        }
        const page = { changes, next_cursor: `${cursor}+`, has_more: false };
        cursor = `${cursor}+`;
        changes = [];
        return { body: JSON.stringify(page) };
      };
      env.routes[`${API}/webhook`] = (req) =>
        req.method === "PUT"
          ? {
              body: JSON.stringify({
                url: "https://api.test.local/webhooks/kiraligim",
                secret: "whsec_test",
              }),
            }
          : { body: JSON.stringify({ deleted: true }) };
    });

    const events = async () =>
      (
        await env.database.db
          .select({
            uid: externalCalendarEvents.externalUid,
            active: externalCalendarEvents.isActive,
          })
          .from(externalCalendarEvents)
          .where(eq(externalCalendarEvents.villaId, villaId))
      )
        .map((x) => x.uid)
        .sort();

    it("bağla → snapshot dolulukları yazar; iCal uçları Kiraligim kayıtlarını değiştiremez", async () => {
      expect(
        (await rm.client.post("/integrations/kiraligim/connections", { propertyId: PROP, villaId }))
          .status,
      ).toBe(403);
      await expectStatus(
        await root.client.post("/integrations/kiraligim/connections", {
          propertyId: PROP,
          propertyName: "Uzak Villa",
          villaId,
        }),
        201,
      );
      expect(await events()).toEqual([`kiraligim:${d(6, 1)}:${d(6, 5)}`]);
      const [ev] = await env.database.db
        .select()
        .from(externalCalendarEvents)
        .where(eq(externalCalendarEvents.villaId, villaId));
      expect((await rm.client.post(`/calendar/events/${ev!.id}/deactivate`)).status).toBe(409);
      expect((await rm.client.delete(`/calendar/sources/${ev!.sourceId}`)).status).toBe(409);
      expect((await rm.client.post(`/calendar/sources/${ev!.sourceId}/sync`)).status).toBe(409);
      const status = await json<{ configured: boolean; connections: unknown[] }>(
        await expectStatus(await viewer.client.get("/integrations/kiraligim"), 403),
      );
      expect(status).toBeDefined();
    });

    it("webhook: imzalı olay senkronu tetikler, değişiklik uygulanır; yanlış imza, eski zaman, tekrar olay reddedilir/yok sayılır", async () => {
      await expectStatus(await root.client.post("/integrations/kiraligim/webhook"), 200);
      const [stored] = (await env.database.db.execute(
        sql`SELECT webhook_secret_encrypted IS NOT NULL AS secret FROM kiraligim_settings`,
      )) as unknown as { secret: boolean }[];
      expect(stored?.secret).toBe(true);
      changes = [
        {
          change_id: "10",
          connection_id: connId,
          property_id: PROP,
          external_property_id: villaId,
          start_date: d(6, 1),
          end_date: d(7, 1),
          busy_dates: [
            { start_date: d(6, 3), end_date: d(6, 6) },
            { start_date: d(6, 20), end_date: d(6, 22) },
          ],
        },
      ];
      const id = "0b8f6c1e-2d3a-4b5c-8d7e-9f0a1b2c3d4e";
      const raw = JSON.stringify({ id, type: "calendar.changed" });
      const ts = Math.floor(env.clock.ms / 1000);
      const hook = (body: string, sig: string, t = ts, eventId = id) =>
        env.app.request("/webhooks/kiraligim", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "kiraligim-signature": sig,
            "kiraligim-timestamp": String(t),
            "kiraligim-event-id": eventId,
          },
          body,
        });
      expect((await hook(raw, "v1=00")).status).toBe(401);
      expect((await hook(raw, signWebhook("whsec_test", ts - 400, raw), ts - 400)).status).toBe(
        401,
      );
      expect((await hook(raw, signWebhook("whsec_test", ts, raw), ts, "baska-id")).status).toBe(
        400,
      );
      expect((await hook(raw, signWebhook("whsec_test", ts, raw))).status).toBe(204);
      // Arka plandaki senkronu deterministik görmek için iş doğrudan da çalıştırılır (kilit nedeniyle güvenli).
      await new Promise((r) => setTimeout(r, 300));
      await runJob(env.services, kiraligimJob);
      expect(await events()).toEqual(
        [`kiraligim:${d(6, 20)}:${d(6, 22)}`, `kiraligim:${d(6, 3)}:${d(6, 6)}`].sort(),
      );
      // Aynı olay tekrar → tetiklemez (tekrar koruması)
      const countEvents = async () =>
        (
          (await env.database.db.execute(
            sql`SELECT count(*)::int AS n FROM kiraligim_webhook_events`,
          )) as unknown as { n: number }[]
        )[0]?.n;
      const n = await countEvents();
      expect((await hook(raw, signWebhook("whsec_test", ts, raw))).status).toBe(204);
      expect(await countEvents()).toBe(n);
    });

    it("cursor süresi dolarsa tüm bağlantılar yeniden snapshot alır; bağlantı kesilince doluluklar kalkar", async () => {
      expired = true;
      const r = await runJob(env.services, kiraligimJob);
      expect(r).toMatchObject({ status: "succeeded", summary: { resnapshotted: 1 } });
      expect(await events()).toEqual([`kiraligim:${d(6, 1)}:${d(6, 5)}`]);
      await expectStatus(
        await root.client.delete(`/integrations/kiraligim/connections/${connId}`),
        204,
      );
      expect(await events()).toEqual([]);
      const [c] = await env.database.db
        .select()
        .from(kiraligimConnections)
        .where(eq(kiraligimConnections.id, connId));
      expect(c?.status).toBe("disconnected");
      expect((await auditActions(env, "integration.kiraligim.")).length).toBeGreaterThanOrEqual(3);
    });
  });

  /* ─────────────── KTB ─────────────── */

  it("KTB: geçerli / bulunamadı / desteklenmeyen biçim; 403 taramayı durdurur ve işlenmeyenlerin durumu değişmez", async () => {
    const page = (no: string, data: string) =>
      `<form action="/genel/bakanlikbelgelikonutlar.aspx?belgeno=${no}"></form><script>var jsondata = ${data};filtrele();</script>`;
    const rec = (n: string) =>
      `{"il":"X","ilce":"Y","belgeSahip":"Z","belgeNo":"${n}","belgeKonutTip":"T","adres":"A","konutAdet":1,"odaSayi":1,"yatakSayi":2}`;
    const v1 = await villa("KTB 1");
    const v2 = await villa("KTB 2");
    const v3 = await villa("KTB 3");
    await env.database.db
      .update(villas)
      .set({ tourismDocumentNumber: "07 – 6195" })
      .where(eq(villas.id, v1));
    await env.database.db
      .update(villas)
      .set({ tourismDocumentNumber: "07-9999" })
      .where(eq(villas.id, v2));
    await env.database.db
      .update(villas)
      .set({ tourismDocumentNumber: "geçersiz" })
      .where(eq(villas.id, v3));
    const html = { "content-type": "text/html; charset=utf-8" };
    env.routes["https://www.ktb.gov.tr/genel/bakanlikbelgelikonutlar.aspx?belgeno=07-6195"] =
      () => ({ headers: html, body: page("07-6195", `[${rec("07-6195")}]`) });
    env.routes["https://www.ktb.gov.tr/genel/bakanlikbelgelikonutlar.aspx?belgeno=07-9999"] =
      () => ({ headers: html, body: page("07-9999", "[]") });
    await runLicenseChecks(env.services, { villaIds: [v1, v2, v3], delayMs: 0 });
    const state = async (id: string) =>
      (
        await env.database.db
          .select()
          .from(villaLicenseStates)
          .where(eq(villaLicenseStates.villaId, id))
      )[0];
    expect((await state(v1))?.currentStatus).toBe("VALID");
    expect(await state(v2)).toMatchObject({
      currentStatus: "NOT_FOUND",
      reviewState: "needs_review",
    });
    expect(await state(v3)).toMatchObject({
      currentStatus: "UNCHECKED",
      lastReasonCode: "unsupported_format",
    });
    // KTB erişimi reddederse tarama durur
    env.routes["https://www.ktb.gov.tr/genel/bakanlikbelgelikonutlar.aspx?belgeno=07-6195"] =
      () => ({ status: 403 });
    await expect(
      runLicenseChecks(env.services, { villaIds: [v1, v2], delayMs: 0 }),
    ).rejects.toMatchObject({ code: "ktb_aborted_http_403" });
    expect((await state(v1))?.currentStatus).toBe("VALID");
    // Admin tekil kontrol ucu
    env.routes["https://www.ktb.gov.tr/genel/bakanlikbelgelikonutlar.aspx?belgeno=07-6195"] =
      () => ({ headers: html, body: page("07-6195", "[]") });
    const single = await json<{ currentStatus: string; reviewReason: string }>(
      await expectStatus(await root.client.post(`/integrations/ktb/villas/${v1}/check`), 200),
    );
    expect(single).toMatchObject({
      currentStatus: "NOT_FOUND",
      reviewReason: "not_found_after_valid",
    });
    expect((await rm.client.post(`/integrations/ktb/villas/${v1}/check`)).status).toBe(403);
  });

  /* ─────────────── Kısa boşluk, temizlik ─────────────── */

  it("kısa boşluklar yeniden hesaplanır; temizlik yalnız süresi dolanları siler (denetim kaydı dahil)", async () => {
    const villaId = await villa("Boşluk Villa");
    const base = new Date(env.clock.ms + 10 * 86_400_000).toISOString().slice(0, 10);
    const add = (days: number) =>
      new Date(Date.parse(base) + days * 86_400_000).toISOString().slice(0, 10);
    for (const [a, b] of [
      [0, 3],
      [6, 9],
    ] as const)
      await expectStatus(
        await rm.client.post(`/villas/${villaId}/blocks`, {
          firstNight: add(a),
          lastNight: add(b - 1),
        }),
        201,
      );
    await refreshShortGaps(env.services);
    const gaps = await env.database.db
      .select()
      .from(shortGaps)
      .where(eq(shortGaps.villaId, villaId));
    expect(gaps.map((g) => g.nights)).toEqual([3]);
    await env.database.db.insert(mailOutbox).values({
      template: "auth.mfa_reset",
      toEmail: "old@example.com",
      locale: "tr",
      payload: {},
      status: "sent",
      createdAt: new Date(env.clock.ms - 200 * 86_400_000),
    });
    await env.database.db.insert(jobRuns).values({
      job: "eski",
      status: "succeeded",
      startedAt: new Date(env.clock.ms - 400 * 86_400_000),
      finishedAt: new Date(env.clock.ms - 400 * 86_400_000),
    });
    await env.database.db
      .insert(auditEvents)
      .values({ action: "eski.kayit", createdAt: new Date(env.clock.ms - 800 * 86_400_000) });
    const auditBefore = (await env.database.db.select().from(auditEvents)).length;
    const result = await cleanup(env.services);
    expect(result).toMatchObject({ mailOutbox: 1, jobRuns: 1, auditEvents: 1 });
    expect((await env.database.db.select().from(auditEvents)).length).toBe(auditBefore - 1);
    // Denetim kaydı saklama bayrağı olmadan silinemez
    await expect(env.database.db.delete(auditEvents)).rejects.toThrow();
  });

  /* ─────────────── Paylaşım, teklif, mesaj, sistem ─────────────── */

  it("paylaşım bağlantısı: admin üretir/iptal eder; iptal edilen bağlantı çalışmaz", async () => {
    const villaId = await villa("Paylaşım Villa");
    const req = await publicRequest(villaId, d(5, 1), d(5, 4));
    const { url } = await json<{ url: string }>(
      await expectStatus(await rm.client.post(`/reservations/${req.id}/share-links`), 201),
    );
    const token = url.split("#")[1]!;
    await expectStatus(await pub("/reservation-check", { token }), 200);
    await expectStatus(await rm.client.delete(`/reservations/${req.id}/share-links`), 200);
    expect((await pub("/reservation-check", { token })).status).toBe(404);
    const voucher = await json<{ code: string }>(
      await expectStatus(await viewer.client.get(`/reservations/${req.id}/voucher`), 200),
    );
    expect(voucher.code).toBe(req.code);
  });

  it("teklif talebi ve iletişim mesajı: kayıt, yönetici bildirimi, bot tuzağı, maskeli liste, yetki", async () => {
    const offer = await json<{ id: string }>(
      await expectStatus(
        await pub("/offer-requests", {
          fullName: "Mehmet Kaya",
          phone: "+905321234500",
          email: "m@example.com",
          adults: 2,
          startDate: d(7, 1),
          endDate: d(7, 8),
          note: "Havuzlu",
        }),
        201,
      ),
    );
    expect(await outbox(offer.id)).toEqual(["admin.offer_request"]);
    expect(
      (await pub("/offer-requests", { fullName: "Bot", phone: "+905321234500", website: "x" }))
        .status,
    ).toBe(400);
    expect(
      (
        await pub("/offer-requests", {
          fullName: "Ters",
          phone: "+905321234500",
          startDate: d(7, 8),
          endDate: d(7, 1),
        })
      ).status,
    ).toBe(400);
    const msg = await json<{ id: string }>(
      await expectStatus(
        await pub("/contact-messages", {
          fullName: "Zeynep Ak",
          email: "z@example.com",
          message: "Merhaba, bilgi almak istiyorum.",
        }),
        201,
      ),
    );
    expect(await outbox(msg.id)).toEqual(["admin.contact_message"]);
    expect(
      (
        await pub("/contact-messages", {
          fullName: "İletişimsiz",
          message: "Merhaba, bilgi almak istiyorum.",
        })
      ).status,
    ).toBe(400);
    const list = await json<{ items: { fullName: string; phone: string }[] }>(
      await expectStatus(await finance.client.get("/inquiries/offers"), 403),
    );
    expect(list).toBeDefined();
    const masked = await json<{ items: { id: string; fullName: string }[] }>(
      await expectStatus(await viewer.client.get("/inquiries/messages"), 200),
    );
    expect(masked.items.find((m) => m.id === msg.id)?.fullName).toBe("Z*** A***");
    const full = await json<{ items: { id: string; fullName: string }[] }>(
      await expectStatus(await rm.client.get("/inquiries/offers"), 200),
    );
    expect(full.items.find((o) => o.id === offer.id)?.fullName).toBe("Mehmet Kaya");
    // Faz 7: e-postadaki bağlantının açtığı tekil kayıt uçları (aynı maskeleme kuralı)
    expect(
      (
        await json<{ fullName: string }>(
          await expectStatus(await rm.client.get(`/inquiries/offers/${offer.id}`), 200),
        )
      ).fullName,
    ).toBe("Mehmet Kaya");
    expect(
      (
        await json<{ fullName: string }>(
          await expectStatus(await viewer.client.get(`/inquiries/messages/${msg.id}`), 200),
        )
      ).fullName,
    ).toBe("Z*** A***");
    expect((await finance.client.get(`/inquiries/messages/${msg.id}`)).status).toBe(403);
    expect(
      (await rm.client.get("/inquiries/offers/00000000-0000-4000-8000-000000000000")).status,
    ).toBe(404);
    await expectStatus(
      await rm.client.patch(`/inquiries/offers/${offer.id}`, { status: "contacted" }),
      200,
    );
    expect(
      (await viewer.client.patch(`/inquiries/messages/${msg.id}`, { isRead: true })).status,
    ).toBe(403);
    await expectStatus(
      await rm.client.patch(`/inquiries/messages/${msg.id}`, { isRead: true, archived: true }),
      200,
    );
    expect((await auditActions(env, "inquiry.")).length).toBeGreaterThanOrEqual(2);
  });

  it("sistem: iş listesi son çalışmayla; elle başlatma yetkili ve denetimli", async () => {
    expect((await viewer.client.get("/system/jobs")).status).toBe(403);
    const jobs = await json<{ items: { name: string; lastRun: unknown }[] }>(
      await expectStatus(await root.client.get("/system/jobs"), 200),
    );
    expect(jobs.items.map((j) => j.name)).toContain("expire-pending-requests");
    expect(jobs.items.find((j) => j.name === "expire-pending-requests")?.lastRun).not.toBeNull();
    expect((await rm.client.post("/system/jobs/short-gaps/run")).status).toBe(403);
    expect((await root.client.post("/system/jobs/yok/run")).status).toBe(404);
    expect((await root.client.post("/system/jobs/short-gaps/run")).status).toBe(202);
    await new Promise((r) => setTimeout(r, 200));
    expect((await auditActions(env, "job.run_manual")).length).toBe(1);
  });
});
