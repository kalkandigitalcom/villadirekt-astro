import { CoverField } from "../features/content/cover.tsx";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { SearchBox } from "../components/filters.tsx";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { Badge, Button, Checkbox, Modal, SelectField, TextField } from "../components/ui.tsx";
import {
  cleanTranslations,
  TranslationFields,
  type NameTranslation,
} from "../features/translations.tsx";
import { flattenRegions, nameOf, useRegions, type RegionNode } from "../features/villas/hooks.ts";
import { del, patch, post, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { useAction } from "../lib/mutation.ts";
import { searchKey } from "../lib/search.ts";
import { Icon } from "../components/icon.tsx";

export const Route = createFileRoute("/_app/bolgeler")({
  component: guarded(["regions.view"], RegionsPage),
});

/** Bölge ağacı (en fazla 6 seviye). Taşıma ve sıralama sunucuda döngü/derinlik kontrolüyle yapılır. */
function RegionsPage() {
  const can = useCan();
  const q = useRegions();
  const [edit, setEdit] = useState<{ node: RegionNode | null; parentId: string | null } | null>(
    null,
  );
  const [moving, setMoving] = useState<RegionNode | null>(null);
  const order = useAction(
    ({ parentId, ids }: { parentId: string | null; ids: string[] }) =>
      put(parentId ? `/regions/${parentId}/children-order` : "/regions/root/children-order", {
        ids,
      }),
    { success: "Sıra kaydedildi.", invalidate: [["regions"]] },
  );
  const remove = useAction((id: string) => del(`/regions/${id}`), {
    success: "Bölge silindi.",
    invalidate: [["regions"]],
  });

  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [term, setTerm] = useState("");
  const toggle = (id: string) =>
    setClosed((c) => {
      const x = new Set(c);
      if (x.has(id)) x.delete(id);
      else x.add(id);
      return x;
    });
  // Arama: adı eşleşen bölge ve onu içeren üst dallar görünür kalır (yalnız görüntü; veri değişmez).
  const matches = (n: RegionNode): boolean =>
    !term ||
    n.translations.some((t) => searchKey(t.name).includes(searchKey(term))) ||
    n.children.some(matches);

  const renderNodes = (nodes: RegionNode[], parentId: string | null) => (
    <ul className={`rtree ${parentId ? "rtree-sub" : ""}`}>
      {nodes.filter(matches).map((n, i) => (
        <li key={n.id}>
          <div className={`rnode ${n.isActive ? "" : "is-off"}`}>
            {n.children.length ? (
              <button
                type="button"
                className="rnode-toggle"
                aria-expanded={!closed.has(n.id) || Boolean(term)}
                aria-label={`${nameOf(n.translations)} alt bölgeleri`}
                onClick={() => toggle(n.id)}
              >
                <Icon name="chevron-right" />
              </button>
            ) : (
              <span className="rnode-leaf" aria-hidden />
            )}
            <span className="rnode-name">
              <strong>{nameOf(n.translations)}</strong>
              <span className="rnode-meta">
                <span className="rnode-count">{n.villaCount} villa</span>
                {n.children.length ? <span>{n.children.length} alt bölge</span> : null}
                {!n.isActive ? <Badge>Pasif</Badge> : null}
                {!n.showInFilter ? <Badge tone="info">Filtrede gizli</Badge> : null}
              </span>
            </span>
            <span className="rnode-actions">
              {can("regions.update") ? (
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label="Yukarı"
                    disabled={i === 0}
                    onClick={() =>
                      order.mutate({
                        parentId,
                        ids: swap(
                          nodes.map((x) => x.id),
                          i,
                          i - 1,
                        ),
                      })
                    }
                  >
                    <Icon name="arrow-up" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label="Aşağı"
                    disabled={i === nodes.length - 1}
                    onClick={() =>
                      order.mutate({
                        parentId,
                        ids: swap(
                          nodes.map((x) => x.id),
                          i,
                          i + 1,
                        ),
                      })
                    }
                  >
                    <Icon name="arrow-down" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setEdit({ node: n, parentId: n.parentId })}
                  >
                    Düzenle
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setMoving(n)}>
                    Taşı
                  </Button>
                </>
              ) : null}
              {can("regions.create") && n.depth < 5 ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setEdit({ node: null, parentId: n.id })}
                >
                  Alt bölge
                </Button>
              ) : null}
              {can("regions.delete") ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    confirm(`"${nameOf(n.translations)}" silinsin mi?`) && remove.mutate(n.id)
                  }
                >
                  Sil
                </Button>
              ) : null}
            </span>
          </div>
          {n.children.length && (!closed.has(n.id) || term) ? renderNodes(n.children, n.id) : null}
        </li>
      ))}
    </ul>
  );

  return (
    <RequirePermission perms={["regions.view"]}>
      <PageHeader
        title="Bölgeler"
        subtitle="Villaların listelendiği bölge ağacı (en fazla 6 seviye)."
        actions={
          can("regions.create") ? (
            <Button variant="primary" onClick={() => setEdit({ node: null, parentId: null })}>
              Ana bölge ekle
            </Button>
          ) : null
        }
      />
      <QueryView
        query={q}
        isEmpty={(d) => d.length === 0}
        empty={
          <EmptyState title="Bölge yok">
            Villaların listelenmesi ve filtrelenmesi için önce ana bölge ekleyin.
          </EmptyState>
        }
      >
        {(tree) => {
          const all = flattenRegions(tree).map((r) => r.node);
          return (
            <div className="stack">
              <dl className="mini-stats">
                <div>
                  <dt>Toplam bölge</dt>
                  <dd>{all.length}</dd>
                </div>
                <div>
                  <dt>Aktif</dt>
                  <dd>{all.filter((r) => r.isActive).length}</dd>
                </div>
                <div>
                  <dt>Ana bölge</dt>
                  <dd>{tree.length}</dd>
                </div>
                <div>
                  <dt>Villa (ana bölgeler)</dt>
                  <dd>{tree.reduce((n, r) => n + r.villaCount, 0)}</dd>
                </div>
              </dl>
              <section className="card rtree-card">
                <div className="rtree-tools">
                  <SearchBox
                    label="Bölge ara"
                    placeholder="Bölge adı ara"
                    value={term}
                    onCommit={(v) => setTerm(v ?? "")}
                  />
                  <span className="row">
                    <Button size="sm" variant="ghost" onClick={() => setClosed(new Set())}>
                      Tümünü aç
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setClosed(new Set(all.filter((r) => r.children.length).map((r) => r.id)))
                      }
                    >
                      Tümünü kapat
                    </Button>
                  </span>
                </div>
                {renderNodes(tree, null)}
              </section>
            </div>
          );
        }}
      </QueryView>
      {edit ? (
        <RegionDialog node={edit.node} parentId={edit.parentId} onClose={() => setEdit(null)} />
      ) : null}
      {moving ? (
        <MoveDialog node={moving} tree={q.data ?? []} onClose={() => setMoving(null)} />
      ) : null}
    </RequirePermission>
  );
}

