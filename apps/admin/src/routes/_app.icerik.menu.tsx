import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { Badge, Button, Checkbox, Modal, SelectField, TextField } from "../components/ui.tsx";
import { useBlogCategories } from "../features/content/hooks.ts";
import { useEnabledLocales } from "../features/content/locale-editor.tsx";
import { flattenRegions, nameOf, useCatalog, useRegions } from "../features/villas/hooks.ts";
import { del, get, post, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { useAction } from "../lib/mutation.ts";
import { Icon } from "../components/icon.tsx";

export const Route = createFileRoute("/_app/icerik/menu")({
  component: guarded(["content.view"], MenuPage),
});

type Source = "custom" | "page" | "villa_type" | "region" | "blog" | "blog_category";
interface Item {
  id: string;
  parentId: string | null;
  sourceType: Source;
  sourceId: string | null;
  sourceTitle: string | null;
  href: string | null;
  isActive: boolean;
  translations: { locale: string; name: string }[];
  children?: Item[];
}
const SOURCE_LABEL: Record<Source, string> = {
  custom: "Bağlantı",
  page: "Sayfa",
  villa_type: "Villa tipi",
  region: "Bölge",
  blog: "Blog ana sayfası",
  blog_category: "Blog kategorisi",
};

/** Menü: iki seviye; sıra yukarı/aşağı; hedef yayında değilse sitede gizlenir (API). */
function MenuPage() {
  const can = useCan();
  const q = useQuery({
    queryKey: ["menu"],
    queryFn: async () => (await get<{ items: Item[] }>("/menu")).items,
  });
  const [edit, setEdit] = useState<{ item: Item | null; parentId: string | null } | null>(null);
  const reorder = useAction(
    ({ parentId, ids }: { parentId: string | null; ids: string[] }) =>
      put("/menu/order", { parentId, ids }),
    { invalidate: [["menu"]] },
  );
  const remove = useAction((id: string) => del(`/menu/${id}`), {
    success: "Menü öğesi silindi.",
    invalidate: [["menu"]],
  });
  const move = (list: Item[], idx: number, delta: number, parentId: string | null) => {
    const ids = list.map((i) => i.id);
    const j = idx + delta;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j] as string, ids[idx] as string];
    reorder.mutate({ parentId, ids });
  };
  const label = (i: Item) =>
    i.translations.find((t) => t.locale === "tr")?.name ?? i.translations[0]?.name ?? "—";
  const row = (i: Item, list: Item[], idx: number, parentId: string | null) => (
    <div className={`rnode mnode ${i.isActive ? "" : "is-off"}`}>
      <span className={`msrc-chip msrc-${i.sourceType}`}>{SOURCE_LABEL[i.sourceType]}</span>
      <span className="rnode-name">
        <strong>{label(i)}</strong>
        <span className="rnode-meta">
          <span className="mnode-target">
            {i.sourceTitle ?? i.href ?? (i.sourceType === "blog" ? "/blog" : "—")}
          </span>
          {!i.isActive ? <Badge>Pasif</Badge> : null}
          {i.translations.length < 2 ? (
            <Badge tone="warning">
              {i.translations.map((t) => t.locale.toUpperCase()).join(",")} yalnız
            </Badge>
          ) : null}
        </span>
      </span>
      <span className="rnode-actions">
        {can("content.update") ? (
          <>
            <Button
              size="sm"
              variant="ghost"
              aria-label="Yukarı taşı"
              disabled={idx === 0 || reorder.isPending}
              onClick={() => move(list, idx, -1, parentId)}
            >
              <Icon name="arrow-up" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label="Aşağı taşı"
              disabled={idx === list.length - 1 || reorder.isPending}
              onClick={() => move(list, idx, 1, parentId)}
            >
              <Icon name="arrow-down" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setEdit({ item: i, parentId: i.parentId })}
            >
              Düzenle
            </Button>
          </>
        ) : null}
        {parentId === null && can("content.create") ? (
          <Button size="sm" variant="ghost" onClick={() => setEdit({ item: null, parentId: i.id })}>
            Alt öğe
          </Button>
        ) : null}
        {can("content.delete") ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              confirm(`"${label(i)}" ${i.children?.length ? "ve alt öğeleri " : ""}silinsin mi?`) &&
              remove.mutate(i.id)
            }
          >
            Sil
          </Button>
        ) : null}
      </span>
    </div>
  );
  return (
    <>
      <PageHeader
        title="Menü"
        subtitle="Sitenin üst menüsü. Hedefi yayında olmayan öğe sitede görünmez."
        actions={
          can("content.create") ? (
            <Button variant="primary" onClick={() => setEdit({ item: null, parentId: null })}>
              Öğe ekle
            </Button>
          ) : null
        }
      />
      <QueryView
        query={q}
        isEmpty={(d) => d.length === 0}
        empty={
          <EmptyState title="Menü boş">
            Sitenin üst menüsünde gösterilecek sayfa, bölge veya bağlantıları ekleyin.
          </EmptyState>
        }
      >
        {(items) => (
          <div className="menu-layout">
            <section className="card rtree-card" aria-label="Menü yapısı">
              <ul className="rtree">
                {items.map((i, idx) => (
                  <li key={i.id}>
                    {row(i, items, idx, null)}
                    {i.children?.length ? (
                      <ul className="rtree rtree-sub">
                        {i.children.map((ch, cidx) => (
                          <li key={ch.id}>{row(ch, i.children ?? [], cidx, i.id)}</li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
            <MenuPreview items={items} label={label} />
          </div>
        )}
      </QueryView>
      {edit ? (
        <MenuDialog item={edit.item} parentId={edit.parentId} onClose={() => setEdit(null)} />
      ) : null}
    </>
  );
}

/** Sitedeki üst menünün kaba önizlemesi: yalnız etkin öğeler (hedefi yayında değilse API ayrıca gizler). */
function MenuPreview({ items, label }: { items: Item[]; label: (i: Item) => string }) {
  const live = items.filter((i) => i.isActive);
  return (
    <section className="card menu-preview" aria-label="Site menüsü önizlemesi">
      <header className="card-header">
        <h2>Sitede görünüm</h2>
      </header>
      <div className="card-body">
        <div className="mp-bar" aria-hidden>
          <span className="mp-logo" />
          <span className="mp-links">
            {live.map((i) => (
              <span key={i.id} className="mp-link">
                {label(i)}
                {i.children?.some((c) => c.isActive) ? (
                  <span className="mp-caret">
                    <Icon name="chevron-down" size={12} />
                  </span>
                ) : null}
              </span>
            ))}
          </span>
        </div>
        <ul className="mp-list">
          {live.map((i) => (
            <li key={i.id}>
              <span>{label(i)}</span>
              {i.children?.filter((c) => c.isActive).length ? (
                <ul>
                  {i.children
                    .filter((c) => c.isActive)
                    .map((c) => (
                      <li key={c.id}>{label(c)}</li>
                    ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
        <p className="muted mp-note">
          Etkin {live.length} ana öğe. Hedefi yayında olmayan öğeler sitede ayrıca gizlenir.
        </p>
      </div>
    </section>
  );
}

function MenuDialog({
  item,
  parentId,
  onClose,
}: {
  item: Item | null;
  parentId: string | null;
  onClose: () => void;
}) {
  const can = useCan();
  const { locales, defaultLocale, ready: localesReady } = useEnabledLocales();
  const regions = useRegions();
  const types = useCatalog("villa-types");
  const cats = useBlogCategories();
  const pages = useQuery({
    queryKey: ["pages", "options"],
    queryFn: async () =>
      (
        await get<{ items: { id: string; title: string | null; isActive: boolean }[] }>(
          "/pages?limit=100",
        )
      ).items,
  });
  const [sourceType, setType] = useState<Source>(item?.sourceType ?? "page");
  const [sourceId, setSource] = useState(item?.sourceId ?? "");
  const [href, setHref] = useState(item?.href ?? "");
  const [isActive, setActive] = useState(item?.isActive ?? true);
  const [names, setNames] = useState<Record<string, string>>(() =>
    Object.fromEntries((item?.translations ?? []).map((t) => [t.locale, t.name])),
  );
  const options: { value: string; label: string }[] =
    sourceType === "page"
      ? (pages.data ?? []).map((p) => ({
          value: p.id,
          label: `${p.title ?? "—"}${p.isActive ? "" : " (taslak)"}`,
        }))
      : sourceType === "region"
        ? flattenRegions(regions.data ?? []).map((r) => ({ value: r.id, label: r.label }))
        : sourceType === "villa_type"
          ? (types.data ?? []).map((t) => ({ value: t.id, label: nameOf(t.translations) }))
          : sourceType === "blog_category"
            ? (cats.data ?? []).map((c) => ({ value: c.id, label: c.name ?? "—" }))
            : [];
  const save = useAction(
    () => {
      const body = {
        parentId,
        sourceType,
        sourceId: sourceType === "custom" || sourceType === "blog" ? null : sourceId || null,
        href: sourceType === "custom" ? href.trim() || null : null,
        isActive,
        translations: locales
          .filter((l) => names[l]?.trim())
          .map((l) => ({ locale: l, name: (names[l] ?? "").trim() })),
      };
      return item ? put(`/menu/${item.id}`, body) : post("/menu", body);
    },
    { success: "Menü kaydedildi.", invalidate: [["menu"]], onSuccess: onClose },
  );
  return (
    <Modal
      open
      title={item ? "Menü öğesini düzenle" : parentId ? "Alt öğe ekle" : "Menü öğesi ekle"}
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
        <SelectField
          label="Tür"
          value={sourceType}
          onChange={(e) => (setType(e.target.value as Source), setSource(""))}
          options={Object.entries(SOURCE_LABEL).map(([value, label]) => ({ value, label }))}
        />
        {sourceType === "custom" ? (
          <TextField
            label="Bağlantı"
            placeholder="/iletisim veya https://…"
            hint="Site içi adres her dilde o dilin sayfasına gider. Yalnız başlık için # yazın."
            value={href}
            error={save.fieldErrors["href"]}
            onChange={(e) => setHref(e.target.value)}
          />
        ) : sourceType !== "blog" ? (
          <SelectField
            label="Kayıt"
            value={sourceId}
            error={save.fieldErrors["sourceId"]}
            onChange={(e) => setSource(e.target.value)}
            options={[{ value: "", label: "Seçin" }, ...options]}
          />
        ) : null}
        {locales.map((l) => (
          <TextField
            key={l}
            label={`Menüde görünen ad (${l.toUpperCase()})${l === defaultLocale ? " *" : ""}`}
            value={names[l] ?? ""}
            error={save.fieldErrors[`translations.${l}.name`]}
            maxLength={80}
            onChange={(e) => setNames({ ...names, [l]: e.target.value })}
            hint={l !== defaultLocale ? "Boşsa bu dilde menüde görünmez." : undefined}
          />
        ))}
        {save.fieldErrors["translations"] ? (
          <p className="field-msg">{save.fieldErrors["translations"]}</p>
        ) : null}
        <Checkbox
          label="Etkin"
          checked={isActive}
          disabled={!can("content.publish")}
          onChange={setActive}
        />
        {save.fieldErrors["parentId"] ? (
          <p className="field-msg">{save.fieldErrors["parentId"]}</p>
        ) : null}
      </div>
    </Modal>
  );
}
