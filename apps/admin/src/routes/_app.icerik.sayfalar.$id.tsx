import { createFileRoute } from "@tanstack/react-router";
import { sitePath } from "@villa/domain";
import { guarded } from "../components/layout.tsx";
import {
  ContentEditor,
  type EditorConfig,
  type EditorDetail,
} from "../features/content/editor.tsx";

export const Route = createFileRoute("/_app/icerik/sayfalar/$id")({
  component: guarded(["content.view"], PageEditor),
});

const config: EditorConfig<EditorDetail, Record<string, never>> = {
  title: "Sayfa",
  listPath: "/icerik/sayfalar",
  detailPath: "/icerik/sayfalar/$id",
  endpoint: "/pages",
  queryKey: "pages",
  coverPurpose: "page_cover",
  fields: [
    { key: "title", label: "Başlık", kind: "text", required: true, maxLength: 160 },
    {
      key: "slug",
      label: "Adres (slug)",
      kind: "text",
      hint: "Boşsa başlıktan üretilir. Değişirse eski adres yeni adrese yönlenir.",
      maxLength: 160,
    },
    { key: "excerpt", label: "Kısa açıklama", kind: "textarea", maxLength: 500 },
    { key: "body", label: "İçerik", kind: "rich" },
    {
      key: "seoTitle",
      label: "SEO başlığı",
      kind: "text",
      hint: "En fazla ~60 karakter önerilir.",
      maxLength: 160,
    },
    {
      key: "seoDescription",
      label: "SEO açıklaması",
      kind: "textarea",
      hint: "En fazla ~160 karakter önerilir.",
      maxLength: 320,
    },
  ],
  initialExtra: () => ({}),
  extraBody: () => ({}),
  publicPath: (locale, slug) => sitePath(locale, "page", slug),
};

function PageEditor() {
  const { id } = Route.useParams();
  return <ContentEditor id={id} config={config} />;
}
