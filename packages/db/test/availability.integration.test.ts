import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createTestDatabase,
  insertReservation,
  insertUser,
  recordPayment,
  insertVilla,
  pgErrorCode,
  TEST_DATABASE_URL,
  type TestDatabase,
} from "./harness.ts";

/**
 * DOLULUK GARANTİLERİ (DLL-02). Eski sistemdeki dağınık kuralların
 * koruduğu her kural burada yeni tek tablo modeliyle doğrulanır.
 */
describe.skipIf(!TEST_DATABASE_URL)("doluluk: veritabanı seviyesinde çakışma garantisi", () => {
  let db: TestDatabase;
  let villaId: string;

  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db?.drop());
  beforeEach(async () => {
    villaId = await insertVilla(db.sql);
  });

  const blocks = async () =>
    db.sql<
      { kind: string; period: string }[]
    >`SELECT kind, period FROM villa_blocks WHERE villa_id = ${villaId} ORDER BY lower(period)`;

  const addSource = async () => {
    const [s] = await db.sql<{ id: string }[]>`
      INSERT INTO external_calendar_sources (villa_id, name, ical_url) VALUES (${villaId}, 'Airbnb', ${`https://ex.com/${villaId}.ics`}) RETURNING id`;
    return s!.id;
  };
  const addExternal = async (sourceId: string, period: string, uid: string, active = true) => {
    const [e] = await db.sql<{ id: string }[]>`
      INSERT INTO external_calendar_events (source_id, villa_id, external_uid, period, is_active)
      VALUES (${sourceId}, ${villaId}, ${uid}, ${period}, ${active}) RETURNING id`;
    return e!.id;
  };

  /** Rezervasyonu onaylar (ödeme kaydı + durum). */
  const confirm = async (id: string, sql: typeof db.sql = db.sql) => {
    await recordPayment(sql, id, 1000);
    await sql`UPDATE reservations SET status = 'confirmed' WHERE id = ${id}`;
  };

  it("bekleyen talep takvimi KAPATMAZ; onaylanınca blok otomatik oluşur (0020)", async () => {
    const id = await insertReservation(db.sql, villaId, "[2026-10-01,2026-10-05)");
    expect(await blocks()).toEqual([]);
    await confirm(id);
    expect(await blocks()).toEqual([{ kind: "reservation", period: "[2026-10-01,2026-10-05)" }]);
  });

  it("aynı tarihlere birden çok bekleyen talep olabilir; ikinci ONAY veritabanında reddedilir", async () => {
    const a = await insertReservation(db.sql, villaId, "[2026-10-01,2026-10-05)");
    const b = await insertReservation(db.sql, villaId, "[2026-10-04,2026-10-08)");
    await confirm(a);
    await recordPayment(db.sql, b, 1000);
    expect(
      await pgErrorCode(db.sql`UPDATE reservations SET status = 'confirmed' WHERE id = ${b}`),
    ).toBe("23P01");
  });

  it("onaylı rezervasyonla çakışan YENİ bekleyen talep veritabanında reddedilir", async () => {
    await confirm(await insertReservation(db.sql, villaId, "[2026-10-01,2026-10-05)"));
    expect(await pgErrorCode(insertReservation(db.sql, villaId, "[2026-10-04,2026-10-08)"))).toBe(
      "23P01",
    );
    const [count] = await db.sql<
      { n: number }[]
    >`SELECT count(*)::int AS n FROM reservations WHERE villa_id = ${villaId}`;
    expect(count!.n).toBe(1);
  });

  it("uç uca rezervasyon kabul edilir (çıkış günü = giriş günü)", async () => {
    await confirm(await insertReservation(db.sql, villaId, "[2026-10-01,2026-10-05)"));
    await confirm(await insertReservation(db.sql, villaId, "[2026-10-05,2026-10-08)"));
    expect(await blocks()).toHaveLength(2);
  });

  it("iptal edilen onaylı rezervasyon takvimi açar", async () => {
    const id = await insertReservation(db.sql, villaId, "[2026-10-01,2026-10-05)");
    await confirm(id);
    await db.sql`UPDATE reservations SET status = 'cancelled' WHERE id = ${id}`;
    expect(await blocks()).toEqual([]);
    await insertReservation(db.sql, villaId, "[2026-10-02,2026-10-04)");
  });

  it("yeniden açma: onaylıyla çakışıyorsa reddedilir, bekleyenle çakışması serbest; takvimi kapatmaz", async () => {
    const first = await insertReservation(db.sql, villaId, "[2026-10-01,2026-10-05)");
    await db.sql`UPDATE reservations SET status = 'cancelled' WHERE id = ${first}`;
    const second = await insertReservation(db.sql, villaId, "[2026-10-03,2026-10-06)");
    await confirm(second);
    expect(
      await pgErrorCode(db.sql`UPDATE reservations SET status = 'pending' WHERE id = ${first}`),
    ).toBe("23P01");
    await db.sql`UPDATE reservations SET status = 'cancelled' WHERE id = ${second}`;
    await insertReservation(db.sql, villaId, "[2026-10-02,2026-10-04)");
    await db.sql`UPDATE reservations SET status = 'pending' WHERE id = ${first}`;
    expect(await blocks()).toEqual([]);
  });

  it("bekleyen talebin tarihi onaylı döneme taşınamaz", async () => {
    await confirm(await insertReservation(db.sql, villaId, "[2026-10-10,2026-10-12)"));
    const p = await insertReservation(db.sql, villaId, "[2026-10-01,2026-10-05)");
    expect(
      await pgErrorCode(
        db.sql`UPDATE reservations SET stay = '[2026-10-08,2026-10-11)' WHERE id = ${p}`,
      ),
    ).toBe("23P01");
    await db.sql`UPDATE reservations SET guest_name = 'Yeni' WHERE id = ${p}`;
  });

  it("tarih değişikliği bloğu taşır; kendi eski tarihiyle çakışma sayılmaz", async () => {
    const id = await insertReservation(db.sql, villaId, "[2026-10-01,2026-10-05)");
    await confirm(id);
    await db.sql`UPDATE reservations SET stay = '[2026-10-03,2026-10-09)' WHERE id = ${id}`;
    expect(await blocks()).toEqual([{ kind: "reservation", period: "[2026-10-03,2026-10-09)" }]);
  });

  it("sahip bloğu ile rezervasyon çakışamaz (eski 097 kuralı)", async () => {
    await db.sql`INSERT INTO villa_blocks (villa_id, period, kind, note) VALUES (${villaId}, '[2026-10-10,2026-10-15)', 'owner', 'Sahip kullanımı')`;
    expect(await pgErrorCode(insertReservation(db.sql, villaId, "[2026-10-14,2026-10-16)"))).toBe(
      "23P01",
    );
    expect(
      await pgErrorCode(
        db.sql`INSERT INTO villa_blocks (villa_id, period, kind) VALUES (${villaId}, '[2026-10-12,2026-10-13)', 'owner')`,
      ),
    ).toBe("23P01");
  });

  it("aktif harici olay rezervasyonu engeller; pasifleştirilince açılır (eski 031 kuralı)", async () => {
    const src = await addSource();
    const ev = await addExternal(src, "[2026-11-01,2026-11-05)", "uid-1");
    expect(await pgErrorCode(insertReservation(db.sql, villaId, "[2026-11-04,2026-11-06)"))).toBe(
      "23P01",
    );
    await db.sql`UPDATE external_calendar_events SET is_active = false, manually_deactivated = true WHERE id = ${ev}`;
    await insertReservation(db.sql, villaId, "[2026-11-04,2026-11-06)");
  });

  it("harici olaylar birbiriyle ve mevcut rezervasyonla çakışabilir (kanal gerçekliği; raporlanır)", async () => {
    await confirm(await insertReservation(db.sql, villaId, "[2026-12-01,2026-12-05)"));
    const src = await addSource();
    await addExternal(src, "[2026-12-02,2026-12-06)", "a");
    await addExternal(src, "[2026-12-03,2026-12-07)", "b");
    const kinds = (await blocks()).map((b) => b.kind);
    expect(kinds).toEqual(["reservation", "external", "external"]);
  });

  it("sonradan gelen harici olay onaylı rezervasyonun tarihsiz düzenlemesini engellemez; tarih değişikliği ve bekleyenin onayı kontrol edilir", async () => {
    const r = await insertReservation(db.sql, villaId, "[2027-01-10,2027-01-15)");
    const p = await insertReservation(db.sql, villaId, "[2027-01-20,2027-01-24)");
    await confirm(r);
    const src = await addSource();
    await addExternal(src, "[2027-01-12,2027-01-18)", "late");
    await addExternal(src, "[2027-01-22,2027-01-23)", "late2");
    await recordPayment(db.sql, p, 1000);
    expect(
      await pgErrorCode(db.sql`UPDATE reservations SET status = 'confirmed' WHERE id = ${p}`),
    ).toBe("23P01");
    await db.sql`UPDATE reservations SET guest_name = 'Yeni Ad', stay = stay WHERE id = ${r}`;
    await expect(
      db.sql`UPDATE reservations SET stay = '[2027-01-10,2027-01-16)' WHERE id = ${r}`,
    ).rejects.toMatchObject({ code: "23P01" });
  });

  it("pasif harici olay takvimi kapatmaz", async () => {
    const src = await addSource();
    await addExternal(src, "[2026-12-10,2026-12-12)", "p", false);
    expect(await blocks()).toEqual([]);
  });

  it("uygulama sahte rezervasyon/harici bloğu doğrudan yazamaz", async () => {
    const id = await insertReservation(db.sql, villaId, "[2027-01-01,2027-01-05)");
    // Bekleyen talep için blok yazılamaz.
    expect(
      await pgErrorCode(
        db.sql`INSERT INTO villa_blocks (villa_id, period, kind, reservation_id) VALUES (${villaId}, '[2027-01-01,2027-01-05)', 'reservation', ${id})`,
      ),
    ).toBe("23514");
    await confirm(id);
    expect(
      await pgErrorCode(
        db.sql`UPDATE villa_blocks SET period = '[2027-01-01,2027-01-10)' WHERE reservation_id = ${id}`,
      ),
    ).toBe("23514");
    expect(
      await pgErrorCode(
        db.sql`INSERT INTO villa_blocks (villa_id, period, kind, reservation_id) VALUES (${villaId}, '[2027-02-01,2027-02-05)', 'reservation', ${id})`,
      ),
    ).not.toBeNull();
  });

  it("rezervasyonu olan villa fiziksel olarak silinemez", async () => {
    await insertReservation(db.sql, villaId, "[2027-03-01,2027-03-05)");
    expect(await pgErrorCode(db.sql`DELETE FROM villas WHERE id = ${villaId}`)).toBe("23503");
  });

  it("EŞZAMANLI çakışan onaylardan yalnız biri kaydedilir", async () => {
    const ids = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        insertReservation(db.sql, villaId, `[2027-04-0${1 + (i % 2)},2027-04-08)`),
      ),
    );
    const attempts = ids.map((id) =>
      db.sql.begin(async (tx) => {
        await tx`SELECT pg_sleep(0.05)`;
        await confirm(id, tx as never);
      }),
    );
    const results = await Promise.allSettled(attempts);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results) {
      if (r.status === "rejected") expect((r.reason as { code: string }).code).toBe("23P01");
    }
  });
});

