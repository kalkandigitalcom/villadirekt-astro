import { createFileRoute } from "@tanstack/react-router";
import { DateTimeField } from "../components/date-picker.tsx";
import { sitePath } from "@villa/domain";
import { guarded } from "../components/layout.tsx";
import { SelectField, TextField } from "../components/ui.tsx";
import { AssetPicker, type AssetView } from "../features/content/asset-picker.tsx";
import {
  ContentEditor,
  type EditorConfig,
  type EditorDetail,
} from "../features/content/editor.tsx";
import { useBlogCategories } from "../features/content/hooks.ts";

export const Route = createFileRoute("/_app/icerik/blog/$id")({
  component: guarded(["content.view"], PostEditor),
});

interface PostDetail extends EditorDetail {
  categoryId: string | null;
  author: string | null;
  publishedAt: string | null;
  ogImage: AssetView | null;
}
interface Extra {
  categoryId: string;
  author: string;
  publishedAt: string;
  /** Yayın tarihi girilip saat girilmediyse true: kayıt engellenir (API'ye gönderilmez). */
  publishedAtIncomplete: boolean;
  ogImage: AssetView | null;
}

/** datetime-local (yerel) ↔ ISO. */
const toLocal = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

function CategorySelect({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled: boolean;
}) {
  const cats = useBlogCategories();
  return (
    <SelectField
      label="Kategori"
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      options={[
        { value: "", label: "Kategorisiz" },
        ...(cats.data ?? []).map((c) => ({
          value: c.id,
          label: `${c.name ?? "—"}${c.isActive ? "" : " (pasif)"}`,
        })),
      ]}
    />
  );
}

const config: EditorConfig<PostDetail, Extra> = {
  title: "Yazı",
  one: "yazıyı",
  listLabel: "Blog yazıları",
  listPath: "/icerik/blog",
  detailPath: "/icerik/blog/$id",
  endpoint: "/blog/posts",
  queryKey: "posts",
  coverPurpose: "blog_cover",
  fields: [
    { key: "title", label: "Başlık", kind: "text", required: true, maxLength: 200 },
    {
      key: "slug",
      label: "Adres",
      kind: "text",
      hint: "Boş bırakırsanız başlıktan oluşur. Değiştirirseniz eski adres yenisine yönlenir.",
      maxLength: 160,
    },
    { key: "excerpt", label: "Özet", kind: "textarea", maxLength: 600 },
    { key: "body", label: "İçerik", kind: "rich" },
    { key: "seoTitle", label: "Google başlığı", kind: "text", maxLength: 160 },
    { key: "seoDescription", label: "Google açıklaması", kind: "textarea", maxLength: 320 },
  ],
  initialExtra: (d) => ({
    categoryId: d?.categoryId ?? "",
    author: d?.author ?? "",
    publishedAt: toLocal(d?.publishedAt ?? null),
    publishedAtIncomplete: false,
    ogImage: d?.ogImage ?? null,
  }),
  blockSave: (x) =>
    x.publishedAtIncomplete
      ? "Yayın tarihi için saat girilmedi; tarih ve saat birlikte gerekli."
      : null,
  extraBody: (x) => ({
    categoryId: x.categoryId || null,
    author: x.author.trim() || null,
    publishedAt: x.publishedAt ? new Date(x.publishedAt).toISOString() : null,
    ogImageAssetId: x.ogImage?.id ?? null,
  }),
  renderExtra: (x, set, { disabled, errors }) => (
    <>
      <CategorySelect
        value={x.categoryId}
        disabled={disabled}
        onChange={(v) => set({ categoryId: v })}
      />
      <TextField
        label="Yazar"
        value={x.author}
        disabled={disabled}
        maxLength={120}
        onChange={(e) => set({ author: e.target.value })}
      />
      <DateTimeField
        label="Yayın tarihi"
        value={x.publishedAt}
        disabled={disabled}
        error={errors["publishedAt"]}
        hint="Boşsa yayına alındığı an. İleri tarih planlı yayındır."
        onChange={(v) => set({ publishedAt: v })}
        onIncomplete={(b) => set({ publishedAtIncomplete: b })}
      />
      <AssetPicker
        label="Paylaşım görseli"
        purpose="og_image"
        value={x.ogImage}
        disabled={disabled}
        onChange={(a) => set({ ogImage: a })}
        hint="WhatsApp ve sosyal medyada paylaşılınca görünür. Boş bırakırsanız kapak kullanılır."
      />
    </>
  ),
  publicPath: (locale, slug) => sitePath(locale, "blog_post", slug),
};

function PostEditor() {
  const { id } = Route.useParams();
  return <ContentEditor id={id} config={config} />;
}
