import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { sitePath } from "@villa/domain";
import { useState } from "react";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { Badge, Button, Checkbox, Modal, TextField } from "../components/ui.tsx";
import { useBlogCategories, type CategoryRow } from "../features/content/hooks.ts";
import {
  LocaleEditor,
  toLocaleValues,
  toTranslations,
  useEnabledLocales,
  type LocaleField,
  type LocaleValues,
} from "../features/content/locale-editor.tsx";
import { del, get, post, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { useAction } from "../lib/mutation.ts";

export const Route = createFileRoute("/_app/icerik/blog-kategorileri")({
  component: guarded(["content.view"], CategoriesPage),
});

const FIELDS: LocaleField[] = [
  { key: "name", label: "Ad", kind: "text", required: true, maxLength: 120 },
  {
    key: "slug",
    label: "Adres",
    kind: "text",
    hint: "Boşsa addan üretilir.",
    maxLength: 160,
  },
  { key: "description", label: "Açıklama", kind: "textarea", maxLength: 2000 },
  { key: "seoTitle", label: "Google başlığı", kind: "text", maxLength: 160 },
  { key: "seoDescription", label: "Google açıklaması", kind: "textarea", maxLength: 320 },
];

function CategoriesPage() {
  const can = useCan();
  const q = useBlogCategories();
  const [edit, setEdit] = useState<CategoryRow | "new" | null>(null);
  const remove = useAction((id: string) => del(`/blog/categories/${id}`), {
    success: "Kategori silindi; yazıları kategorisiz kaldı.",
    invalidate: [["blog-categories"], ["posts"]],
  });
  const { defaultLocale } = useEnabledLocales();
  return (
    <>
      <PageHeader
        title="Blog kategorileri"
        subtitle="Blog yazılarının gruplandığı kategoriler; her biri sitede ayrı sayfadır."
        actions={
          can("content.create") ? (
            <Button variant="primary" onClick={() => setEdit("new")}>
              Yeni kategori
            </Button>
          ) : null
        }
      />
      <QueryView
        query={q}
        isEmpty={(d) => d.length === 0}
        empty={
          <EmptyState title="Kategori yok">
            Yazıları gruplamak için ilk kategoriyi ekleyin.
          </EmptyState>
        }
      >
        {(rows) => (
          <div className="stack">
            <dl className="mini-stats">
              <div>
                <dt>Kategori</dt>
                <dd>{rows.length}</dd>
              </div>
              <div>
                <dt>Yayında</dt>
                <dd>{rows.filter((r) => r.isActive).length}</dd>
              </div>
              <div>
                <dt>Toplam yazı</dt>
                <dd>{rows.reduce((n, r) => n + r.postCount, 0)}</dd>
              </div>
            </dl>
            <ul className="owner-grid bcat-grid">
              {rows.map((r) => (
                <li key={r.id} className={`owner-card bcat-card ${r.isActive ? "" : "is-off"}`}>
                  <div className="share-head">
                    <strong>{r.name ?? "—"}</strong>
                    {r.isActive ? <Badge tone="success">Yayında</Badge> : <Badge>Pasif</Badge>}
                  </div>
                  <span className="code bcat-path">
                    {r.slug ? sitePath(defaultLocale, "blog_category", r.slug) : "Adres yok"}
                  </span>
                  <div className="bcat-count">
                    <b>{r.postCount}</b> yazı
                  </div>
                  {can("content.update") || can("content.delete") ? (
                    <div className="owner-actions">
                      {can("content.update") ? (
                        <Button size="sm" variant="ghost" onClick={() => setEdit(r)}>
                          Düzenle
                        </Button>
                      ) : null}
                      {can("content.delete") ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            confirm(
                              `"${r.name ?? ""}" silinsin mi? ${r.postCount} yazı kategorisiz kalır.`,
                            ) && remove.mutate(r.id)
                          }
                        >
                          Sil
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        )}
      </QueryView>
      {edit ? (
        <CategoryDialog id={edit === "new" ? null : edit.id} onClose={() => setEdit(null)} />
      ) : null}
    </>
  );
}

function CategoryDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useQuery({
    queryKey: ["blog-category", id],
    queryFn: () =>
      get<{ isActive: boolean; sortOrder: number; translations: Record<string, unknown>[] }>(
        `/blog/categories/${id ?? ""}`,
      ),
    enabled: !!id,
  });
  if (id && !q.data)
    return (
      <Modal open title="Kategori" onClose={onClose}>
        <QueryView query={q}>{() => null}</QueryView>
      </Modal>
    );
  return <CategoryForm id={id} initial={q.data ?? null} onClose={onClose} />;
}

function CategoryForm({
  id,
  initial,
  onClose,
}: {
  id: string | null;
  initial: { isActive: boolean; sortOrder: number; translations: Record<string, unknown>[] } | null;
  onClose: () => void;
}) {
  const can = useCan();
  const { locales, ready: localesReady } = useEnabledLocales();
  const [values, setValues] = useState<LocaleValues>(() =>
    toLocaleValues(initial?.translations ?? [], FIELDS),
  );
  const [isActive, setActive] = useState(initial?.isActive ?? true);
  const [sortOrder, setSort] = useState(String(initial?.sortOrder ?? 0));
  const [order, setOrder] = useState<string[]>([]);
  const save = useAction(
    () => {
      const { list, order: o } = toTranslations(values, locales, FIELDS);
      setOrder(o);
      const body = { isActive, sortOrder: Number(sortOrder) || 0, translations: list };
      return id ? put(`/blog/categories/${id}`, body) : post("/blog/categories", body);
    },
    {
      success: "Kategori kaydedildi.",
      invalidate: [["blog-categories"], ["blog-category"], ["posts"]],
      onSuccess: onClose,
    },
  );
  return (
    <Modal
      open
      title={id ? "Kategoriyi düzenle" : "Yeni kategori"}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button
            variant="primary"
            busy={save.isPending}
            disabled={!localesReady}
            onClick={() => save.mutate(undefined)}
          >
            Kaydet
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="row">
          <Checkbox
            label="Yayında"
            checked={isActive}
            disabled={!can("content.publish")}
            onChange={setActive}
          />
          <TextField
            label="Sıra"
            type="number"
            min={0}
            value={sortOrder}
            onChange={(e) => setSort(e.target.value)}
          />
        </div>
        {save.fieldErrors["isActive"] ? (
          <p className="field-msg">{save.fieldErrors["isActive"]}</p>
        ) : null}
        <LocaleEditor
          fields={FIELDS}
          value={values}
          onChange={setValues}
          errors={save.fieldErrors}
          order={order}
        />
      </div>
    </Modal>
  );
}
