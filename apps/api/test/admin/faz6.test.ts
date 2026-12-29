import {
  auditEvents,
  exchangeRateHistory,
  exchangeRates,
  externalCalendarEvents,
  externalCalendarSources,
  jobRuns,
  mailOutbox,
  reservations,
  shortGaps,
  villaBlocks,
  villaLicenseStates,
  villas,
} from "@villa/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { syncAllIcal } from "../../src/jobs/ical-sync.ts";
import { runLicenseChecks } from "../../src/jobs/ktb.ts";
import { cleanup, refreshShortGaps } from "../../src/jobs/maintenance.ts";
import { JOBS, mailJob } from "../../src/jobs/registry.ts";
import { runJob } from "../../src/jobs/runner.ts";
import { refreshTcmb } from "../../src/jobs/tcmb.ts";
import { MAX_ATTEMPTS, processOutbox } from "../../src/mail/outbox.ts";
import { MailSendError, pausedTransport } from "../../src/mail/transport.ts";
import { createRegion, createVilla, enableLegalPages, expectStatus, json } from "./fixtures.ts";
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
    await enableLegalPages(env);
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
        privacyAcknowledged: true,
      }),
      201,
    );
    const body = await json<{ code: string }>(res);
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

  /* ─────── 48 saatlik otomatik ret kaldırıldı (eski sistemle aynı: bekleyen talep süresiz bekler) ─────── */

  it("bekleyen public talebin son tarihi yoktur; talep kendiliğinden reddedilmez; zamanlanmış işlerde ret işi yok", async () => {
    const villaId = await villa("Süresiz Villa");
    const req = await publicRequest(villaId, d(7, 1), d(7, 4));
    expect("expiresAt" in (await row(req.id))).toBe(false); // son geçerlilik sütunu yok (0015)
    env.clock.advance(100 * H);
    expect((await row(req.id)).status).toBe("pending");
    expect(JOBS.map((j) => j.name)).not.toContain("expire-requests");
    expect(await outbox(req.id)).toEqual(["admin.reservation_request", "reservation.received"]);
  });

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
          privacyAcknowledged: true,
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
      expect(check).toMatchObject({
        code,
        status: "pending",
        phone: "***33",
        villa: { path: expect.stringContaining("/tr/villa/") as string },
      });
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

    it("paused taşıyıcı: kuyruk işlenmez, mailler bekler; deneme sayısı artmaz", async () => {
      const villaId = await villa("Bekleyen Villa");
      const req = await publicRequest(villaId, d(10, 20), d(10, 22));
      const paused = { ...env.services, mailer: pausedTransport() };
      const s = await processOutbox(paused, { batch: 50 });
      expect(s).toEqual({ claimed: 0, sent: 0, retried: 0, failedPermanently: 0 });
      const [m] = await env.database.db
        .select()
        .from(mailOutbox)
        .where(
          and(eq(mailOutbox.entityId, req.id), eq(mailOutbox.template, "reservation.received")),
        );
      expect([m?.status, m?.attempts]).toEqual(["pending", 0]);
      await processOutbox(env.services, { batch: 200 });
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
    // Panel listesi: numarası olmayan villa da var; numara değişince eski sonuç gösterilmez; silinen villa yok
    const v4 = await villa("KTB 4");
    const v5 = await villa("KTB 5");
    const setVilla = (id: string, v: Partial<typeof villas.$inferInsert>) =>
      env.database.db.update(villas).set(v).where(eq(villas.id, id));
    await setVilla(v2, { tourismDocumentNumber: "07-1111" });
    await setVilla(v5, { isActive: false, deletedAt: new Date(env.clock.ms) });
    const list = await json<{ villas: Record<string, unknown>[]; runs: unknown[] }>(
      await expectStatus(await root.client.get("/integrations/ktb"), 200),
    );
    const of = (id: string) => list.villas.find((x) => x["villaId"] === id);
    expect(of(v1)).toMatchObject({
      name: "KTB 1",
      status: "NOT_FOUND",
      reviewReason: "not_found_after_valid",
      lookupUrl: expect.stringContaining("belgeno=07-6195"),
    });
    expect(of(v2)).toMatchObject({ status: "UNCHECKED", reviewReason: null, readable: true });
    expect(of(v3)).toMatchObject({ readable: false, lookupUrl: null, lastFailed: true });
    expect(of(v4)).toMatchObject({ documentNumber: null, status: "UNCHECKED" });
    expect(of(v5)).toBeUndefined();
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
          privacyAcknowledged: true,
        }),
        201,
      ),
    );
    // Faz 8.5: misafire de "talebiniz alındı" maili
    expect(await outbox(offer.id)).toEqual(["admin.offer_request", "guest.offer_received"]);
    expect(
      (await pub("/offer-requests", { fullName: "Bot", phone: "+905321234500", website: "x" }))
        .status,
    ).toBe(400);
    expect(
      (
        await pub("/offer-requests", {
          fullName: "Ters",
          phone: "+905321234500",
          email: "t@example.com",
          privacyAcknowledged: true,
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
          privacyAcknowledged: true,
        }),
        201,
      ),
    );
    expect(await outbox(msg.id)).toEqual(["admin.contact_message", "guest.contact_received"]);
    expect(
      (
        await pub("/contact-messages", {
          fullName: "İletişimsiz",
          message: "Merhaba, bilgi almak istiyorum.",
          privacyAcknowledged: true,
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
    expect(jobs.items.map((j) => j.name)).toContain("short-gaps");
    expect(jobs.items.map((j) => j.name)).not.toContain("expire-pending-requests");
    expect((await rm.client.post("/system/jobs/short-gaps/run")).status).toBe(403);
    expect((await root.client.post("/system/jobs/yok/run")).status).toBe(404);
    expect((await root.client.post("/system/jobs/short-gaps/run")).status).toBe(202);
    await new Promise((r) => setTimeout(r, 200));
    expect((await auditActions(env, "job.run_manual")).length).toBe(1);
  });
});
