import { exchangeRateHistory, exchangeRates } from "@villa/db/schema";
import { eq } from "drizzle-orm";
import { bumpCache } from "../http/cache.ts";
import { HttpError } from "../integrations/http.ts";
import { deviates, parseTcmb, TCMB_CURRENCIES, TCMB_URL } from "../integrations/tcmb.ts";
import type { JobDefinition, JobServices } from "./runner.ts";

/**
 * TCMB kur senkronu (tek transaction).
 * - Kur değişmediyse geçmişe yeni satır eklenmez (idempotent; gün içinde tekrar çalışabilir).
 * - %20'den fazla sapma → o para birimi atlanır (diğerleri yazılır); iş "başarısız" ve sapma koduyla
 *   kaydedilir ki fark edilsin; admin kuru elle girebilir.
 * - Manuel kur aktifse etkin kur değişmez; yalnız son TCMB kuru saklanır (karar 2026-11-20).
 * - Rezervasyonlar kayıt anındaki kuru sakladığı için yeni kur mevcut rezervasyonları değiştirmez.
 */
export async function refreshTcmb(services: JobServices) {
  const { db, http, now } = services;
  let res;
  try {
    res = await http(TCMB_URL, {
      timeoutMs: 15_000,
      maxBytes: 512 * 1024,
      maxRedirects: 2,
      headers: { accept: "application/xml, text/xml" },
    });
  } catch (err) {
    throw new Error(err instanceof HttpError ? `tcmb_${err.code}` : "tcmb_network", { cause: err });
  }
  if (res.status !== 200) throw new Error(`tcmb_http_${res.status}`);
  const bulletin = parseTcmb(res.text());
  const fetchedAt = now();
  const changed: string[] = [];
  const rejected: string[] = [];
  const kept: string[] = [];
  await db.transaction(async (tx) => {
    for (const currency of TCMB_CURRENCIES) {
      const rate = bulletin.rates[currency];
      const [current] = await tx
        .select()
        .from(exchangeRates)
        .where(eq(exchangeRates.currency, currency))
        .for("update");
      if (current?.tcmbRate && Number(current.tcmbRate) === Number(rate)) continue;
      if (deviates(current?.tcmbRate ?? null, rate)) {
        rejected.push(currency);
        continue;
      }
      if (!current)
        await tx.insert(exchangeRates).values({
          currency,
          rate,
          source: "tcmb",
          fetchedAt,
          tcmbRate: rate,
          tcmbFetchedAt: fetchedAt,
        });
      else if (current.source === "manual") {
        // Manuel kur aktif: etkin kura dokunulmaz; yalnız son TCMB kuru saklanır (geri dönüş için).
        await tx
          .update(exchangeRates)
          .set({ tcmbRate: rate, tcmbFetchedAt: fetchedAt })
          .where(eq(exchangeRates.currency, currency));
        kept.push(currency);
      } else
        await tx
          .update(exchangeRates)
          .set({ rate, fetchedAt, tcmbRate: rate, tcmbFetchedAt: fetchedAt })
          .where(eq(exchangeRates.currency, currency));
      await tx.insert(exchangeRateHistory).values({ currency, rate, source: "tcmb", fetchedAt });
      changed.push(currency);
    }
  });
  if (changed.length > 0) await bumpCache(services.redis, "villas");
  if (rejected.length > 0)
    throw Object.assign(new Error("tcmb_deviation"), {
      code: `tcmb_deviation_${rejected.join("_").toLowerCase()}`,
    });
  return {
    bulletinDate: bulletin.date,
    changed,
    manualKept: kept,
    unchanged: TCMB_CURRENCIES.filter((c) => !changed.includes(c)),
  };
}

export const tcmbJob: JobDefinition = {
  name: "tcmb-rates",
  description: "TCMB günlük döviz kurlarını günceller",
  schedule: "15 6,13 * * *",
  run: refreshTcmb,
};
