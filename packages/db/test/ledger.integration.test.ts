import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  asActor,
  createTestDatabase,
  insertReservation,
  insertUser,
  insertVilla,
  pgErrorCode,
  recordPayment,
  TEST_DATABASE_URL,
  type TestDatabase,
} from "./harness.ts";

/** ÖDEME DEFTERİ (ADR 0013) — veritabanı garantileri. */
describe.skipIf(!TEST_DATABASE_URL)("ödeme defteri", () => {
  let db: TestDatabase;
  let villaId: string;
  let day = 1;
  const next = () => {
    const n = day;
    day += 2;
    return `[2029-03-${String(n).padStart(2, "0")},2029-03-${String(n + 1).padStart(2, "0")})`;
  };
  const amounts = async (id: string) =>
    (
      await db.sql<{ paid: number; received: number; returned: number; withheld: number }[]>`
        SELECT paid_try_minor::int AS paid, deposit_received_try_minor::int AS received,
               deposit_returned_try_minor::int AS returned, deposit_withheld_try_minor::int AS withheld
          FROM reservations WHERE id = ${id}`
    )[0]!;

  beforeAll(async () => {
    db = await createTestDatabase();
    villaId = await insertVilla(db.sql);
  });
  afterAll(() => db?.drop());

  it("alınan tutar ve depozito yalnız defterden hesaplanır; iptal edilen kayıt düşer", async () => {
    const id = await insertReservation(db.sql, villaId, next());
    await recordPayment(db.sql, id, 150_000);
    const second = await recordPayment(db.sql, id, 50_050);
    await recordPayment(db.sql, id, 20_000, "refund");
    await recordPayment(db.sql, id, 300_000, "deposit_received");
    await recordPayment(db.sql, id, 250_000, "deposit_returned");
    await recordPayment(db.sql, id, 50_000, "deposit_withheld");
    expect(await amounts(id)).toEqual({
      paid: 180_050,
      received: 300_000,
      returned: 250_000,
      withheld: 50_000,
    });
    await db.sql`UPDATE reservation_payments SET voided_at = now(), void_reason = 'Mükerrer kayıt' WHERE id = ${second}`;
    expect((await amounts(id)).paid).toBe(130_000);
  });

  it("tutar alanları doğrudan değiştirilemez; yeni rezervasyon sıfır bakiyeyle başlar", async () => {
    const id = await insertReservation(db.sql, villaId, next());
    expect(
      await pgErrorCode(db.sql`UPDATE reservations SET paid_try_minor = 999 WHERE id = ${id}`),
    ).toBe("42501");
    expect(await pgErrorCode(insertReservation(db.sql, villaId, next(), { paidTryMinor: 5 }))).toBe(
      "42501",
    );
  });

  it("defter ekleme-yalnız: silinemez, tutarı değiştirilemez, iki kez iptal edilemez, gerekçesiz iptal edilemez", async () => {
    const id = await insertReservation(db.sql, villaId, next());
    const pay = await recordPayment(db.sql, id, 1_000);
    expect(await pgErrorCode(db.sql`DELETE FROM reservation_payments WHERE id = ${pay}`)).toBe(
      "42501",
    );
    expect(
      await pgErrorCode(
        db.sql`UPDATE reservation_payments SET amount_try_minor = 1 WHERE id = ${pay}`,
      ),
    ).toBe("42501");
    expect(
      await pgErrorCode(
        db.sql`UPDATE reservation_payments SET voided_at = now() WHERE id = ${pay}`,
      ),
    ).toBe("23514");
    await db.sql`UPDATE reservation_payments SET voided_at = now(), void_reason = 'Hatalı' WHERE id = ${pay}`;
    expect(
      await pgErrorCode(
        db.sql`UPDATE reservation_payments SET voided_at = now(), void_reason = 'Tekrar' WHERE id = ${pay}`,
      ),
    ).toBe("42501");
    expect(await pgErrorCode(recordPayment(db.sql, id, 0))).toBe("23514");
  });

  it("iade alınandan fazla olamaz; depozito iadesi alınan depozitoyu aşamaz", async () => {
    const id = await insertReservation(db.sql, villaId, next());
    await recordPayment(db.sql, id, 1_000);
    expect(await pgErrorCode(recordPayment(db.sql, id, 1_001, "refund"))).toBe("23514");
    await recordPayment(db.sql, id, 500, "deposit_received");
    expect(await pgErrorCode(recordPayment(db.sql, id, 501, "deposit_returned"))).toBe("23514");
  });

  it("onaylı rezervasyonun tek tahsilatı iptal edilemez / tamamı iade edilemez (önce rezervasyon iptal edilir)", async () => {
    const id = await insertReservation(db.sql, villaId, next());
    const pay = await recordPayment(db.sql, id, 1_000);
    await db.sql`UPDATE reservations SET status = 'confirmed' WHERE id = ${id}`;
    expect(
      await pgErrorCode(
        db.sql`UPDATE reservation_payments SET voided_at = now(), void_reason = 'Hata' WHERE id = ${pay}`,
      ),
    ).toBe("23514");
    expect(await pgErrorCode(recordPayment(db.sql, id, 1_000, "refund"))).toBe("23514");
    await db.sql`UPDATE reservations SET status = 'cancelled' WHERE id = ${id}`;
    await recordPayment(db.sql, id, 1_000, "refund");
    expect((await amounts(id)).paid).toBe(0);
  });

  it("kaydı yapan ve iptal eden kişi veritabanınca yazılır", async () => {
    const user = await insertUser(db.sql, "kasa@example.com");
    const id = await insertReservation(db.sql, villaId, next());
    const pay = await asActor(db.sql, user, async (tx) => {
      const [row] = await tx<{ id: string }[]>`
        INSERT INTO reservation_payments (reservation_id, kind, amount_try_minor, received_on, recorded_by_user_id)
        VALUES (${id}, 'payment', 100, CURRENT_DATE, gen_random_uuid()) RETURNING id`;
      return row!.id;
    });
    await asActor(
      db.sql,
      user,
      (tx) =>
        tx`UPDATE reservation_payments SET voided_at = now(), void_reason = 'Yanlış' WHERE id = ${pay}`,
    );
    const [row] = await db.sql<{ recordedByUserId: string; voidedByUserId: string }[]>`
      SELECT recorded_by_user_id, voided_by_user_id FROM reservation_payments WHERE id = ${pay}`;
    expect(row).toEqual({ recordedByUserId: user, voidedByUserId: user });
  });

  it("eşzamanlı tahsilatlar kaybolmaz (rezervasyon satırı kilidi)", async () => {
    const id = await insertReservation(db.sql, villaId, next());
    await Promise.all(Array.from({ length: 8 }, () => recordPayment(db.sql, id, 1_250)));
    expect((await amounts(id)).paid).toBe(10_000);
  });

  it("silinmiş villaya rezervasyon girilemez", async () => {
    const v = await insertVilla(db.sql);
    await db.sql`UPDATE villas SET deleted_at = now() WHERE id = ${v}`;
    expect(await pgErrorCode(insertReservation(db.sql, v, next()))).toBe("23514");
  });
});
