import { useRef, useState } from "react";
import { Button } from "../../components/ui.tsx";

/**
 * Basit zengin metin alanı: HTML metni + temel biçim düğmeleri. Sunucu kaydederken izinli etiketlere göre
 * temizler (betik, stil, olay öznitelikleri, iframe ve görsel atılır). Önizleme betiksiz, korumalı
 * (sandbox) bir çerçevede gösterilir; yazılan HTML panelde hiçbir zaman çalıştırılmaz.
 */
const TOOLS: { label: string; title: string; wrap: [string, string] }[] = [
  { label: "B", title: "Kalın", wrap: ["<strong>", "</strong>"] },
  { label: "I", title: "İtalik", wrap: ["<em>", "</em>"] },
  { label: "H2", title: "Ara başlık", wrap: ["<h2>", "</h2>"] },
  { label: "H3", title: "Alt başlık", wrap: ["<h3>", "</h3>"] },
  { label: "¶", title: "Paragraf", wrap: ["<p>", "</p>"] },
  { label: "• Liste", title: "Madde işaretli liste", wrap: ["<ul>\n  <li>", "</li>\n</ul>"] },
  { label: "“ ”", title: "Alıntı", wrap: ["<blockquote>", "</blockquote>"] },
];

export function RichTextField({
  label,
  value,
  onChange,
  error,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string | undefined;
  disabled?: boolean | undefined;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(false);
  const wrap = (before: string, after: string) => {
    const el = area.current;
    if (!el) return;
    const { selectionStart: s, selectionEnd: e } = el;
    const next = value.slice(0, s) + before + value.slice(s, e) + after + value.slice(e);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(s + before.length, e + before.length);
    });
  };
  const link = () => {
    const href = window.prompt("Bağlantı adresi (https://… veya /tr/…)");
    if (!href) return;
    const safe = /^(https?:\/\/|\/|mailto:|tel:)/.test(href) ? href.replace(/"/g, "%22") : null;
    if (!safe) return;
    wrap(`<a href="${safe}">`, "</a>");
  };
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      {!disabled ? (
        <div className="row rte-tools" role="toolbar" aria-label={`${label} biçimlendirme`}>
          {TOOLS.map((t) => (
            <Button
              key={t.label}
              size="sm"
              variant="ghost"
              title={t.title}
              onClick={() => wrap(...t.wrap)}
              disabled={preview}
            >
              {t.label}
            </Button>
          ))}
          <Button size="sm" variant="ghost" title="Bağlantı" onClick={link} disabled={preview}>
            Bağlantı
          </Button>
          <Button
            size="sm"
            variant={preview ? "primary" : "secondary"}
            onClick={() => setPreview((p) => !p)}
          >
            {preview ? "Düzenle" : "Önizle"}
          </Button>
        </div>
      ) : null}
      {preview ? (
        <iframe
          className="rte-preview"
          title={`${label} önizleme`}
          sandbox=""
          srcDoc={`<!doctype html><meta charset="utf-8"><style>body{font:15px/1.6 system-ui;margin:12px}</style>${value}`}
        />
      ) : (
        <textarea
          ref={area}
          className="rte-input"
          rows={14}
          value={value}
          disabled={disabled}
          aria-label={label}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {error ? (
        <span className="field-msg" role="alert">
          {error}
        </span>
      ) : (
        <span className="field-hint">
          Kayıtta güvenli olmayan etiketler (betik, stil, iframe, görsel) temizlenir.
        </span>
      )}
    </div>
  );
}
