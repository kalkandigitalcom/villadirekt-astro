import { useState } from "react";
import { Button, Checkbox, Modal, SelectField } from "../../components/ui.tsx";
import { del, patch, post } from "../../lib/api.ts";
import { useAction } from "../../lib/mutation.ts";
import { CoverField } from "../content/cover.tsx";
import { cleanTranslations, TranslationFields, type NameTranslation } from "../translations.tsx";
import { flattenRegions, nameOf, type RegionNode } from "../villas/hooks.ts";

export function RegionDialog({
  node,
  parentId,
  parentName,
  onClose,
}: {
  node: RegionNode | null;
  parentId: string | null;
  parentName?: string | undefined;
  onClose: () => void;
}) {
  const [tr, setTr] = useState<NameTranslation[]>(
    node?.translations.map((t) => ({ locale: t.locale, name: t.name, slug: t.slug })) ?? [],
  );
  const [isActive, setActive] = useState(node?.isActive ?? true);
  const [showInFilter, setShow] = useState(node?.showInFilter ?? true);
  const body = () => ({
    isActive,
    showInFilter,
    translations: cleanTranslations(tr),
  });
  const m = useAction(
    () => (node ? patch(`/regions/${node.id}`, body()) : post("/regions", { ...body(), parentId })),
    { success: "Bölge kaydedildi.", invalidate: [["regions"]], onSuccess: onClose },
  );
  return (
    <Modal
      open
      title={
        node ? "Bölgeyi düzenle" : parentName ? `${parentName} içine yeni bölge` : "Yeni ana bölge"
      }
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
        <Checkbox
          label="Sitede görünsün (kapatırsanız bölge sayfası gizlenir, villaları görünmeye devam eder)"
          checked={isActive}
          onChange={setActive}
        />
        <Checkbox
          label="Aramadaki bölge listesinde çıksın"
          checked={showInFilter}
          onChange={setShow}
        />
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

export function MoveDialog({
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
  // Kendisinin ve alt bölgelerinin içine taşınamaz.
  const inside = new Set([node.id, ...flattenRegions(node.children).map((r) => r.id)]);
  const options = flattenRegions(tree).filter((r) => !inside.has(r.id));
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
        label="Hangi bölgenin içine?"
        value={parentId}
        error={m.fieldErrors["parentId"]}
        onChange={(e) => setParentId(e.target.value)}
        options={[
          { value: "", label: "Hiçbiri, ana bölge olsun" },
          ...options.map((o) => ({ value: o.id, label: o.label })),
        ]}
      />
      <p className="muted">
        Alt bölgeleri ve villalarıyla birlikte taşınır. Sitedeki adresi değişmez.
      </p>
    </Modal>
  );
}

/** Silme: içinde alt bölge ya da villa varsa neden silinemediği baştan yazılır. */
export function DeleteDialog({
  node,
  onClose,
  onDeleted,
}: {
  node: RegionNode;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const m = useAction(() => del(`/regions/${node.id}`), {
    success: "Bölge silindi.",
    invalidate: [["regions"]],
    onSuccess: onDeleted,
  });
  const name = nameOf(node.translations);
  const why = [
    node.children.length ? `${node.children.length} alt bölge` : null,
    node.villaCount ? `${node.villaCount} villa` : null,
  ].filter((x) => x !== null);
  return (
    <Modal
      open
      title={why.length ? `${name} şu an silinemez` : `${name} silinsin mi?`}
      onClose={onClose}
      footer={
        why.length ? (
          <Button onClick={onClose}>Tamam</Button>
        ) : (
          <>
            <Button onClick={onClose}>Vazgeç</Button>
            <Button variant="danger" busy={m.isPending} onClick={() => m.mutate(undefined)}>
              Sil
            </Button>
          </>
        )
      }
    >
      <p>
        {why.length
          ? `İçinde ${why.join(" ve ")} var. Önce bunları başka bir bölgeye taşıyın.`
          : "Bölgenin sitedeki sayfası da kalkar. Bu işlem geri alınamaz."}
      </p>
    </Modal>
  );
}
