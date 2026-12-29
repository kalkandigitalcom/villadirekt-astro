import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import { toEditorHtml } from "./rich-html.ts";

/**
 * Görsel metin editörü (Tiptap): yazarken biçim doğrudan görünür, HTML gösterilmez. Kaydedilen değer HTML'dir;
 * sunucu kaydederken izinli etiketlere göre yeniden temizler. Görsel ve video gömme bilerek yoktur.
 * Eski düz metin değerler açılışta paragraflara çevrilerek gösterilir; kullanıcı değiştirmedikçe değer aynı kalır.
 */

const ICONS: Record<string, ReactNode> = {
  undo: <path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />,
  redo: <path d="m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />,
  bold: <path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zm0 7h7a3.5 3.5 0 0 1 0 7H7z" />,
  italic: <path d="M19 4h-9M14 20H5M15 4 9 20" />,
  underline: <path d="M6 4v6a6 6 0 0 0 12 0V4M4 20h16" />,
  link: (
    <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
  ),
  table: <path d="M3 5h18v14H3zM3 10h18M3 15h18M9 5v14M15 5v14" />,
  quote: <path d="M7 7H4v5h3v1a3 3 0 0 1-3 3M17 7h-3v5h3v1a3 3 0 0 1-3 3M7 7v5M17 7v5" />,
  bullet: <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />,
  ordered: <path d="M10 6h10M10 12h10M10 18h10M4 5h1v4M4 9h2M4 15h2l-2 3h2" />,
  outdent: <path d="M21 5H3M21 19H3M21 12h-9M7 9l-3 3 3 3" />,
  indent: <path d="M21 5H3M21 19H3M21 12h-9M4 9l3 3-3 3" />,
};

function Icon({ name }: { name: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  );
}

function Tool({
  icon,
  title,
  onClick,
  active,
  disabled,
}: {
  icon: string;
  title: string;
  onClick: () => void;
  active?: boolean | undefined;
  disabled?: boolean | undefined;
}) {
  return (
    <button
      type="button"
      className={`re-btn${active ? " is-active" : ""}`}
      title={title}
      aria-label={title}
      {...(active !== undefined ? { "aria-pressed": active } : {})}
      disabled={disabled}
      // Odak editörde kalsın (seçim kaybolmasın).
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      <Icon name={icon} />
    </button>
  );
}

