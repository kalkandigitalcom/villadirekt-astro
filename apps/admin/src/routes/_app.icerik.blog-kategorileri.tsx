import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { sitePath } from "@villa/domain";
import { useState } from "react";
import { ConfirmDialog } from "../components/confirm.tsx";
import { Icon } from "../components/icon.tsx";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { useToast } from "../components/toast.tsx";
import { Button, Checkbox, Modal } from "../components/ui.tsx";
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
import { LocaleState } from "../features/content/locale-state.tsx";
import { useCan, useMe } from "../lib/auth.ts";
import { useCardSort } from "../lib/card-sort.ts";
import { useAction } from "../lib/mutation.ts";
import "../catalog.css";
import "../content.css";

export const Route = createFileRoute("/_app/icerik/blog-kategorileri")({
  component: guarded(["content.view"], CategoriesPage),
});

const FIELDS: LocaleField[] = [
  { key: "name", label: "Ad", kind: "text", required: true, maxLength: 120 },
  {
    key: "slug",
    label: "Sayfa adresi",
    kind: "text",
    hint: "Boş bırakırsanız addan oluşur.",
    maxLength: 160,
  },
  { key: "description", label: "Açıklama", kind: "textarea", maxLength: 2000 },
  { key: "seoTitle", label: "Google başlığı", kind: "text", maxLength: 160 },
  { key: "seoDescription", label: "Google açıklaması", kind: "textarea", maxLength: 320 },
];

