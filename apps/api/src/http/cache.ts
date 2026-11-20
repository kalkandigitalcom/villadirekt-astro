import type { Redis } from "ioredis";

/**
 * Public önbellek sürümleri. Public uçlar (Faz 8) önbellek anahtarına bu sürümleri ekler;
 * admin bir kaydı değiştirince ilgili sürüm artar ve eski önbellek kendiliğinden geçersiz olur.
 * Etiketler: regions, catalog, villas, villa:<id>, redirects.
 */
export async function bumpCache(redis: Redis, ...tags: string[]) {
  if (tags.length === 0) return;
  const pipeline = redis.multi();
  for (const tag of new Set(tags)) pipeline.incr(`cv:${tag}`);
  await pipeline.exec();
}
