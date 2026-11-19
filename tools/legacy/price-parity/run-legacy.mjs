// Eski fiyat motorunu (tatilin-yeri-next/lib/price.engine.ts) senaryolar üzerinde
// çalıştırır ve sonuçları yeni domain testinin kullandığı fixture dosyasına yazar.
//
//   LEGACY_ROOT=~/tatilin-yeri-next TZ=Europe/Istanbul \
//     node --experimental-strip-types --import ./register.mjs run-legacy.mjs <çıktı.json>
//
// Eski motor yerel saat dilimine bağlı olduğu için TZ=Europe/Istanbul zorunludur.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = process.env.LEGACY_ROOT;
if (!root) throw new Error("LEGACY_ROOT tanımlı değil");
if (process.env.TZ !== "Europe/Istanbul") throw new Error("TZ=Europe/Istanbul olmalı");
const out = process.argv[2];
if (!out) throw new Error("çıktı dosyası verilmedi");

const engine = await import(pathToFileURL(path.join(root, "lib/price.engine.ts")).href);
const scenarios = JSON.parse(readFileSync(new URL("./scenarios.json", import.meta.url), "utf8"));
const rates = Object.fromEntries(Object.entries(scenarios.rates).map(([k, v]) => [k, Number(v)]));

const results = [];
for (const [villaKey, villa] of Object.entries(scenarios.villas)) {
  const prices = villa.prices.map((p) => ({
    start_date: p.start,
    end_date: p.end,
    price: p.price,
    currency: p.currency,
  }));
  const discounts = villa.discounts.map((x) => ({
    start_date: x.start,
    end_date: x.end,
    discount_type: x.type,
    discount_value: x.value,
    currency: x.currency,
  }));
  for (const [start, end] of scenarios.stays) {
    for (const currency of scenarios.currencies) {
      for (const heat of scenarios.poolHeating) {
        const g = engine.calculateGrandTotal({
          start,
          end,
          prices,
          currency,
          rates,
          cleaning_fee: villa.cleaning?.fee ?? 0,
          cleaning_currency: villa.cleaning?.currency ?? "TRY",
          cleaning_limit: villa.cleaning?.limit ?? 0,
          pool_heating_fee: villa.poolHeating?.fee ?? 0,
          pool_heating_currency: villa.poolHeating?.currency ?? "TRY",
          pool_heating_selected: heat,
          pool_heating_months: villa.poolHeating ? villa.poolHeating.months : null,
          discounts,
        });
        const prepayment = engine.calculatePrepayment(
          engine.accommodationBase(g.total, g.cleaning, g.poolHeating),
          scenarios.prepaymentPercent,
        );
        results.push({
          villa: villaKey,
          start,
          end,
          currency,
          poolHeating: heat,
          legacy: {
            available: g.priceAvailable,
            nights: g.nights,
            stay: g.stay,
            cleaning: g.cleaning,
            poolHeating: g.poolHeating,
            total: g.total,
            prepayment: g.priceAvailable ? prepayment : 0,
          },
        });
      }
    }
  }
}

writeFileSync(
  out,
  `${JSON.stringify({ generatedFrom: "tatilin-yeri-next/lib/price.engine.ts", scenarios, results }, null, 2)}\n`,
);
console.log(`${results.length} senaryo yazıldı → ${out}`);