const swap = (ids: string[], a: number, b: number) => {
  const x = [...ids];
  [x[a], x[b]] = [x[b] as string, x[a] as string];
  return x;
};

function RegionDialog({
  node,
  parentId,
  onClose,
}: {
  node: RegionNode | null;
  parentId: string | null;
  onClose: () => void;
}) {
  const [tr, setTr] = useState<NameTranslation[]>(
    node?.translations.map((t) => ({ locale: t.locale, name: t.name, slug: t.slug })) ?? [],
  );
  const [isActive, setActive] = useState(node?.isActive ?? true);
  const [showInFilter, setShow] = useState(node?.showInFilter ?? true);
  const [lat, setLat] = useState(node?.latitude ?? "");
  const [lng, setLng] = useState(node?.longitude ?? "");
  const body = () => ({
    isActive,
    showInFilter,
    latitude: lat === "" ? null : Number(lat),
    longitude: lng === "" ? null : Number(lng),
    translations: cleanTranslations(tr),
  });
  const m = useAction(
    () => (node ? patch(`/regions/${node.id}`, body()) : post("/regions", { ...body(), parentId })),
    { success: "Bölge kaydedildi.", invalidate: [["regions"]], onSuccess: onClose },
  );
  return (
    <Modal
      open
      title={node ? "Bölgeyi düzenle" : "Yeni bölge"}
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
        <TranslationFields value={tr} onChange={setTr} withSlug errors={m.fieldErrors} />
        <div className="grid grid-2">
          <TextField
            label="Enlem"
            inputMode="decimal"
            value={lat}
            onChange={(e) => setLat(e.target.value)}
          />
          <TextField
            label="Boylam"
            inputMode="decimal"
            value={lng}
            onChange={(e) => setLng(e.target.value)}
          />
        </div>
        <Checkbox
          label="Aktif (pasif bölgenin sayfası ve filtresi gizlenir; villaları görünür)"
          checked={isActive}
          onChange={setActive}
        />
        <Checkbox label="Arama filtresinde göster" checked={showInFilter} onChange={setShow} />
        {node ? (
          <CoverField
            base="/regions"
            id={node.id}
            purpose="region_cover"
            permission="regions.update"
          />
        ) : null}
      </div>
    </Modal>
  );
}

function MoveDialog({
  node,
  tree,
  onClose,
}: {
  node: RegionNode;
  tree: RegionNode[];
  onClose: () => void;
}) {
  const [parentId, setParentId] = useState(node.parentId ?? "");
  const m = useAction(() => post(`/regions/${node.id}/move`, { parentId: parentId || null }), {
    success: "Bölge taşındı.",
    invalidate: [["regions"]],
    onSuccess: onClose,
  });
  const options = flattenRegions(tree).filter((r) => r.id !== node.id);
  return (
    <Modal
      open
      title={`Taşı: ${nameOf(node.translations)}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" busy={m.isPending} onClick={() => m.mutate(undefined)}>
            Taşı
          </Button>
        </>
      }
    >
      <SelectField
        label="Yeni üst bölge"
        value={parentId}
        error={m.fieldErrors["parentId"]}
        onChange={(e) => setParentId(e.target.value)}
        options={[
          { value: "", label: "(Ana bölge)" },
          ...options.map((o) => ({ value: o.id, label: o.label })),
        ]}
      />
      <p className="muted">
        Kendi alt bölgesine taşıma ve 6 seviyeyi aşma sunucuda engellenir. Adresler (slug) değişmez.
      </p>
    </Modal>
  );
}