function TextTool({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="re-btn re-text"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

const SAFE_HREF = /^(https?:\/\/|\/|mailto:|tel:)/i;

function Toolbar({ editor, label }: { editor: Editor; label: string }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      block: e.isActive("heading", { level: 2 })
        ? "h2"
        : e.isActive("heading", { level: 3 })
          ? "h3"
          : "p",
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      link: e.isActive("link"),
      href: (e.getAttributes("link")["href"] as string | undefined) ?? "",
      quote: e.isActive("blockquote"),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      table: e.isActive("table"),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
      canSink: e.can().sinkListItem("listItem"),
      canLift: e.can().liftListItem("listItem"),
    }),
  });
  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState("");
  const [linkErr, setLinkErr] = useState<string | null>(null);
  const linkId = useId();
  const linkInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (linkOpen) linkInput.current?.focus();
  }, [linkOpen]);

  const openLink = () => {
    setHref(s.href);
    setLinkErr(null);
    setLinkOpen((o) => !o);
  };
  const applyLink = () => {
    const v = href.trim();
    const chain = editor.chain().focus().extendMarkRange("link");
    if (!v) {
      chain.unsetLink().run();
      setLinkOpen(false);
      return;
    }
    if (!SAFE_HREF.test(v)) {
      setLinkErr("Adres https://, / (site içi), mailto: veya tel: ile başlamalı.");
      return;
    }
    chain.setLink({ href: v }).run();
    setLinkOpen(false);
  };

  return (
    <>
      <div className="re-toolbar" role="toolbar" aria-label={`${label} biçimlendirme`}>
        <Tool
          icon="undo"
          title="Geri al"
          disabled={!s.canUndo}
          onClick={() => editor.chain().focus().undo().run()}
        />
        <Tool
          icon="redo"
          title="Yinele"
          disabled={!s.canRedo}
          onClick={() => editor.chain().focus().redo().run()}
        />
        <span className="re-sep" />
        <select
          className="re-select"
          aria-label="Metin türü"
          value={s.block}
          onChange={(e) => {
            const c = editor.chain().focus();
            if (e.target.value === "h2") c.setHeading({ level: 2 }).run();
            else if (e.target.value === "h3") c.setHeading({ level: 3 }).run();
            else c.setParagraph().run();
          }}
        >
          <option value="p">Paragraf</option>
          <option value="h2">Ara başlık</option>
          <option value="h3">Alt başlık</option>
        </select>
        <span className="re-sep" />
        <Tool
          icon="bold"
          title="Kalın"
          active={s.bold}
          onClick={() => editor.chain().focus().toggleBold().run()}
        />
        <Tool
          icon="italic"
          title="İtalik"
          active={s.italic}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        />
        <Tool
          icon="underline"
          title="Altı çizili"
          active={s.underline}
          onClick={() => editor.chain().focus().toggleUnderline().run()}
        />
        <span className="re-sep" />
        <Tool icon="link" title="Bağlantı" active={s.link} onClick={openLink} />
        <Tool
          icon="table"
          title="Tablo ekle"
          active={s.table}
          disabled={s.table}
          onClick={() =>
            editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
          }
        />
        <Tool
          icon="quote"
          title="Alıntı"
          active={s.quote}
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
        />
        <span className="re-sep" />
        <Tool
          icon="bullet"
          title="Madde işaretli liste"
          active={s.bullet}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        />
        <Tool
          icon="ordered"
          title="Numaralı liste"
          active={s.ordered}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
        />
        <Tool
          icon="outdent"
          title="Girintiyi azalt"
          disabled={!s.canLift}
          onClick={() => editor.chain().focus().liftListItem("listItem").run()}
        />
        <Tool
          icon="indent"
          title="Girintiyi artır"
          disabled={!s.canSink}
          onClick={() => editor.chain().focus().sinkListItem("listItem").run()}
        />
      </div>
      {s.table ? (
        <div className="re-subbar" role="toolbar" aria-label="Tablo">
          <span className="re-subbar-label">Tablo:</span>
          <TextTool label="Satır ekle" onClick={() => editor.chain().focus().addRowAfter().run()} />
          <TextTool
            label="Sütun ekle"
            onClick={() => editor.chain().focus().addColumnAfter().run()}
          />
          <TextTool label="Satırı sil" onClick={() => editor.chain().focus().deleteRow().run()} />
          <TextTool
            label="Sütunu sil"
            onClick={() => editor.chain().focus().deleteColumn().run()}
          />
          <TextTool
            label="Tabloyu sil"
            onClick={() => editor.chain().focus().deleteTable().run()}
          />
        </div>
      ) : null}
      {linkOpen ? (
        <div className="re-subbar re-linkbar">
          <label htmlFor={linkId} className="re-subbar-label">
            Bağlantı adresi
          </label>
          <input
            id={linkId}
            ref={linkInput}
            className="re-link-input"
            value={href}
            placeholder="https://… veya /tr/…"
            aria-invalid={linkErr ? true : undefined}
            onChange={(e) => setHref(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyLink();
              } else if (e.key === "Escape") {
                e.preventDefault();
                setLinkOpen(false);
                editor.commands.focus();
              }
            }}
          />
          <TextTool label="Uygula" onClick={applyLink} />
          {s.link ? (
            <TextTool
              label="Bağlantıyı kaldır"
              onClick={() => {
                editor.chain().focus().extendMarkRange("link").unsetLink().run();
                setLinkOpen(false);
              }}
            />
          ) : null}
          {linkErr ? (
            <span className="field-msg" role="alert">
              {linkErr}
            </span>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

export function RichEditor({
  label,
  value,
  onChange,
  error,
  hint,
  disabled,
  full,
}: {
  label: string;
  value: string;
  onChange: (html: string) => void;
  error?: string | null | undefined;
  hint?: string | undefined;
  /** Yalnız okunur: araç çubuğu yok, metin değiştirilemez. */
  disabled?: boolean | undefined;
  /** Eski sayfa ve yazılarda bulunabilen biçimler (küçük başlık, ayraç, kod) düzenlerken kaybolmasın. */
  full?: boolean | undefined;
}) {
  const labelId = useId();
  const errId = useId();
  // Dışarıdan gelen son değer: editörün kendi yazdığıyla aynıysa içerik yeniden kurulmaz (imleç kaçmasın).
  const last = useRef(value);
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: full ? [2, 3, 4] : [2, 3] },
        ...(full ? {} : { code: false, codeBlock: false, horizontalRule: false }),
        link: {
          openOnClick: false,
          autolink: true,
          protocols: ["http", "https", "mailto", "tel"],
          HTMLAttributes: { rel: null, target: null },
        },
      }),
      TableKit.configure({ table: { resizable: false } }),
    ],
    content: toEditorHtml(value),
    editable: !disabled,
    editorProps: {
      attributes: {
        class: "re-content prose",
        role: "textbox",
        "aria-multiline": "true",
        "aria-labelledby": labelId,
        ...(error ? { "aria-invalid": "true", "aria-describedby": errId } : {}),
      },
    },
    onUpdate: ({ editor: e }) => {
      // Sondaki boş paragraf (tablo/listeden sonra yazabilmek için editörün eklediği) kaydedilmez.
      const html = e.isEmpty ? "" : e.getHTML().replace(/(<p><\/p>)+$/, "");
      last.current = html;
      onChange(html);
    },
  });

  useEffect(() => {
    if (!editor || value === last.current) return;
    last.current = value;
    editor.commands.setContent(toEditorHtml(value), { emitUpdate: false });
  }, [editor, value]);

  return (
    <div className={`field ${error ? "field-error" : ""}`}>
      <span className="field-label" id={labelId}>
        {label}
      </span>
      <div className={`re${error ? " has-error" : ""}`}>
        {editor && !disabled ? <Toolbar editor={editor} label={label} /> : null}
        <EditorContent editor={editor} />
      </div>
      {hint ? <span className="field-hint">{hint}</span> : null}
      {error ? (
        <span className="field-msg" id={errId} role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}
