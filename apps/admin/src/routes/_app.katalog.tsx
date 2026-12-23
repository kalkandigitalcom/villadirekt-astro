import { CATALOG_ICON_FALLBACK, featureIconFor } from "@villa/contracts";
import { FeatureIconGlyph, FeatureIconPicker } from "../features/catalog/icon-picker.tsx";
import { CoverField } from "../features/content/cover.tsx";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import { Badge, Button, Checkbox, Modal, Tabs } from "../components/ui.tsx";
import {
  cleanTranslations,
  TranslationFields,
  type NameTranslation,
} from "../features/translations.tsx";
import {
  CATALOG_KINDS,
  nameOf,
  useCatalog,
  type CatalogItem,
  type CatalogPath,
} from "../features/villas/hooks.ts";
import { del, patch, post, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { useAction } from "../lib/mutation.ts";
import { Icon } from "../components/icon.tsx";

export const Route = createFileRoute("/_app/katalog")({
  validateSearch: z.object({
    tur: z
      .enum(["villa-types", "features", "house-rules", "price-inclusions", "distance-places"])
      .optional(),
  }),
  component: guarded(["catalog.view"], CatalogPage),
});

/** Villa tipleri, özellikler, ev kuralları, fiyata dahiller. Kullanımdaki kayıt silinemez (sunucu 409). */
function CatalogPage() {
  const { tur = "villa-types" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const kind = CATALOG_KINDS.find((k) => k.path === tur) ?? CATALOG_KINDS[0];
  const can = useCan();
  const q = useCatalog(kind.path);
  const [edit, setEdit] = useState<CatalogItem | "new" | null>(null);
  const inv = [["catalog", kind.path]];
  const order = useAction((ids: string[]) => put(`/${kind.path}/order`, { ids }), {
    success: "Sıra kaydedildi.",
    invalidate: inv,
  });
  const remove = useAction((id: string) => del(`/${kind.path}/${id}`), {
    success: "Silindi.",
    invalidate: inv,
  });
  return (
    <RequirePermission perms={["catalog.view"]}>
      <PageHeader
        title="Katalog"
        subtitle="Villa tipleri, özellikler, ev kuralları, fiyata dahil hizmetler ve mesafe yerleri."
        actions={
          can("catalog.create") ? (
            <Button variant="primary" onClick={() => setEdit("new")}>
              Yeni kayıt
            </Button>
          ) : null
        }
      />
      <Tabs<CatalogPath>
        value={kind.path}
        onChange={(t) => void navigate({ search: { tur: t } })}
        tabs={CATALOG_KINDS.map((k) => ({ value: k.path, label: k.label }))}
      />
      <p className="muted cat-hint">{KIND_HINT[kind.path]}</p>
      <QueryView
        query={q}
        isEmpty={(d) => d.length === 0}
        empty={
          <EmptyState title="Kayıt yok">
            {kind.label} henüz eklenmemiş. Villa formunda seçilebilmesi için kayıt ekleyin.
          </EmptyState>
        }
      >
        {(rows) => {
          const maxUse = Math.max(1, ...rows.map((r) => r.usage));
          return (
            <div className="stack">
              <dl className="mini-stats">
                <div>
                  <dt>Kayıt</dt>
                  <dd>{rows.length}</dd>
                </div>
                <div>
                  <dt>Kullanımda</dt>
                  <dd>{rows.filter((r) => r.usage > 0).length}</dd>
                </div>
                <div>
                  <dt>Kullanılmıyor</dt>
                  <dd>{rows.filter((r) => r.usage === 0).length}</dd>
                </div>
                {kind.slug ? (
                  <div>
                    <dt>Anasayfada</dt>
                    <dd>{rows.filter((r) => r.showOnHomepage).length}</dd>
                  </div>
                ) : null}
              </dl>
              <DataTable
                rows={rows}
                rowKey={(r) => r.id}
                columns={[
                  {
                    key: "ord",
                    header: "Sıra",
                    render: (r) => <span className="ord-num">{rows.indexOf(r) + 1}</span>,
                  },
                  {
                    key: "name",
                    header: "Ad",
                    render: (r) => (
                      <span className="cat-name">
                        {hasIcon(kind.path) ? (
                          <span
                            className="cat-icon"
                            title={r.icon ? "Seçilen ikon" : "Otomatik ikon (addan)"}
                          >
                            <FeatureIconGlyph
                              icon={featureIconFor(
                                r.icon,
                                nameOf(r.translations),
                                CATALOG_ICON_FALLBACK[kind.path],
                              )}
                            />
                          </span>
                        ) : null}
                        <strong>{nameOf(r.translations)}</strong>
                        <span className="locale-chips">
                          {r.translations.map((t) => (
                            <span key={t.locale} className="locale-chip">
                              {t.locale.toUpperCase()}
                            </span>
                          ))}
                        </span>
                      </span>
                    ),
                  },
                  ...(kind.slug
                    ? [
                        {
                          key: "home",
                          header: "Anasayfa",
                          render: (r: CatalogItem) =>
                            r.showOnHomepage ? <Badge tone="info">Gösteriliyor</Badge> : "—",
                        },
                      ]
                    : []),
                  {
                    key: "usage",
                    header: "Kullanan villa",
                    align: "right" as const,
                    render: (r) => (
                      <span className="usage">
                        <span className="usage-bar" aria-hidden>
                          <span style={{ width: `${(r.usage / maxUse) * 100}%` }} />
                        </span>
                        <span className="num">{r.usage}</span>
                      </span>
                    ),
                  },
                  {
                    key: "act",
                    header: "İşlem",
                    render: (r) => {
                      const i = rows.indexOf(r);
                      const ids = rows.map((x) => x.id);
                      const sw = (a: number, b: number) => {
                        const x = [...ids];
                        [x[a], x[b]] = [x[b] as string, x[a] as string];
                        return x;
                      };
                      return (
                        <span className="row">
                          {can("catalog.update") ? (
                            <>
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label="Yukarı"
                                disabled={i === 0}
                                onClick={() => order.mutate(sw(i, i - 1))}
                              >
                                <Icon name="arrow-up" />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label="Aşağı"
                                disabled={i === rows.length - 1}
                                onClick={() => order.mutate(sw(i, i + 1))}
                              >
                                <Icon name="arrow-down" />
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => setEdit(r)}>
                                Düzenle
                              </Button>
                            </>
                          ) : null}
                          {can("catalog.delete") ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={r.usage > 0}
                              title={
                                r.usage > 0 ? "Kullanımda; önce villalardan kaldırın" : undefined
                              }
                              onClick={() => confirm("Silinsin mi?") && remove.mutate(r.id)}
                            >
                              Sil
                            </Button>
                          ) : null}
                        </span>
                      );
                    },
                  },
                ]}
              />
            </div>
          );
        }}
      </QueryView>
      {edit ? (
        <ItemDialog
          path={kind.path}
          withSlug={kind.slug}
          item={edit === "new" ? null : edit}
          onClose={() => setEdit(null)}
        />
      ) : null}
    </RequirePermission>
  );
}

