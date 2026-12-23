/** Eski düz metin değerini (paragraflar boş satırla ayrılmış) editörün okuyacağı HTML'e çevirir; HTML ise aynen döner. */
export function toEditorHtml(value: string | null | undefined): string {
  const v = value ?? "";
  if (!v.trim()) return "";
  if (/^\s*</.test(v)) return v;
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return v
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
}
