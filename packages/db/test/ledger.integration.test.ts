import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MIGRATIONS_FOLDER, runMigrations } from "../src/migrate.ts";
import {
  createTestDatabase,
  insertReservation,
  insertVilla,
  pgErrorCode,
  TEST_DATABASE_URL,
  type TestDatabase,
} from "./harness.ts";

/**
 * İki "yapılmış" ödeme alanı (0013): yönetici yapılmış ön ödeme ve yapılmış kapıda ödemeyi ayrı girer;
 * toplam alınan tutar her zaman ikisinin toplamıdır. Ödeme defteri ve depozito hareketleri kapalı.
 */
describe.skipIf(!TEST_DATABASE_URL)(
  "alınan tutar = yapılmış ön ödeme + yapılmış kapıda ödeme",
  () => {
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
        await db.sql<{ paid: number; pre: number; arrival: number }[]>`
        SELECT paid_try_minor::int AS paid, prepayment_paid_try_minor::int AS pre,
               on_arrival_paid_try_minor::int AS arrival FROM reservations WHERE id = ${id}`
      )[0]!;

    beforeAll(async () => {
      db = await createTestDatabase();
      villaId = await insertVilla(db.sql);
    });
    afterAll(() => db?.drop());

    it("toplam alınan iki alanın toplamıdır; doğrudan yazılan toplam yok sayılır; yeni rezervasyon 0", async () => {
      const id = await insertReservation(db.sql, villaId, next());
      expect(await amounts(id)).toEqual({ paid: 0, pre: 0, arrival: 0 });
      await db.sql`UPDATE reservations SET prepayment_paid_try_minor = 150050 WHERE id = ${id}`;
      expect(await amounts(id)).toEqual({ paid: 150_050, pre: 150_050, arrival: 0 });
      await db.sql`UPDATE reservations SET on_arrival_paid_try_minor = 999 WHERE id = ${id}`;
      expect(await amounts(id)).toEqual({ paid: 151_049, pre: 150_050, arrival: 999 });
      await db.sql`UPDATE reservations SET paid_try_minor = 1 WHERE id = ${id}`;
      expect((await amounts(id)).paid).toBe(151_049);
    });

    it("eksi tutar girilemez; onaylı rezervasyonda alınan sıfırlanamaz", async () => {
      const id = await insertReservation(db.sql, villaId, next());
      expect(
        await pgErrorCode(
          db.sql`UPDATE reservations SET prepayment_paid_try_minor = -1 WHERE id = ${id}`,
        ),
      ).toBe("23514");
      expect(
        await pgErrorCode(db.sql`UPDATE reservations SET status = 'confirmed' WHERE id = ${id}`),
      ).toBe("23514");
      await db.sql`UPDATE reservations SET on_arrival_paid_try_minor = 1000 WHERE id = ${id}`;
      await db.sql`UPDATE reservations SET status = 'confirmed' WHERE id = ${id}`;
      expect(
        await pgErrorCode(
          db.sql`UPDATE reservations SET on_arrival_paid_try_minor = 0 WHERE id = ${id}`,
        ),
      ).toBe("23514");
    });

    it("kaldırılan yapılar yok: ödeme defteri, depozito hareketleri, özel fiyat, otomatik ret süresi (0015)", async () => {
      const [t] = await db.sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM information_schema.tables WHERE table_name = 'reservation_payments'`;
      expect(t!.n).toBe(0);
      const cols = await db.sql<{ column_name: string }[]>`
        SELECT column_name FROM information_schema.columns
         WHERE table_name = 'reservations' AND column_name IN ('deposit_received_try_minor',
           'deposit_returned_try_minor', 'deposit_withheld_try_minor', 'custom_price', 'custom_price_note',
           'expires_at')`;
      expect(cols).toEqual([]);
      const [f] = await db.sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM pg_proc WHERE proname IN ('reservation_payments_guard', 'reservation_payments_apply')`;
      expect(f!.n).toBe(0);
    });

    it("silinmiş villaya rezervasyon girilemez", async () => {
      const v = await insertVilla(db.sql);
      await db.sql`UPDATE villas SET deleted_at = now() WHERE id = ${v}`;
      expect(await pgErrorCode(insertReservation(db.sql, v, next()))).toBe("23514");
    });
  },
);

