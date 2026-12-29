import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { Icon } from "../components/icon.tsx";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { useToast } from "../components/toast.tsx";
import { Button, Modal } from "../components/ui.tsx";
import { LocaleState } from "../features/content/locale-state.tsx";
import { itemName, MenuDialog, targetOf, type Item } from "../features/content/menu-dialog.tsx";
import { formLocale } from "../features/inquiries.tsx";
import { del, get, post, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { useCardSort } from "../lib/card-sort.ts";
import { useAction } from "../lib/mutation.ts";
import "../content.css";

export const Route = createFileRoute("/_app/icerik/menu")({
  component: guarded(["content.view"], MenuPage),
});

/** Bir dilde sitede gerçekten görünen menü (API ayıklar: hedefi yayında olmayan yok). */
interface SiteMenu {
  locale: string;
  items: { id: string; name: string; children: { id: string; name: string }[] }[];
}
interface MenuData {
  items: Item[];
  site?: SiteMenu[];
}

/** Sitenin üst menüsü: iki seviye. Üstte sitedeki hâli, altta düzenleme. */
function MenuPage() {
  const can = useCan();
  const q = useQuery({ queryKey: ["menu"], queryFn: () => get<MenuData>("/menu") });
  const [edit, setEdit] = useState<{ item: Item | null; parentId: string | null } | null>(null);
  const [removing, setRemoving] = useState<Item | null>(null);
  const remove = useAction((id: string) => del(`/menu/${id}`), {
    success: "Başlık silindi.",
    invalidate: [["menu"], ["pages"]],
    onSuccess: () => setRemoving(null),
  });
  return (
    <>
      <PageHeader
        title="Menü"
        subtitle="Sitenin en üstündeki başlıklar."
        actions={
          can("content.create") ? (
            <Button variant="primary" onClick={() => setEdit({ item: null, parentId: null })}>
              <Icon name="plus" size={16} /> Başlık ekle
            </Button>
          ) : null
        }
      />
      <QueryView
        query={q}
        isEmpty={(d) => d.items.length === 0}
        empty={
          <EmptyState title="Menü boş">
            Bölgeler, villa tipleri veya sayfalarınız için ilk başlığı ekleyin.
          </EmptyState>
        }
      >
        {(d) => (
          <div className="mn">
            {d.site?.length ? <MenuPreview site={d.site} /> : null}
            <MenuList
              items={d.items}
              site={d.site ?? []}
              parent={null}
              onEdit={(item) => setEdit({ item, parentId: item.parentId })}
              onAdd={(parentId) => setEdit({ item: null, parentId })}
              onRemove={setRemoving}
            />
          </div>
        )}
      </QueryView>
      {edit ? (
        <MenuDialog
          item={edit.item}
          parentId={edit.parentId}
          roots={q.data?.items ?? []}
          onClose={() => setEdit(null)}
        />
      ) : null}
      {removing ? (
        <Modal
          open
          title="Başlık silinsin mi?"
          onClose={() => setRemoving(null)}
          footer={
            <>
              <Button onClick={() => setRemoving(null)}>Vazgeç</Button>
              <Button
                variant="danger"
                busy={remove.isPending}
                onClick={() => remove.mutate(removing.id)}
              >
                Kalıcı olarak sil
              </Button>
            </>
          }
        >
          <p>
            “{itemName(removing)}”
            {removing.children?.length ? ` ve altındaki ${removing.children.length} başlık` : ""}{" "}
            menüden silinir. Bağlı olduğu sayfa veya bölge silinmez.
          </p>
        </Modal>
      ) : null}
    </>
  );
}

function MenuList({
  items,
  site,
  parent,
  onEdit,
  onAdd,
  onRemove,
}: {
  items: Item[];
  site: SiteMenu[];
  parent: Item | null;
  onEdit: (i: Item) => void;
  onAdd: (parentId: string) => void;
  onRemove: (i: Item) => void;
}) {
  const can = useCan();
  const reorder = useAction(
    (ids: string[]) => put("/menu/order", { parentId: parent?.id ?? null, ids }),
    { success: "Sıra kaydedildi.", invalidate: [["menu"]] },
  );
  const sort = useCardSort(
    items.map((i) => i.id),
    can("content.update") && !reorder.isPending ? (ids) => reorder.mutate(ids) : undefined,
  );
  return (
    <ol className={parent ? "mn-sub" : "mn-list"}>
      {items.map((i, at) => (
        <li
          key={i.id}
          className={`${i.isActive ? "" : "is-off"} ${sort.classOf(i.id)}`}
          {...(sort.enabled ? sort.props(i.id, at) : {})}
        >
          <MenuRow
            i={i}
            parent={parent}
            site={site}
            onEdit={onEdit}
            onRemove={onRemove}
            position={
              <div className="fq-pos">
                {sort.enabled ? (
                  <button
                    type="button"
                    aria-label="Yukarı taşı"
                    disabled={at === 0}
                    onClick={() => sort.place(i.id, at - 1)}
                  >
                    <Icon name="arrow-up" size={16} />
                  </button>
                ) : null}
                {parent ? null : <b>{at + 1}</b>}
                {sort.enabled ? (
                  <button
                    type="button"
                    aria-label="Aşağı taşı"
                    disabled={at === items.length - 1}
                    onClick={() => sort.place(i.id, at + 1)}
                  >
                    <Icon name="arrow-down" size={16} />
                  </button>
                ) : null}
              </div>
            }
          />
          {parent ? null : (
            <>
              {i.children?.length ? (
                <MenuList
                  items={i.children}
                  site={site}
                  parent={i}
                  onEdit={onEdit}
                  onAdd={onAdd}
                  onRemove={onRemove}
                />
              ) : null}
              {can("content.create") ? (
                <button type="button" className="mn-add" onClick={() => onAdd(i.id)}>
                  <Icon name="plus" size={16} /> Altına başlık ekle
                </button>
              ) : null}
            </>
          )}
        </li>
      ))}
    </ol>
  );
}

function MenuRow({
  i,
  parent,
  site,
  position,
  onEdit,
  onRemove,
}: {
  i: Item;
  parent: Item | null;
  site: SiteMenu[];
  position: ReactNode;
  onEdit: (i: Item) => void;
  onRemove: (i: Item) => void;
}) {
  const can = useCan();
  const toast = useToast();
  const inv = { invalidate: [["menu"], ["pages"]] };
  const send = (on: boolean) => post(`/menu/${i.id}/publish`, { isActive: on });
  const undo = useAction(send, { ...inv, success: "Geri alındı." });
  const publish = useAction(send, {
    ...inv,
    onSuccess: (_, on) =>
      toast("success", on ? "Başlık menüde görünüyor." : "Başlık menüden gizlendi.", {
        label: "Geri al",
        onClick: () => undo.mutate(!on),
      }),
  });
  const target = targetOf(i);
  // Açık olduğu ve adı yazıldığı hâlde sitede çıkmayan diller: bağlı kayıt kapalı veya o dilde yazılmamış.
  const lost =
    i.isActive && (!parent || parent.isActive)
      ? site.filter(
          (s) =>
            i.translations.some((t) => t.locale === s.locale) &&
            !s.items.some((r) => r.id === i.id || r.children.some((c) => c.id === i.id)),
        )
      : [];
  const why =
    i.href === "#" && !parent
      ? "altında görünen başlık yok"
      : parent && !site.some((s) => s.items.some((r) => r.id === parent.id))
        ? "üst başlığı görünmüyor"
        : "bağlı olduğu kayıt yayında değil veya bu dilde yazılmamış";
  return (
    <div className="mn-row">
      {position}
      <div className="mn-main">
        <strong>{itemName(i)}</strong>
        <p>
          <Icon name={target.icon} size={16} />
          <span>
            {target.kind}
            {target.name ? `: ${target.name}` : ""}
          </span>
        </p>
        <LocaleState written={i.translations.map((t) => t.locale)} />
        {lost.length ? (
          <p className="mn-lost">
            <Icon name="alert" size={16} />
            <span>
              {lost.length === site.length
                ? "Sitede görünmüyor"
                : `${lost.map((s) => formLocale(s.locale)).join(" ve ")} sitede görünmüyor`}
              : {why}.
            </span>
          </p>
        ) : null}
      </div>
      <div className="fq-actions">
        {can("content.publish") ? (
          <button
            type="button"
            className={i.isActive ? "is-live" : "is-draft"}
            disabled={publish.isPending}
            title={i.isActive ? "Menüden gizle" : "Menüde göster"}
            onClick={() => publish.mutate(!i.isActive)}
          >
            <Icon name={i.isActive ? "check" : "upload"} size={17} />
            {i.isActive ? "Açık" : "Göster"}
          </button>
        ) : (
          <span className="fq-state">{i.isActive ? "Açık" : "Gizli"}</span>
        )}
        {can("content.update") ? (
          <button type="button" className="is-edit" onClick={() => onEdit(i)}>
            <Icon name="edit" size={17} /> Düzenle
          </button>
        ) : null}
        {can("content.delete") && (!i.isActive || can("content.publish")) ? (
          <button
            type="button"
            className="is-del"
            aria-label="Sil"
            title="Sil"
            onClick={() => onRemove(i)}
          >
            <Icon name="trash" size={17} />
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** Sitedeki üst menünün küçük hâli: dil seçilir, alt başlığı olan basınca açılır. */
function MenuPreview({ site }: { site: SiteMenu[] }) {
  const [locale, setLocale] = useState(site[0]?.locale);
  const [open, setOpen] = useState<string | null>(null);
  const now = site.find((s) => s.locale === locale) ?? site[0];
  const shown = now?.items.find((i) => i.id === open && i.children.length > 0);
  return (
    <section className="mn-preview" aria-label="Site menüsü önizlemesi">
      <header>
        <h2>Sitede böyle görünüyor</h2>
        <div className="mn-langs" role="group" aria-label="Dil">
          {site.map((s) => (
            <button
              key={s.locale}
              type="button"
              aria-pressed={s.locale === now?.locale}
              onClick={() => setLocale(s.locale)}
            >
              {formLocale(s.locale)}
            </button>
          ))}
        </div>
      </header>
      {now?.items.length ? (
        <ul className="mn-bar">
          {now.items.map((i) => (
            <li key={i.id}>
              {i.children.length ? (
                <button
                  type="button"
                  aria-expanded={open === i.id}
                  onClick={() => setOpen(open === i.id ? null : i.id)}
                >
                  {i.name} <Icon name="chevron-down" size={16} />
                </button>
              ) : (
                <span>{i.name}</span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>Bu dilde görünen başlık yok.</p>
      )}
      {shown ? (
        <ul className="mn-drop" aria-label={shown.name}>
          {shown.children.map((c) => (
            <li key={c.id}>{c.name}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
