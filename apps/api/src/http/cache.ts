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

/**
 * Sürüm etiketli JSON önbelleği. Anahtar, etiketlerin güncel sürümlerini içerir: admin `bumpCache` ile bir
 * etiketi artırınca eski girdiler okunmaz olur ve TTL ile kendiliğinden silinir. Redis erişilemezse hesaplanan
 * değer doğrudan döner (önbellek bir hızlandırıcıdır; doğruluk veritabanındadır).
 */
export async function cachedJson<T>(
  redis: Redis,
  opts: { name: string; tags: string[]; params?: string; ttlSeconds?: number },
  compute: () => Promise<T>,
): Promise<T> {
  let key: string | null;
  try {
    const versions = opts.tags.length ? await redis.mget(...opts.tags.map((t) => `cv:${t}`)) : [];
    key = `pc:${opts.name}:${versions.map((v) => v ?? "0").join(".")}:${opts.params ?? ""}`;
    const hit = await redis.get(key);
    if (hit !== null) return JSON.parse(hit) as T;
  } catch (error) {
    cacheWarning("read", error);
    key = null;
  }
  const value = await compute();
  if (key !== null) {
    try {
      await redis.set(key, JSON.stringify(value), "EX", opts.ttlSeconds ?? 300);
    } catch (error) {
      cacheWarning("write", error); // değer yine doğru; yalnız hızlandırma kaybı
    }
  }
  return value;
}

function cacheWarning(op: string, error: unknown) {
  console.warn(
    JSON.stringify({
      level: "warn",
      msg: "public cache unavailable",
      op,
      error: (error as Error).message,
    }),
  );
}