/** İkon seçilebilen katalog türleri (sitede ikonla listelenir). */
const hasIcon = (p: CatalogPath): p is keyof typeof CATALOG_ICON_FALLBACK =>
  p === "features" || p === "house-rules" || p === "price-inclusions" || p === "distance-places";

const KIND_HINT: Record<CatalogPath, string> = {
  "villa-types":
    "Sitede kategori olarak listelenir; kapak görseli ve anasayfa görünürlüğü buradan yönetilir.",
  features:
    "Villa detayında ve filtrelerde gösterilen olanaklar. Her özelliğe ikon seçilebilir; seçilmezse addan otomatik önerilir. İkon rengi ve boyutu Ayarlar'dan.",
  "house-rules":
    "Villa sayfasında misafirlere gösterilen kurallar. Her kurala ikon seçilebilir; seçilmezse addan otomatik önerilir.",
  "price-inclusions":
    "Fiyata dahil olan hizmetler; villa sayfasında listelenir. İkon seçilmezse addan önerilir, eşleşme yoksa tik işareti.",
  "distance-places":
    "Plaj, market, havalimanı gibi yerler; villa formunda Mesafeler adımında seçilip mesafesi girilir. İkon seçilmezse addan önerilir, eşleşme yoksa konum işareti.",
};

function ItemDialog({
  path,
  withSlug,
  item,
  onClose,
}: {
  path: CatalogPath;
  withSlug: boolean;
  item: CatalogItem | null;
  onClose: () => void;
}) {
  const [tr, setTr] = useState<NameTranslation[]>(item?.translations.map((t) => ({ ...t })) ?? []);
  const [home, setHome] = useState(item?.showOnHomepage ?? false);
  const [icon, setIcon] = useState<string | null>(item?.icon ?? null);
  const withIcon = hasIcon(path);
  const body = () => ({
    translations: cleanTranslations(tr),
    ...(withSlug ? { showOnHomepage: home } : {}),
    ...(withIcon ? { icon } : {}),
  });
  const m = useAction(
    () => (item ? patch(`/${path}/${item.id}`, body()) : post(`/${path}`, body())),
    { success: "Kaydedildi.", invalidate: [["catalog", path]], onSuccess: onClose },
  );
  return (
    <Modal
      open
      title={item ? "Düzenle" : "Yeni kayıt"}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" busy={m.isPending} onClick={() => m.mutate(undefined)}>
            Kaydet
          </Button>
        </>
      }
    >
      <div className="stack">
        <TranslationFields value={tr} onChange={setTr} withSlug={withSlug} errors={m.fieldErrors} />
        {withSlug ? <Checkbox label="Anasayfada göster" checked={home} onChange={setHome} /> : null}
        {withIcon ? (
          <FeatureIconPicker
            value={icon}
            name={tr.find((t) => t.locale === "tr")?.name ?? tr[0]?.name ?? ""}
            fallback={CATALOG_ICON_FALLBACK[path]}
            onChange={setIcon}
          />
        ) : null}
        {withSlug && item ? (
          <CoverField
            base="/villa-types"
            id={item.id}
            purpose="villa_type_cover"
            permission="catalog.update"
          />
        ) : null}
      </div>
    </Modal>
  );
}