describe.skipIf(!TEST_DATABASE_URL)("rezervasyon durumu, kodu ve geçmişi", () => {
  let db: TestDatabase;
  let villaId: string;
  beforeAll(async () => {
    db = await createTestDatabase();
    villaId = await insertVilla(db.sql);
  });
  afterAll(() => db?.drop());

  let n = 0;
  const next = () => {
    n += 1;
    const day = String(n).padStart(2, "0");
    return `[2028-01-${day},2028-01-${String(n + 1).padStart(2, "0")})`;
  };

  it("kod otomatik üretilir: REZ-YYYY-NNNN, sıralı ve benzersiz", async () => {
    const a = await insertReservation(db.sql, villaId, next());
    const b = await insertReservation(db.sql, villaId, next());
    const rows = await db.sql<
      { code: string }[]
    >`SELECT code FROM reservations WHERE id IN (${a}, ${b}) ORDER BY code`;
    expect(rows[0]!.code).toMatch(/^REZ-\d{4}-0001$/);
    expect(rows[1]!.code).toMatch(/^REZ-\d{4}-0002$/);
  });

  it("kod her zaman veritabanınca üretilir; dışarıdan verilemez ve sonradan değiştirilemez", async () => {
    const id = await insertReservation(db.sql, villaId, next(), { code: "REZ-1999-0042" });
    const [row] = await db.sql<{ code: string }[]>`SELECT code FROM reservations WHERE id = ${id}`;
    expect(row!.code).not.toBe("REZ-1999-0042");
    expect(row!.code).toMatch(/^REZ-\d{4}-\d{4}$/);
    expect(
      await pgErrorCode(db.sql`UPDATE reservations SET code = 'REZ-1999-0001' WHERE id = ${id}`),
    ).toBe("42501");
  });

  it("ödeme alınmadan onay veritabanında da reddedilir", async () => {
    const id = await insertReservation(db.sql, villaId, next());
    expect(
      await pgErrorCode(db.sql`UPDATE reservations SET status = 'confirmed' WHERE id = ${id}`),
    ).toBe("23514");
    await recordPayment(db.sql, id, 400_000);
    await db.sql`UPDATE reservations SET status = 'confirmed' WHERE id = ${id}`;
    const [row] = await db.sql<
      { confirmedAt: Date | null }[]
    >`SELECT confirmed_at FROM reservations WHERE id = ${id}`;
    expect(row!.confirmedAt).not.toBeNull();
  });

  it.each([
    ["confirmed", "pending"],
    ["confirmed", "rejected"],
    ["rejected", "confirmed"],
    ["cancelled", "confirmed"],
    ["rejected", "cancelled"],
  ])("izin verilmeyen geçiş reddedilir: %s → %s", async (from, to) => {
    const id = await insertReservation(db.sql, villaId, next());
    await recordPayment(db.sql, id, 1);
    if (from === "confirmed")
      await db.sql`UPDATE reservations SET status = 'confirmed' WHERE id = ${id}`;
    else await db.sql`UPDATE reservations SET status = ${from} WHERE id = ${id}`;
    expect(await pgErrorCode(db.sql`UPDATE reservations SET status = ${to} WHERE id = ${id}`)).toBe(
      "23514",
    );
  });

  it("durum geçmişi işlemi yapan kullanıcı ile kaydedilir", async () => {
    const admin = { id: await insertUser(db.sql, "Admin@Example.com", "Admin") };
    const id = await insertReservation(db.sql, villaId, next());
    await db.sql.begin(async (tx) => {
      await tx`SELECT set_config('app.actor_id', ${admin.id}, true)`;
      await tx`SELECT set_config('app.status_reason', 'Misafir vazgeçti', true)`;
      await tx`UPDATE reservations SET status = 'cancelled' WHERE id = ${id}`;
    });
    const history = await db.sql<
      {
        fromStatus: string | null;
        toStatus: string;
        changedByUserId: string | null;
        reason: string | null;
      }[]
    >`
      SELECT from_status, to_status, changed_by_user_id, reason FROM reservation_status_history WHERE reservation_id = ${id} ORDER BY changed_at, from_status NULLS FIRST`;
    expect(history).toEqual([
      { fromStatus: null, toStatus: "pending", changedByUserId: null, reason: null },
      {
        fromStatus: "pending",
        toStatus: "cancelled",
        changedByUserId: admin.id,
        reason: "Misafir vazgeçti",
      },
    ]);
  });

  it("e-posta büyük/küçük harf duyarsız benzersizdir", async () => {
    expect(await pgErrorCode(insertUser(db.sql, "admin@EXAMPLE.com", "Admin 2"))).toBe("23505");
  });
});
