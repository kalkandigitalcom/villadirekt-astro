import { CATALOG_ICON_FALLBACK } from "@villa/contracts";
import { useState } from "react";
import { Button, Checkbox, Modal } from "../../components/ui.tsx";
import { del, patch, post } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { useAction } from "../../lib/mutation.ts";
import { CoverField } from "../content/cover.tsx";
import { cleanTranslations, TranslationFields, type NameTranslation } from "../translations.tsx";
import { nameOf, type CatalogItem, type CatalogPath } from "../villas/hooks.ts";
import { FeatureIconPicker } from "./icon-picker.tsx";

/** İkon seçilebilen katalog türleri (sitede ikonla listelenir). */
export const hasIcon = (p: CatalogPath): p is keyof typeof CATALOG_ICON_FALLBACK =>
  p !== "villa-types";

export function ItemDialog({
  path,
  addLabel,
  item,
  onClose,
}: {
  path: CatalogPath;
  /** Yeni kayıt penceresinin başlığı ("Yeni özellik"). */
  addLabel: string;
  item: CatalogItem | null;
  onClose: () => void;
}) {
  const can = useCan();
  const withSlug = path === "villa-types";
  const [tr, setTr] = useState<NameTranslation[]>(item?.translations.map((t) => ({ ...t })) ?? []);
  const [home, setHome] = useState(item?.showOnHomepage ?? false);
  const [icon, setIcon] = useState<string | null>(item?.icon ?? null);
  const [asking, setAsking] = useState(false);
  const invalidate = [["catalog", path]];
  const body = () => ({
    translations: cleanTranslations(tr),
    ...(withSlug ? { showOnHomepage: home } : { icon }),
  });
  const save = useAction(
    () => (item ? patch(`/${path}/${item.id}`, body()) : post(`/${path}`, body())),
    { success: "Kaydedildi.", invalidate, onSuccess: onClose },
  );
  const remove = useAction(() => del(`/${path}/${item?.id}`), {
    success: "Silindi.",
    invalidate,
    onSuccess: onClose,
  });
  const name = item ? nameOf(item.translations) : "";
  if (item && asking)
    return (
      <Modal
        key="sil"
        open
        title={item.usage ? `${name} şu an silinemez` : `${name} silinsin mi?`}
        onClose={() => setAsking(false)}
        footer={
          item.usage ? (
            <Button onClick={() => setAsking(false)}>Tamam</Button>
          ) : (
            <>
              <Button onClick={() => setAsking(false)}>Vazgeç</Button>
              <Button
                variant="danger"
                busy={remove.isPending}
                onClick={() => remove.mutate(undefined)}
              >
                Sil
              </Button>
            </>
          )
        }
      >
        <p>
          {item.usage
            ? `${item.usage} villada kullanılıyor. Önce o villalardan kaldırın.`
            : "Hiçbir villada kullanılmıyor. Bu işlem geri alınamaz."}
        </p>
      </Modal>
    );
  return (
    <Modal
      key="form"
      open
      title={item ? name : addLabel}
      onClose={onClose}
      footer={
        <>
          {item && can("catalog.delete") ? (
            <Button variant="ghost" className="ct-delete" onClick={() => setAsking(true)}>
              Sil
            </Button>
          ) : null}
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate(undefined)}>
            Kaydet
          </Button>
        </>
      }
    >
      <div className="stack">
        <TranslationFields
          value={tr}
          onChange={setTr}
          withSlug={withSlug}
          errors={save.fieldErrors}
        />
        {withSlug ? <Checkbox label="Anasayfada göster" checked={home} onChange={setHome} /> : null}
        {hasIcon(path) ? (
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
