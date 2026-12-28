import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { sitePath } from "@villa/domain";
import { useState } from "react";
import { z } from "zod";
import { SearchBox } from "../components/filters.tsx";
import { Icon } from "../components/icon.tsx";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { Button } from "../components/ui.tsx";
import { DeleteDialog, MoveDialog, RegionDialog } from "../features/regions/dialogs.tsx";
import {
  flattenRegions,
  nameOf,
  useLocales,
  useRegions,
  type RegionNode,
} from "../features/villas/hooks.ts";
import { VillaScene } from "../features/villas/villa-scene.tsx";
import { put } from "../lib/api.ts";
import { useCan, useMe } from "../lib/auth.ts";
import { useAction } from "../lib/mutation.ts";
import { searchKey } from "../lib/search.ts";
import "../villas.css";
import "../regions.css";

export const Route = createFileRoute("/_app/bolgeler")({
  /** `bolge`: içine girilen bölge; geri tuşu bir üst seviyeye döner. */
  validateSearch: z.object({ bolge: z.string().optional() }),
  component: guarded(["regions.view"], RegionsPage),
});

const CHIPS = 8;
const DRAG_TYPE = "application/x-region";
const countOf = (n: RegionNode) => n.subtreeVillaCount ?? n.villaCount;

/** Kökten bölgeye giden yol (bölge dahil); bulunamazsa boş. */
function trailTo(nodes: RegionNode[], id: string): RegionNode[] {
  for (const n of nodes) {
    if (n.id === id) return [n];
    const rest = trailTo(n.children, id);
    if (rest.length) return [n, ...rest];
  }
  return [];
}

/** Kardeşlerin yeni sırası ağaçta hemen görünür; sunucu yanıtı beklenmez. */
function withOrder(nodes: RegionNode[], parentId: string | null, ids: string[]): RegionNode[] {
  const sorted = (xs: RegionNode[]) =>
    [...xs].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  if (!parentId) return sorted(nodes);
  return nodes.map((n) => ({
    ...n,
    children: n.id === parentId ? sorted(n.children) : withOrder(n.children, parentId, ids),
  }));
}

/**
 * Bölgeler: her seviye fotoğraflı kartlarla görünür, karta basınca içine girilir (en fazla 6 seviye). Taşıma ve
 * sıralama sunucuda döngü/derinlik kontrolüyle yapılır.
 */