function CategoriesPage() {
  const can = useCan();
  const toast = useToast();
  const q = useBlogCategories();
  const { defaultLocale } = useEnabledLocales();
  const site = useMe().data?.siteUrl?.replace(/\/$/, "");
  const [edit, setEdit] = useState<CategoryRow | "new" | null>(null);
  const [removing, setRemoving] = useState<CategoryRow | null>(null);
  const inv = { invalidate: [["blog-categories"], ["blog-category"], ["posts"]] };
  const remove = useAction((id: string) => del(`/blog/categories/${id}`), {
    success: "Kategori silindi.",
    ...inv,
    onSuccess: () => setRemoving(null),
  });
  const reorder = useAction((ids: string[]) => put("/blog/categories/order", { ids }), {
    success: "Sıra kaydedildi.",
    ...inv,
  });
  const send = (v: { id: string; on: boolean }) =>
    post(`/blog/categories/${v.id}/publish`, { isActive: v.on });
  const undo = useAction(send, { ...inv, success: "Geri alındı." });
  const publish = useAction(send, {
    ...inv,
    onSuccess: (_, v) =>
      toast("success", v.on ? "Kategori sitede yayında." : "Kategori siteden kaldırıldı.", {
        label: "Geri al",
        onClick: () => undo.mutate({ ...v, on: !v.on }),
      }),
  });
  const rows = q.data ?? [];
  const sort = useCardSort(
    rows.map((r) => r.id),
    can("content.update") && !reorder.isPending ? (ids) => reorder.mutate(ids) : undefined,
  );
  return (
    <>
      <PageHeader
        title="Blog kategorileri"
        subtitle="Blog yazılarınızı konulara ayırır. Sitede bu sırayla görünür."
        actions={
          can("content.create") ? (
            <Button variant="primary" onClick={() => setEdit("new")}>
              <Icon name="plus" size={16} /> Yeni kategori
            </Button>
          ) : null
        }
      />
      <QueryView
        query={q}
        isEmpty={(d) => d.length === 0}
        empty={
          <EmptyState title="Henüz kategori yok">
            Yazılarınızı ayırmak için ekleyin, örneğin “Gezi rehberi” veya “Plajlar”.
          </EmptyState>
        }
      >
        {() => (
          <ol className="fq-list">
            {rows.map((r, at) => (
              <li
                key={r.id}
                className={`fq-row bc-row ${r.isActive ? "" : "is-off"} ${sort.classOf(r.id)}`}
                {...(sort.enabled ? sort.props(r.id, at) : {})}
              >
                <div className="fq-pos">
                  {sort.enabled ? (
                    <button
                      type="button"
                      aria-label={`${r.name ?? "Kategori"}: yukarı taşı`}
                      disabled={at === 0}
                      onClick={() => sort.place(r.id, at - 1)}
                    >
                      <Icon name="arrow-up" size={16} />
                    </button>
                  ) : null}
                  <b>{at + 1}</b>
                  {sort.enabled ? (
                    <button
                      type="button"
                      aria-label={`${r.name ?? "Kategori"}: aşağı taşı`}
                      disabled={at === rows.length - 1}
                      onClick={() => sort.place(r.id, at + 1)}
                    >
                      <Icon name="arrow-down" size={16} />
                    </button>
                  ) : null}
                </div>
                <div className="fq-main">
                  <h2>{r.name ?? "Adsız kategori"}</h2>
                  <p>
                    {r.postCount ? (
                      <Link to="/icerik/blog" search={{ categoryId: r.id }}>
                        {r.postCount} yazı
                      </Link>
                    ) : (
                      "Henüz yazı yok"
                    )}
                    {r.slug && r.isActive && site ? (
                      <a
                        href={site + sitePath(defaultLocale, "blog_category", r.slug)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Sitede gör <Icon name="external" size={15} />
                      </a>
                    ) : null}
                  </p>
                  {r.locales ? <LocaleState written={r.locales} /> : null}
                </div>
                <div className="fq-actions">
                  {can("content.publish") ? (
                    <button
                      type="button"
                      className={r.isActive ? "is-live" : "is-draft"}
                      disabled={publish.isPending}
                      title={r.isActive ? "Siteden kaldır" : "Siteye koy"}
                      onClick={() => publish.mutate({ id: r.id, on: !r.isActive })}
                    >
                      <Icon name={r.isActive ? "check" : "upload"} size={17} />
                      {r.isActive ? "Yayında" : "Yayına al"}
                    </button>
                  ) : (
                    <span className="fq-state">{r.isActive ? "Yayında" : "Taslak"}</span>
                  )}
                  {can("content.update") ? (
                    <button type="button" className="is-edit" onClick={() => setEdit(r)}>
                      <Icon name="edit" size={17} /> Düzenle
                    </button>
                  ) : null}
                  {can("content.delete") ? (
                    <button
                      type="button"
                      className="is-del"
                      aria-label="Sil"
                      title="Sil"
                      onClick={() => setRemoving(r)}
                    >
                      <Icon name="trash" size={17} />
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        )}
      </QueryView>
      {edit ? (
        <CategoryDialog
          id={edit === "new" ? null : edit.id}
          next={Math.max(-1, ...rows.map((r) => r.sortOrder)) + 1}
          onClose={() => setEdit(null)}
        />
      ) : null}
      {removing ? (
        <ConfirmDialog
          title={`${removing.name ?? "Kategori"} silinsin mi?`}
          action="Kategoriyi sil"
          danger
          busy={remove.isPending}
          onConfirm={() => remove.mutate(removing.id)}
          onClose={() => setRemoving(null)}
        >
          <p>
            Kategori bütün dilleriyle silinir ve geri alınamaz.
            {removing.postCount
              ? ` İçindeki ${removing.postCount} yazı silinmez, kategorisiz kalır.`
              : ""}
          </p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

function CategoryDialog({
  id,
  next,
  onClose,
}: {
  id: string | null;
  /** Yeni kategorinin sırası: listenin sonu. */
  next: number;
  onClose: () => void;
}) {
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
  return <CategoryForm id={id} next={next} initial={q.data ?? null} onClose={onClose} />;
}

function CategoryForm({
  id,
  next,
  initial,
  onClose,
}: {
  id: string | null;
  next: number;
  initial: { isActive: boolean; sortOrder: number; translations: Record<string, unknown>[] } | null;
  onClose: () => void;
}) {
  const can = useCan();
  const { locales, ready: localesReady } = useEnabledLocales();
  const [values, setValues] = useState<LocaleValues>(() =>
    toLocaleValues(initial?.translations ?? [], FIELDS),
  );
  const [isActive, setActive] = useState(initial?.isActive ?? can("content.publish"));
  const [order, setOrder] = useState<string[]>([]);
  const save = useAction(
    () => {
      const { list, order: o } = toTranslations(values, locales, FIELDS);
      setOrder(o);
      const body = { isActive, sortOrder: initial?.sortOrder ?? next, translations: list };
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
      wide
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
        <div className={`ce-live fq-live ${isActive ? "is-live" : ""}`}>
          <Checkbox
            label="Yayında"
            checked={isActive}
            disabled={!can("content.publish")}
            onChange={setActive}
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
          previewPath={(l, slug) => sitePath(l, "blog_category", slug)}
        />
      </div>
    </Modal>
  );
}