/**
 * Güncelleme (0010) mevcut veriyi korur: defterle alınmış tutar "yapılmış ön ödeme"ye aktarılır, alınan tutar
 * ve onay durumu değişmez, defter satırları silinmez.
 */
describe.skipIf(!TEST_DATABASE_URL)(
  "0010–0013 geçişi: defterdeki ve elle girilmiş ödemeler korunur",
  () => {
    it("0009'a kadar kurulmuş veritabanında defter ödemesi olan onaylı rezervasyon", async () => {
      const admin = postgres(TEST_DATABASE_URL!, { max: 1, onnotice: () => undefined });
      const name = `villa_m_${Date.now().toString(36)}`;
      const dir = await mkdtemp(join(tmpdir(), "mig-"));
      await admin.unsafe(`CREATE DATABASE ${name}`);
      const url = new URL(TEST_DATABASE_URL!);
      url.pathname = `/${name}`;
      const sql = postgres(url.toString(), { max: 1, onnotice: () => undefined });
      try {
        // 0010 öncesi migration klasörü
        await cp(MIGRATIONS_FOLDER, dir, { recursive: true });
        // 0010 ve sonrası çıkarılır (yeni migration'lar eklendikçe test bozulmasın diye sıra numarasıyla).
        const journalPath = join(dir, "meta", "_journal.json");
        const journal = JSON.parse(await readFile(journalPath, "utf8")) as {
          entries: { idx: number; tag: string }[];
        };
        for (const e of journal.entries.filter((e) => e.idx >= 10))
          await rm(join(dir, `${e.tag}.sql`));
        journal.entries = journal.entries.filter((e) => e.idx < 10);
        await writeFile(journalPath, JSON.stringify(journal));
        await runMigrations(url.toString(), dir);

        const [villa] = await sql<
          { id: string }[]
        >`INSERT INTO villas (real_title) VALUES ('Eski Villa') RETURNING id`;
        const mk = async (range: string) =>
          (
            await sql<
              { id: string }[]
            >`INSERT INTO reservations (villa_id, stay, source, guest_name, phone, quote_currency, accommodation_try_minor, total_try_minor)
            VALUES (${villa!.id}, ${range}::daterange, 'admin', 'Eski Misafir', '+905320000000', 'TRY', 100000, 100000) RETURNING id`
          )[0]!.id;
        const withLedger = await mk("[2029-05-01,2029-05-03)");
        const untouched = await mk("[2029-05-10,2029-05-12)");
        // 0009 sonrası formdan girilmiş yapılmış ödeme (o zaman alınan tutara yansımıyordu)
        const manual = await mk("[2029-05-20,2029-05-22)");
        await sql`UPDATE reservations SET on_arrival_paid_try_minor = 12345 WHERE id = ${manual}`;
        await sql`INSERT INTO reservation_payments (reservation_id, kind, amount_try_minor, received_on)
                VALUES (${withLedger}, 'payment', 30000, '2029-04-01'), (${withLedger}, 'payment', 20000, '2029-04-02')`;
        await sql`UPDATE reservations SET status = 'confirmed' WHERE id = ${withLedger}`;

        // 0010 + 0011 + 0012 (0013 sonra ayrı uygulanır)
        await cp(
          join(MIGRATIONS_FOLDER, "0010_remove_payment_ledger.sql"),
          join(dir, "0010_remove_payment_ledger.sql"),
        );
        await cp(
          join(MIGRATIONS_FOLDER, "0011_recompute_paid.sql"),
          join(dir, "0011_recompute_paid.sql"),
        );
        await cp(
          join(MIGRATIONS_FOLDER, "0012_single_paid_amount.sql"),
          join(dir, "0012_single_paid_amount.sql"),
        );
        const full = JSON.parse(
          await readFile(join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8"),
        ) as { entries: { idx: number; tag: string }[] };
        // 0012'ye kadar (sonraki migration'lar bu testin kapsamı dışında; yenileri eklendikçe bozulmasın).
        await writeFile(
          journalPath,
          JSON.stringify({ ...full, entries: full.entries.filter((e) => e.idx <= 12) }),
        );
        await runMigrations(url.toString(), dir);

        const rows = await sql<
          { id: string; status: string; paid: number; pre: number; arrival: number }[]
        >`
        SELECT id, status, paid_try_minor::int AS paid, prepayment_paid_try_minor::int AS pre,
               on_arrival_paid_try_minor::int AS arrival FROM reservations ORDER BY lower(stay)`;
        expect(rows).toEqual([
          { id: withLedger, status: "confirmed", paid: 50000, pre: 50000, arrival: 0 },
          { id: untouched, status: "pending", paid: 0, pre: 0, arrival: 0 },
          { id: manual, status: "pending", paid: 12345, pre: 0, arrival: 12345 },
        ]);
        const [ledger] = await sql<
          { n: number }[]
        >`SELECT count(*)::int AS n FROM reservation_payments`;
        expect(ledger!.n).toBe(2);
        // sonraki güncellemeler alınan tutarı korur
        await sql`UPDATE reservations SET guest_name = 'Eski Misafir 2' WHERE id = ${withLedger}`;
        const [after] = await sql<
          { paid: number }[]
        >`SELECT paid_try_minor::int AS paid FROM reservations WHERE id = ${withLedger}`;
        expect(after!.paid).toBe(50000);
        // 0012 döneminde alınan tutar tek alan olarak doğrudan güncellenmişti (iki alanla tutmuyor)
        await sql`UPDATE reservations SET paid_try_minor = 60000 WHERE id = ${withLedger}`;
        await sql`UPDATE reservations SET paid_try_minor = 7000 WHERE id = ${untouched}`;

        await runMigrations(url.toString()); // 0013: tutmayan satırlarda alınanın tamamı ön ödemeye; 0014; 0015
        const after13 = await sql<
          { id: string; status: string; paid: number; pre: number; arrival: number }[]
        >`
        SELECT id, status, paid_try_minor::int AS paid, prepayment_paid_try_minor::int AS pre,
               on_arrival_paid_try_minor::int AS arrival FROM reservations ORDER BY lower(stay)`;
        expect(after13).toEqual([
          { id: withLedger, status: "confirmed", paid: 60000, pre: 60000, arrival: 0 },
          { id: untouched, status: "pending", paid: 7000, pre: 7000, arrival: 0 },
          { id: manual, status: "pending", paid: 12345, pre: 0, arrival: 12345 }, // zaten tutuyordu
        ]);
        // 0013 sonrası toplam iki alandan hesaplanır
        await sql`UPDATE reservations SET on_arrival_paid_try_minor = 5000 WHERE id = ${withLedger}`;
        const [sum] = await sql<
          { paid: number }[]
        >`SELECT paid_try_minor::int AS paid FROM reservations WHERE id = ${withLedger}`;
        expect(sum!.paid).toBe(65000);
        // 0014: mevcut kayıtlarda özel indirim 0, tutarlar değişmez; eksi indirim girilemez
        const disc = await sql<{ owner: number; company: number; total: number }[]>`
        SELECT owner_discount_try_minor::int AS owner, company_discount_try_minor::int AS company,
               total_try_minor::int AS total FROM reservations ORDER BY lower(stay)`;
        expect(disc).toEqual([
          { owner: 0, company: 0, total: 100000 },
          { owner: 0, company: 0, total: 100000 },
          { owner: 0, company: 0, total: 100000 },
        ]);
        expect(
          await pgErrorCode(
            sql`UPDATE reservations SET company_discount_try_minor = -1 WHERE id = ${manual}`,
          ),
        ).toBe("23514");
      } finally {
        await sql.end({ timeout: 5 });
        await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
        await admin.end({ timeout: 5 });
        await rm(dir, { recursive: true, force: true });
      }
    });
  },
);
