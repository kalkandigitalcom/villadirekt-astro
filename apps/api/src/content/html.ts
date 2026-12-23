import sanitize from "sanitize-html";

/**
 * ZENGİN METİN TEMİZLİĞİ (sayfa ve blog gövdesi). Kaydederken uygulanır; public site saklanan HTML'i
 * olduğu gibi basar. İzinli etiket ve öznitelik listesi dardır: betik, stil, olay öznitelikleri, iframe,
 * form ve gömülü görsel yoktur (görseller medya varlığıyla eklenir — izleme pikseli ve dış kaynak riski).
 * Bağlantılar yalnız http(s), mailto, tel ve site içi yol; yeni sekmede açılan bağlantıya noopener eklenir.
 */
const OPTIONS: sanitize.IOptions = {
  allowedTags: [
    "p",
    "br",
    "strong",
    "b",
    "em",
    "i",
    "u",
    "s",
    "h2",
    "h3",
    "h4",
    "ul",
    "ol",
    "li",
    "blockquote",
    "a",
    "hr",
    "table",
    "thead",
    "tbody",
    "tr",
    "th",
    "td",
    "code",
    "pre",
  ],
  allowedAttributes: {
    a: ["href", "title", "target", "rel"],
    th: ["scope"],
    td: ["colspan", "rowspan"],
  },
  allowedSchemes: ["http", "https", "mailto", "tel"],
  allowedSchemesAppliedToAttributes: ["href"],
  allowProtocolRelative: false,
  disallowedTagsMode: "discard",
  transformTags: {
    // Başlık hiyerarşisi: sayfanın h1'i başlıktır; gövdedeki h1 h2'ye indirilir (SEO).
    h1: "h2",
    a: (tagName, attribs) => {
      const out: Record<string, string> = {};
      if (attribs["href"]) out["href"] = attribs["href"];
      if (attribs["title"]) out["title"] = attribs["title"];
      if (attribs["target"] === "_blank") {
        out["target"] = "_blank";
        out["rel"] = "noopener noreferrer";
      }
      return { tagName, attribs: out };
    },
  },
  exclusiveFilter: (frame) => frame.tag === "a" && !frame.attribs["href"] && !frame.text.trim(),
};

export function sanitizeRichText(html: string | null | undefined): string | null {
  if (html === null || html === undefined) return null;
  const clean = sanitize(html, OPTIONS).trim();
  return clean === "" ? null : clean;
}

/** Düz metin özeti (meta açıklaması yoksa): etiketsiz, boşlukları sadeleştirilmiş, en fazla `max` karakter. */
export function plainExcerpt(html: string | null | undefined, max = 160): string | null {
  if (!html) return null;
  // Blok sonları boşluğa dönsün (paragraflar birbirine yapışmasın); varlıklar düz metne çözülür.
  const text = sanitize(html.replace(/<\/(p|h[1-6]|li|td|th|blockquote)>|<br\s*\/?>/gi, "$& "), {
    allowedTags: [],
    allowedAttributes: {},
  })
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return null;
  return text.length <= max ? text : `${text.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

const esc = (t: string) =>
  t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Saklanan açıklamayı güvenli HTML'e çevirir. Editörle yazılmış değer HTML'dir ve yeniden temizlenir; eski düz
 * metin değer (boş satırla ayrılmış paragraflar) kaçışlanıp paragraflara bölünür. Veritabanındaki değer değişmez.
 */
export function richTextFromStored(value: string | null | undefined): string | null {
  if (!value || !value.trim()) return null;
  if (/^\s*</.test(value)) return sanitizeRichText(value);
  const html = value
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  return html || null;
}
