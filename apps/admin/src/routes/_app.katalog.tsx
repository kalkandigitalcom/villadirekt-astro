import { CATALOG_ICON_FALLBACK, featureIconFor, type FeatureIconKey } from "@villa/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { SearchBox } from "../components/filters.tsx";
import { Icon } from "../components/icon.tsx";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { FeatureIconGlyph } from "../features/catalog/icon-picker.tsx";
import { hasIcon, ItemDialog } from "../features/catalog/item-dialog.tsx";
import { useEnabledLocales } from "../features/content/locale-editor.tsx";
import {
  nameOf,
  useCatalog,
  type CatalogItem,
  type CatalogPath,
} from "../features/villas/hooks.ts";
import { VillaScene } from "../features/villas/villa-scene.tsx";
import { patch, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { useCardSort } from "../lib/card-sort.ts";
import { useAction } from "../lib/mutation.ts";
import { searchKey } from "../lib/search.ts";
import "../villas.css";
import "../regions.css";
import "../catalog.css";

export const Route = createFileRoute("/_app/katalog")({
  validateSearch: z.object({
    tur: z
      .enum(["villa-types", "features", "house-rules", "price-inclusions", "distance-places"])
      .optional(),
  }),
  component: guarded(["catalog.view"], CatalogPage),
});

interface Kind {
  path: CatalogPath;
  label: string;
  add: string;
  hint: string;
  icon: FeatureIconKey;
}
const KINDS: Kind[] = [
  {
    path: "villa-types",
    label: "Villa tipleri",
    add: "Yeni villa tipi",
    hint: "Sitede kategori olarak çıkar. Yıldızlı olanlar anasayfada gösterilir.",
    icon: "house",
  },
  {
    path: "features",
    label: "Özellikler",
    add: "Yeni özellik",
    hint: "Villa sayfasında ve aramada görünen olanaklar.",
    icon: "waves-ladder",
  },
  {
    path: "house-rules",
    label: "Ev kuralları",
    add: "Yeni kural",
    hint: "Villa sayfasında misafire gösterilen kurallar.",
    icon: "info",
  },
  {
    path: "price-inclusions",
    label: "Fiyata dahil",
    add: "Yeni hizmet",
    hint: "Villa sayfasında fiyata dahil olduğu yazılan hizmetler.",
    icon: "check",
  },
  {
    path: "distance-places",
    label: "Mesafe yerleri",
    add: "Yeni yer",
    hint: "Plaj, market, havalimanı gibi yerler. Uzaklığı villanın kendi sayfasında girilir.",
    icon: "map-pin",
  },
];

type Filter = "unused" | "missing" | null;
const languageName = (locale: string) =>
  new Intl.DisplayNames(["tr"], { type: "language" }).of(locale) ?? locale;

/** Villa tipleri fotoğraflı, ötekiler ikonlu kartlarla. Kullanımdaki kayıt silinemez (sunucu 409). */
function CatalogPage() {
  const { tur = "villa-types" } = Route.useSearch();
  const kind = KINDS.find((k) => k.path === tur) ?? (KINDS[0] as Kind);
  const navigate = Route.useNavigate();
  return (
    <RequirePermission perms={["catalog.view"]}>
      <PageHeader
        title="Katalog"
        subtitle="Villa eklerken seçtiğiniz listeler. Burada yaptığınız değişiklik bütün villalara yansır."
      />
      <div className="ct-tabs" role="tablist" aria-label="Katalog listeleri">
        {KINDS.map((k) => (
          <KindTab
            key={k.path}
            kind={k}
            selected={k === kind}
            onSelect={() => void navigate({ search: { tur: k.path } })}
          />
        ))}
      </div>
      <KindPanel key={kind.path} kind={kind} />
    </RequirePermission>
  );
}

function KindTab({
  kind,
  selected,
  onSelect,
}: {
  kind: Kind;
  selected: boolean;
  onSelect: () => void;
}) {
  const q = useCatalog(kind.path);
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      className={`ct-tab ct-${kind.path}`}
      onClick={onSelect}
    >
      <span className="ct-glyph">
        <FeatureIconGlyph icon={kind.icon} size={22} />
      </span>
      <span>
        <b>{kind.label}</b>
        <small>{q.data ? `${q.data.length} kayıt` : " "}</small>
      </span>
    </button>
  );
}

