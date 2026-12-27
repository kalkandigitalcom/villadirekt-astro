/** Blog yazısının HTML'i (API'de temizlenmiş): ara başlıklara bağlantı kimliği, içindekiler listesi ve okuma süresi. */
export interface PostBody {
  html: string;
  toc: { id: string; text: string }[];
  minutes: number;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " " };
const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&(amp|lt|gt|quot|nbsp);/g, (_, n: string) => ENTITIES[n] ?? "")
    .replace(/\s+/g, " ")
    .trim();

export function postBody(body: string): PostBody {
  const toc: PostBody["toc"] = [];
  const html = body.replace(/<h2(?:\s[^>]*)?>([\s\S]*?)<\/h2>/g, (whole: string, inner: string) => {
    const text = plain(inner);
    if (!text) return whole;
    const id = `b-${toc.length + 1}`;
    toc.push({ id, text });
    return `<h2 id="${id}">${inner}</h2>`;
  });
  const words = plain(body).split(" ").filter(Boolean).length;
  return { html, toc, minutes: Math.max(1, Math.round(words / 200)) };
}
