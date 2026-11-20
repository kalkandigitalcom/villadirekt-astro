/**
 * YouTube video kimliği. Admin villaya video eklerken bağlantıyı olduğu gibi
 * yapıştırır; sistem yalnız 11 karakterlik kimliği saklar (gömme adresi buradan
 * güvenle üretilir, dışarıdan gelen HTML/iframe kabul edilmez).
 */
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

export function isYoutubeVideoId(value: string): boolean {
  return VIDEO_ID.test(value);
}

/** Kimlik veya bağlantı → kimlik; tanınmazsa null. */
export function parseYoutubeVideoId(raw: string | null | undefined): string | null {
  const value = (raw ?? "").trim();
  if (VIDEO_ID.test(value)) return value;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.replace(/^(www|m)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = url.pathname.slice(1).split("/")[0] ?? null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id =
      url.searchParams.get("v") ??
      url.pathname.match(/^\/(?:embed|shorts|live)\/([^/?]+)/)?.[1] ??
      null;
  }
  return id && VIDEO_ID.test(id) ? id : null;
}

/** Gizlilik dostu gömme adresi (çerezsiz alan adı). */
export function youtubeEmbedUrl(videoId: string): string {
  if (!VIDEO_ID.test(videoId)) throw new Error("Geçersiz YouTube video kimliği");
  return `https://www.youtube-nocookie.com/embed/${videoId}`;
}