function KindPanel({ kind }: { kind: Kind }) {
  const can = useCan();
  const qc = useQueryClient();
  const q = useCatalog(kind.path);
  const { locales, ready } = useEnabledLocales();
  const [term, setTerm] = useState("");
  const [filter, setFilter] = useState<Filter>(null);
  const [edit, setEdit] = useState<CatalogItem | "new" | null>(null);
  const key = ["catalog", kind.path];
  const order = useAction((ids: string[]) => put(`/${kind.path}/order`, { ids }), {
    success: "Sıra kaydedildi.",
    invalidate: [key],
  });
  const home = useAction(
    (r: CatalogItem) => patch(`/${kind.path}/${r.id}`, { showOnHomepage: !r.showOnHomepage }),
    { success: "Kaydedildi.", invalidate: [key] },
  );
  const reorder = (ids: string[]) => {
    qc.setQueryData<CatalogItem[]>(key, (xs) =>
      xs ? [...xs].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)) : xs,
    );
    order.mutate(ids, { onError: () => void qc.invalidateQueries({ queryKey: key }) });
  };
  const missing = (r: CatalogItem) =>
    ready ? locales.filter((l) => !r.translations.some((t) => t.locale === l && t.name)) : [];
  const rows = q.data ?? [];
  const unused = rows.filter((r) => r.usage === 0);
  const untranslated = rows.filter((r) => missing(r).length);
  const shown = rows.filter(
    (r) =>
      (!term || r.translations.some((t) => searchKey(t.name).includes(searchKey(term.trim())))) &&
      (filter !== "unused" || r.usage === 0) &&
      (filter !== "missing" || missing(r).length > 0),
  );
  const filtered = Boolean(term || filter);
  const sort = useCardSort(
    shown.map((r) => r.id),
    can("catalog.update") && !filtered ? reorder : undefined,
  );
  const chip = (value: Exclude<Filter, null>, label: string, n: number) =>
    n || filter === value ? (
      <button
        type="button"
        className="ct-chip"
        aria-pressed={filter === value}
        onClick={() => setFilter(filter === value ? null : value)}
      >
        {label} <b>{n}</b>
      </button>
    ) : null;
  const photos = !hasIcon(kind.path);

  return (
    <section className={`ct ct-${kind.path}`} role="tabpanel" aria-label={kind.label}>
      <p className="ct-hint">{kind.hint}</p>
      <div className="ct-tools">
        <SearchBox
          live
          label="Ara"
          placeholder={`${kind.label} içinde ara`}
          value={term}
          onCommit={(v) => setTerm(v ?? "")}
        />
        {chip("unused", "Hiçbir villada yok", unused.length)}
        {chip("missing", "Çevirisi eksik", untranslated.length)}
        {sort.enabled ? (
          <span className="muted rg-hint">
            <span className="on-mouse">Sitedeki sırayı sürükleyerek değiştirebilirsiniz.</span>
            <span className="on-touch">Sitedeki sırayı oklarla değiştirebilirsiniz.</span>
          </span>
        ) : null}
      </div>
      <QueryView query={q} isEmpty={() => false} empty={null}>
        {() =>
          filtered && !shown.length ? (
            <EmptyState title="Kayıt bulunamadı">Aramayı veya süzgeci kaldırın.</EmptyState>
          ) : (
            <ul className={photos ? "rg-grid" : "ct-grid"}>
              {shown.map((r, i) => {
                const name = nameOf(r.translations);
                const lacks = missing(r);
                const use = r.usage ? `${r.usage} villada` : "Hiçbir villada yok";
                const open = can("catalog.update") ? () => setEdit(r) : undefined;
                const title = open ? (
                  <button type="button" className="ct-open" title="Düzenle" onClick={open}>
                    {name}
                  </button>
                ) : (
                  <span className="ct-open">{name}</span>
                );
                const lack = lacks.length ? (
                  <span className="ct-lack">{lacks.map(languageName).join(", ")} adı yok</span>
                ) : null;
                const arrows = sort.enabled ? (
                  <span className="rg-arrows">
                    <button
                      type="button"
                      className="rg-tool"
                      aria-label={`${name}: öne al`}
                      disabled={i === 0}
                      onClick={() => sort.place(r.id, i - 1)}
                    >
                      <Icon name="arrow-left" size={16} />
                    </button>
                    <button
                      type="button"
                      className="rg-tool"
                      aria-label={`${name}: arkaya al`}
                      disabled={i === shown.length - 1}
                      onClick={() => sort.place(r.id, i + 1)}
                    >
                      <Icon name="arrow-right" size={16} />
                    </button>
                  </span>
                ) : null;
                const item = {
                  style: { ["--i" as string]: Math.min(i, 12) },
                  ...sort.props(r.id, i),
                };
                return hasIcon(kind.path) ? (
                  <li key={r.id} className={`ct-card ${sort.classOf(r.id)}`} {...item}>
                    <span className="ct-glyph">
                      <FeatureIconGlyph
                        icon={featureIconFor(r.icon, name, CATALOG_ICON_FALLBACK[kind.path])}
                        size={26}
                      />
                    </span>
                    {title}
                    <span className={`ct-use ${r.usage ? "" : "is-none"}`}>{use}</span>
                    {lack}
                    {arrows ? <div className="rg-tools">{arrows}</div> : null}
                  </li>
                ) : (
                  <li key={r.id} className={`rg-card ${sort.classOf(r.id)}`} {...item}>
                    <div className="rg-photo">
                      {r.photo ? (
                        <img src={r.photo.url} alt="" loading="lazy" draggable={false} />
                      ) : (
                        <VillaScene id={r.id} bedrooms={3} />
                      )}
                    </div>
                    <div className="rg-tools">
                      {arrows}
                      {can("catalog.update") ? (
                        <button
                          type="button"
                          className="ct-star"
                          aria-pressed={Boolean(r.showOnHomepage)}
                          aria-label={`${name}: anasayfada göster`}
                          disabled={home.isPending}
                          onClick={() => home.mutate(r)}
                        >
                          <Icon name="star" size={15} />
                          {r.showOnHomepage ? "Anasayfada" : "Anasayfaya ekle"}
                        </button>
                      ) : r.showOnHomepage ? (
                        <span className="ct-star is-on">
                          <Icon name="star" size={15} /> Anasayfada
                        </span>
                      ) : null}
                    </div>
                    <div className="rg-body">
                      {title}
                      <span className="rg-count">
                        <span>{use}</span>
                        {lack}
                      </span>
                    </div>
                  </li>
                );
              })}
              {can("catalog.create") && !filtered ? (
                <li>
                  <button type="button" className="rg-add" onClick={() => setEdit("new")}>
                    <span>
                      <Icon name="plus" size={22} />
                    </span>
                    {kind.add}
                  </button>
                </li>
              ) : null}
            </ul>
          )
        }
      </QueryView>
      {edit ? (
        <ItemDialog
          path={kind.path}
          addLabel={kind.add}
          item={edit === "new" ? null : edit}
          onClose={() => setEdit(null)}
        />
      ) : null}
    </section>
  );
}
