import { contactMessages, mailOutbox, offerRequests, siteSettings } from "@villa/db/schema";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { processOutbox } from "../../src/mail/outbox.ts";
import { enableLegalPages, expectStatus, json } from "./fixtures.ts";
import { createTestEnv, hasInfra, type TestEnv } from "./harness.ts";

/**
 * Faz 8.5 — public iletişim ve teklif al formları (sunucu tarafı):
 * KVKK aydınlatma onayı zorunlu, teklif formunda e-posta zorunlu, hatalı istek limit tüketmez, mükerrer gönderim
 * anahtarı, form dili kaydı, misafire kendi dilinde "talebiniz alındı" maili, yöneticiye zengin bildirim.
 */
describe.skipIf(!hasInfra)("Faz 8.5 — iletişim ve teklif al formları", () => {
  let env: TestEnv;
  let ipSeq = 0;
  const freshIp = () => `203.0.113.${++ipSeq}`;

  beforeAll(async () => {
    env = await createTestEnv();
    await enableLegalPages(env);
  });
  afterAll(() => env?.close());

  const pub = (path: string, body: unknown, ip: string) =>
    env.app.request(`/public/v1${path}`, {
      method: "POST",
      headers: { "x-real-ip": ip, "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  const future = (days: number) => {
    const d = new Date(Date.now() + days * 86_400_000);
    return d.toISOString().slice(0, 10);
  };
  const offer = (over: Record<string, unknown> = {}) => ({
    fullName: "Deniz Yıldız",
    phone: "+905321112233",
    email: "Deniz@Example.com",
    startDate: future(60),
    endDate: future(67),
    adults: 2,
    children: 1,
    budgetMin: 5000,
    budgetMax: 9000,
    budgetCurrency: "TRY",
    regionTokens: ["kalkan"],
    villaTypeTokens: ["muhafazakar"],
    featureTokens: ["isitmali-havuz"],
    note: "Deniz manzaralı olsun",
    privacyAcknowledged: true,
    locale: "en",
    ...over,
  });
  const contact = (over: Record<string, unknown> = {}) => ({
    fullName: "Ali Can",
    email: "ali@example.com",
    phone: "+905321119988",
    message: "Merhaba, Kalkan'da ağustos için bilgi almak istiyorum.",
    sourcePage: "/tr/iletisim",
    privacyAcknowledged: true,
    locale: "tr",
    ...over,
  });
  const offerRows = async () => (await env.database.db.select().from(offerRequests)).length;
  const messageRows = async () => (await env.database.db.select().from(contactMessages)).length;
  const outbox = async (id: string) =>
    (await env.database.db.select().from(mailOutbox).where(eq(mailOutbox.entityId, id)))
      .map((m) => `${m.template}:${m.locale}`)
      .sort();

  it("teklif: kayıt dil + KVKK onay zamanıyla; e-posta küçük harf; yönetici + misafir (kendi dili) maili", async () => {
    const res = await expectStatus(await pub("/offer-requests", offer(), freshIp()), 201);
    const body = await json<{ id: string; received: boolean; replayed: boolean }>(res);
    expect(body).toMatchObject({ received: true, replayed: false });
    const [row] = await env.database.db
      .select()
      .from(offerRequests)
      .where(eq(offerRequests.id, body.id));
    expect(row).toMatchObject({ locale: "en", email: "deniz@example.com", status: "pending" });
    expect(row!.privacyAcknowledgedAt).toBeInstanceOf(Date);
    expect(await outbox(body.id)).toEqual(["admin.offer_request:tr", "guest.offer_received:en"]);
    // yanıt iç alan sızdırmaz
    expect(Object.keys(body).sort()).toEqual(["id", "received", "replayed"]);
  });

  it("zorunlu alanlar ve kurallar: e-posta, KVKK onayı, geçmiş tarih, ters tarih, bütçe, telefon, bot tuzağı → 400; kayıt yok", async () => {
    const before = await offerRows();
    const ip = freshIp();
    const cases: [Record<string, unknown>, string][] = [
      [{ email: undefined }, "email"],
      [{ email: "deniz@" }, "email"],
      [{ privacyAcknowledged: false }, "privacyAcknowledged"],
      [{ privacyAcknowledged: undefined }, "privacyAcknowledged"],
      [{ startDate: "2020-01-01", endDate: "2020-01-05" }, "startDate"],
      [{ startDate: future(70), endDate: future(65) }, "endDate"],
      [{ budgetMin: 9000, budgetMax: 1000 }, "budgetMax"],
      [{ phone: "12ab" }, "phone"],
      [{ locale: "de" }, "locale"],
    ];
    for (const [over, path] of cases) {
      const res = await pub("/offer-requests", offer(over), ip);
      expect(res.status, path).toBe(400);
      const err = await json<{ error: { issues?: { path: string }[] } }>(res);
      expect(err.error.issues?.map((i) => i.path) ?? [], path).toContain(path);
    }
    // bot tuzağı: ayrıntısız 400
    expect((await pub("/offer-requests", offer({ website: "http://spam" }), ip)).status).toBe(400);
    expect(await offerRows()).toBe(before);
  });

  it("hatalı istekler IP limitini tüketmez; geçerli 5 talepten sonra 6.'sı 429", async () => {
    const ip = freshIp();
    for (let i = 0; i < 8; i++)
      expect((await pub("/offer-requests", offer({ email: "yanlis" }), ip)).status).toBe(400);
    for (let i = 0; i < 5; i++)
      await expectStatus(
        await pub("/offer-requests", offer({ phone: `+90532111${String(1000 + i)}` }), ip),
        201,
      );
    expect((await pub("/offer-requests", offer({ phone: "+905321119999" }), ip)).status).toBe(429);
  });

  it("mükerrer gönderim: aynı anahtar + aynı içerik → ilk sonuç (yeni kayıt/mail yok, limit yok); farklı içerik → 400", async () => {
    const ip = freshIp();
    const requestKey = crypto.randomUUID();
    const first = await json<{ id: string }>(
      await expectStatus(await pub("/offer-requests", offer({ requestKey }), ip), 201),
    );
    const rows = await offerRows();
    for (let i = 0; i < 6; i++) {
      const again = await json<{ id: string; replayed: boolean }>(
        await expectStatus(await pub("/offer-requests", offer({ requestKey }), ip), 200),
      );
      expect(again).toMatchObject({ id: first.id, replayed: true });
    }
    expect(await offerRows()).toBe(rows);
    expect(await outbox(first.id)).toHaveLength(2);
    const other = await pub("/offer-requests", offer({ requestKey, note: "başka" }), ip);
    expect(other.status).toBe(400);
    // limit: tekrarlar sayılmadı (5 hak - 1 = 4 yeni talep daha açılabilir)
    for (let i = 0; i < 4; i++)
      await expectStatus(
        await pub("/offer-requests", offer({ phone: `+90532222${String(1000 + i)}` }), ip),
        201,
      );
  });

  it("eşzamanlı aynı anahtar: yalnız bir kayıt; diğeri 409 (işleniyor) veya aynı sonuç", async () => {
    const requestKey = crypto.randomUUID();
    const before = await messageRows();
    const results = await Promise.all(
      [0, 1, 2].map(() => pub("/contact-messages", contact({ requestKey }), freshIp())),
    );
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    for (const s of statuses) expect([200, 201, 409]).toContain(s);
    expect(await messageRows()).toBe(before + 1);
  });

  it("KVKK sayfası seçili/yayında değilse 409, kayıt yok, limit tüketilmez", async () => {
    const [s] = await env.database.db.select().from(siteSettings);
    await env.database.db.update(siteSettings).set({ privacyPageId: null });
    try {
      const ip = freshIp();
      const before = [await offerRows(), await messageRows()];
      for (let i = 0; i < 6; i++) {
        expect((await pub("/offer-requests", offer(), ip)).status).toBe(409);
        expect((await pub("/contact-messages", contact(), ip)).status).toBe(409);
      }
      expect([await offerRows(), await messageRows()]).toEqual(before);
    } finally {
      await env.database.db.update(siteSettings).set({ privacyPageId: s!.privacyPageId });
    }
  });

  it("iletişim: e-postasız (yalnız telefon) → misafire mail yok; e-posta ve telefon ikisi de yoksa 400", async () => {
    const res = await json<{ id: string }>(
      await expectStatus(
        await pub("/contact-messages", contact({ email: null, locale: "en" }), freshIp()),
        201,
      ),
    );
    expect(await outbox(res.id)).toEqual(["admin.contact_message:tr"]);
    const [row] = await env.database.db
      .select()
      .from(contactMessages)
      .where(eq(contactMessages.id, res.id));
    expect(row).toMatchObject({ locale: "en", sourcePage: "/tr/iletisim" });
    expect(row!.privacyAcknowledgedAt).toBeInstanceOf(Date);
    const none = await pub("/contact-messages", contact({ email: null, phone: null }), freshIp());
    expect(none.status).toBe(400);
    const noAck = await pub(
      "/contact-messages",
      contact({ privacyAcknowledged: false }),
      freshIp(),
    );
    expect(noAck.status).toBe(400);
  });

  it("mail içerikleri: misafir kendi dilinde, yalnız kendi bilgileri (panel bağlantısı/durum yok); yönetici yeni alanlarla", async () => {
    env.mailer.sent.length = 0;
    const o = await json<{ id: string }>(
      await expectStatus(
        await pub("/offer-requests", offer({ phone: "+905324445566" }), freshIp()),
        201,
      ),
    );
    const m = await json<{ id: string }>(
      await expectStatus(
        await pub(
          "/contact-messages",
          contact({ email: "ayse@example.com", message: "<script>x</script> merhaba bilgi" }),
          freshIp(),
        ),
        201,
      ),
    );
    await env.database.db
      .update(mailOutbox)
      .set({ nextAttemptAt: new Date(0) })
      .where(inArray(mailOutbox.entityId, [o.id, m.id]));
    for (let i = 0; i < 10; i++) await processOutbox(env.services, { batch: 50 });
    const sent = env.mailer.sent;
    const guestOffer = sent.find((x) => x.to === "deniz@example.com" && /request/i.test(x.subject));
    expect(guestOffer, sent.map((x) => `${x.to} ${x.subject}`).join("\n")).toBeDefined();
    expect(guestOffer!.subject).toContain("We have received your request");
    expect(guestOffer!.text).toContain("Hello Deniz Yıldız,");
    expect(guestOffer!.text).toContain("2 adults, 1 child");
    expect(guestOffer!.text).toContain("5.000 – 9.000 TRY");
    expect(guestOffer!.html).not.toMatch(/teklif-talepleri|Panelde aç|pending/);
    const guestMsg = sent.find((x) => x.to === "ayse@example.com");
    expect(guestMsg!.subject).toContain("Mesajınız alındı");
    expect(guestMsg!.html).toContain("&lt;script&gt;");
    expect(guestMsg!.html).not.toContain("<script>");
    const admin = sent.find(
      (x) => x.subject.startsWith("Yeni teklif talebi") && x.text.includes("+905324445566"),
    );
    expect(admin!.text).toContain("Form dili: en");
    expect(admin!.text).toContain("KVKK aydınlatma onayı: Evet");
    expect(admin!.text).toContain("Bütçe: 5.000 – 9.000 TRY");
    expect(admin!.text).toContain("Bölge: kalkan");
  });

  it("sitemap: iletişim ve teklif al sayfaları dil alternatifleriyle", async () => {
    const res = await env.app.request("/public/v1/sitemap");
    const body = await json<{ entries: { path: string; alternates: { path: string }[] }[] }>(
      await expectStatus(res, 200),
    );
    const contact = body.entries.find((e) => e.path === "/tr/iletisim");
    expect(contact?.alternates.map((a) => a.path)).toEqual(
      expect.arrayContaining(["/tr/iletisim"]),
    );
    expect(body.entries.some((e) => e.path === "/tr/teklif-al")).toBe(true);
    // Tüm villalar listesi dizinlenir.
    expect(body.entries.some((e) => e.path === "/tr/kiralik-villalar")).toBe(true);
  });
});