function RegionsPage() {
  const can = useCan();
  const q = useRegions();
  const qc = useQueryClient();
  const navigate = useNavigate({ from: Route.fullPath });
  const { bolge } = Route.useSearch();
  const [term, setTerm] = useState("");
  const [edit, setEdit] = useState<{ node: RegionNode | null; parent: RegionNode | null } | null>(
    null,
  );
  const [moving, setMoving] = useState<RegionNode | null>(null);
  const [deleting, setDeleting] = useState<RegionNode | null>(null);
  const order = useAction(
    ({ parentId, ids }: { parentId: string | null; ids: string[] }) =>
      put(`/regions/${parentId ?? "root"}/children-order`, { ids }),
    { success: "Sıra kaydedildi.", invalidate: [["regions"]] },
  );
  const reorder = (parentId: string | null, ids: string[]) => {
    qc.setQueryData<RegionNode[]>(["regions"], (t) => (t ? withOrder(t, parentId, ids) : t));
    order.mutate(
      { parentId, ids },
      { onError: () => void qc.invalidateQueries({ queryKey: ["regions"] }) },
    );
  };
  const tree = q.data ?? [];
  const trail = bolge ? trailTo(tree, bolge) : [];
  const here = trail.at(-1) ?? null;
  const canAdd = can("regions.create") && (!here || here.depth < 5);
  const all = flattenRegions(tree).map((r) => r.node);
  const villas = tree.reduce((n, r) => n + countOf(r), 0);
  const found = term
    ? all.filter((n) => n.translations.some((t) => searchKey(t.name).includes(searchKey(term))))
    : null;

  return (
    <RequirePermission perms={["regions.view"]}>
      <PageHeader
        title="Bölgeler"
        subtitle={
          q.data
            ? `${all.length} bölge, ${villas} villa. İçindekileri görmek için bölgeye basın.`
            : "Villaların listelendiği bölgeler."
        }
        actions={
          // Bölge varken ekleme, kartların sonundaki "Yeni ana bölge" ile yapılır.
          can("regions.create") && q.data?.length === 0 ? (
            <Button variant="primary" onClick={() => setEdit({ node: null, parent: null })}>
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
        {() => (
          <div className="rg">
            <div className="rg-search">
              <SearchBox
                label="Bölge ara"
                placeholder="Bölge adı ara"
                value={term}
                onCommit={(v) => setTerm(v ?? "")}
              />
            </div>
            {found ? (
              found.length ? (
                <RegionGrid
                  key="ara"
                  nodes={found}
                  pathOf={(n) =>
                    trailTo(tree, n.id)
                      .slice(0, -1)
                      .map((x) => nameOf(x.translations))
                      .join(", ")
                  }
                  onOpen={() => setTerm("")}
                  onEdit={(node) => setEdit({ node, parent: null })}
                />
              ) : (
                <EmptyState title="Bölge bulunamadı">Aramayı değiştirmeyi deneyin.</EmptyState>
              )
            ) : (
              <>
                {here ? (
                  <RegionHero
                    node={here}
                    trail={trail.slice(0, -1)}
                    onEdit={() => setEdit({ node: here, parent: null })}
                    onMove={() => setMoving(here)}
                    onDelete={() => setDeleting(here)}
                  />
                ) : null}
                {here && !here.children.length && !canAdd ? null : (
                  <RegionGrid
                    key={here?.id ?? "ana"}
                    nodes={here ? here.children : tree}
                    onReorder={(ids) => reorder(here?.id ?? null, ids)}
                    onEdit={(node) => setEdit({ node, parent: null })}
                    onAdd={canAdd ? () => setEdit({ node: null, parent: here }) : undefined}
                    addLabel={
                      here ? `${nameOf(here.translations)} içine bölge ekle` : "Yeni ana bölge"
                    }
                  />
                )}
              </>
            )}
          </div>
        )}
      </QueryView>
      {edit ? (
        <RegionDialog
          node={edit.node}
          parentId={edit.parent?.id ?? null}
          parentName={edit.parent ? nameOf(edit.parent.translations) : undefined}
          onClose={() => setEdit(null)}
        />
      ) : null}
      {moving ? <MoveDialog node={moving} tree={tree} onClose={() => setMoving(null)} /> : null}
      {deleting ? (
        <DeleteDialog
          node={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            void navigate({ search: { bolge: deleting.parentId ?? undefined }, replace: true });
          }}
        />
      ) : null}
    </RequirePermission>
  );
}

function RegionPhoto({ node, large = false }: { node: RegionNode; large?: boolean }) {
  const src = large ? node.photo?.largeUrl : node.photo?.url;
  return src ? (
    <img src={src} alt="" loading={large ? "eager" : "lazy"} draggable={false} />
  ) : (
    <VillaScene id={node.id} bedrooms={3} />
  );
}

function Flags({ node }: { node: RegionNode }) {
  return (
    <>
      {!node.isActive ? <span className="rg-flag">Sitede gizli</span> : null}
      {!node.showInFilter ? <span className="rg-flag">Aramada çıkmaz</span> : null}
    </>
  );
}

/** İçine girilen bölge: geniş fotoğraf, yol ve bütün işlemler. */
function RegionHero({
  node,
  trail,
  onEdit,
  onMove,
  onDelete,
}: {
  node: RegionNode;
  trail: RegionNode[];
  onEdit: () => void;
  onMove: () => void;
  onDelete: () => void;
}) {
  const can = useCan();
  const me = useMe();
  const locales = useLocales();
  const main = node.translations.find((t) => t.locale === locales.data?.defaultLocale);
  const site =
    node.effectivelyActive && main?.slug && me.data?.siteUrl
      ? me.data.siteUrl.replace(/\/$/, "") + sitePath(main.locale, "region", main.slug)
      : null;
  return (
    <section className="rg-hero" key={node.id}>
      <div className="rg-photo">
        <RegionPhoto node={node} large />
      </div>
      <nav className="rg-trail" aria-label="Bölge yolu">
        <Link to="/bolgeler" search={{}}>
          <Icon name="arrow-left" size={15} /> Tüm bölgeler
        </Link>
        {trail.map((t) => (
          <Link key={t.id} to="/bolgeler" search={{ bolge: t.id }}>
            {nameOf(t.translations)}
          </Link>
        ))}
      </nav>
      <div className="rg-hero-main">
        <div>
          <h2>{nameOf(node.translations)}</h2>
          <p>
            <span>{countOf(node)} villa</span>
            {node.children.length ? <span>{node.children.length} alt bölge</span> : null}
            <Flags node={node} />
          </p>
          {node.photo && !node.photo.own && can("regions.update") ? (
            <small>
              Bu fotoğraf bölgedeki bir villadan. Kendi fotoğrafını Düzenle’den ekleyebilirsiniz.
            </small>
          ) : null}
        </div>
        <div className="rg-acts">
          {can("villas.view") ? (
            <Link to="/villalar" search={{ regionId: node.id }} className="rg-act">
              <Icon name="home" size={15} /> Villaları gör
            </Link>
          ) : null}
          {site ? (
            <a href={site} target="_blank" rel="noopener" className="rg-act">
              <Icon name="external" size={15} /> Sitede gör
            </a>
          ) : null}
          {can("regions.update") ? (
            <>
              <button type="button" className="rg-act" onClick={onMove}>
                <Icon name="swap" size={15} /> Taşı
              </button>
              <button type="button" className="rg-act" onClick={onEdit}>
                <Icon name="edit" size={15} /> Düzenle
              </button>
            </>
          ) : null}
          {can("regions.delete") ? (
            <button type="button" className="rg-act is-danger" onClick={onDelete}>
              <Icon name="trash" size={15} /> Sil
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/** Aynı seviyedeki bölgeler. Fareyle sürükleyerek ya da oklarla sıralanır; sitedeki sıra da budur. */
function RegionGrid({
  nodes,
  pathOf,
  onOpen,
  onEdit,
  onReorder,
  onAdd,
  addLabel,
}: {
  nodes: RegionNode[];
  /** Aramada: bölgenin içinde bulunduğu üst bölgeler. */
  pathOf?: (n: RegionNode) => string;
  onOpen?: () => void;
  onEdit: (n: RegionNode) => void;
  onReorder?: (ids: string[]) => void;
  onAdd?: (() => void) | undefined;
  addLabel?: string;
}) {
  const can = useCan();
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const sortable = Boolean(onReorder) && can("regions.update") && nodes.length > 1;
  const ids = nodes.map((n) => n.id);
  const place = (id: string, to: number) => {
    const next = ids.filter((x) => x !== id);
    next.splice(to, 0, id);
    onReorder?.(next);
  };
  return (
    <>
      {sortable ? (
        <p className="muted rg-hint">
          <span className="on-mouse">Sıralamak için kartı sürükleyip bırakın.</span>
          <span className="on-touch">Sıralamak için ok düğmelerini kullanın.</span>
        </p>
      ) : null}
      <ul className="rg-grid">
        {nodes.map((n, i) => {
          const name = nameOf(n.translations);
          const path = pathOf?.(n);
          return (
            <li
              key={n.id}
              className={`rg-card ${n.isActive ? "" : "is-off"} ${dragId === n.id ? "is-dragging" : ""} ${overId === n.id && dragId !== n.id ? "is-over" : ""}`}
              style={{ ["--i" as string]: Math.min(i, 12) }}
              draggable={sortable}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData(DRAG_TYPE, n.id);
                setDragId(n.id);
              }}
              onDragEnd={() => {
                setDragId(null);
                setOverId(null);
              }}
              onDragOver={(e) => {
                if (!dragId) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (overId !== n.id) setOverId(n.id);
              }}
              onDrop={(e) => {
                if (!dragId) return;
                e.preventDefault();
                if (dragId !== n.id) place(dragId, i);
                setDragId(null);
                setOverId(null);
              }}
            >
              <div className="rg-photo">
                <RegionPhoto node={n} />
              </div>
              <div className="rg-tools">
                {sortable ? (
                  <span className="rg-arrows">
                    <button
                      type="button"
                      className="rg-tool"
                      aria-label={`${name}: öne al`}
                      disabled={i === 0}
                      onClick={() => place(n.id, i - 1)}
                    >
                      <Icon name="arrow-left" size={16} />
                    </button>
                    <button
                      type="button"
                      className="rg-tool"
                      aria-label={`${name}: arkaya al`}
                      disabled={i === nodes.length - 1}
                      onClick={() => place(n.id, i + 1)}
                    >
                      <Icon name="arrow-right" size={16} />
                    </button>
                  </span>
                ) : null}
                {can("regions.update") ? (
                  <button
                    type="button"
                    className="rg-tool"
                    aria-label={`${name}: düzenle`}
                    title="Düzenle"
                    onClick={() => onEdit(n)}
                  >
                    <Icon name="edit" size={16} />
                  </button>
                ) : null}
              </div>
              <div className="rg-body">
                {path ? <span className="rg-path">{path}</span> : null}
                <Link
                  to="/bolgeler"
                  search={{ bolge: n.id }}
                  className="rg-name"
                  draggable={false}
                  onClick={onOpen}
                >
                  {name}
                </Link>
                <span className="rg-count">
                  <span>{countOf(n)} villa</span>
                  <Flags node={n} />
                </span>
                {n.children.length ? (
                  <span className="rg-chips">
                    {n.children.slice(0, CHIPS).map((ch) => (
                      <Link
                        key={ch.id}
                        to="/bolgeler"
                        search={{ bolge: ch.id }}
                        draggable={false}
                        onClick={onOpen}
                      >
                        {nameOf(ch.translations)} <b>{countOf(ch)}</b>
                      </Link>
                    ))}
                    {n.children.length > CHIPS ? (
                      <span>+{n.children.length - CHIPS} bölge</span>
                    ) : null}
                  </span>
                ) : null}
              </div>
            </li>
          );
        })}
        {onAdd ? (
          <li>
            <button type="button" className="rg-add" onClick={onAdd}>
              <span>
                <Icon name="plus" size={22} />
              </span>
              {addLabel}
            </button>
          </li>
        ) : null}
      </ul>
    </>
  );
}
