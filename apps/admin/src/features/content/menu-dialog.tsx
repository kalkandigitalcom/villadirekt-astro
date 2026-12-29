import { useQuery } from "@tanstack/react-query";
import { localizeHref, sitePath } from "@villa/domain";
import { useRef, useState } from "react";
import { Icon, type IconName } from "../../components/icon.tsx";
import { Button, Checkbox, Modal, SelectField, TextField } from "../../components/ui.tsx";
import { get, post, put } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { useAction } from "../../lib/mutation.ts";
import { formLocale } from "../inquiries.tsx";
import { flattenRegions, nameOf, useCatalog, useRegions } from "../villas/hooks.ts";
import { useBlogCategories } from "./hooks.ts";
import { useEnabledLocales } from "./locale-editor.tsx";

export type Source = "custom" | "page" | "villa_type" | "region" | "blog" | "blog_category";
export interface Item {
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
export const itemName = (i: Item) =>
  i.translations.find((t) => t.locale === "tr")?.name ?? i.translations[0]?.name ?? "(adsız)";

type Names = Record<string, string>;
/** Sitenin kendi ekranları: adresi kullanıcı yazmaz, menüdeki adı da hazır gelir. */
export const READY = [
  ["home", { tr: "Ana sayfa", de: "Startseite", en: "Home" }],
  ["all_villas", { tr: "Bütün villalar", de: "Alle Villen", en: "All villas" }],
  ["short_stays", { tr: "Kısa süreli tarihler", de: "Kurzaufenthalte", en: "Short stays" }],
  ["offer_request", { tr: "Teklif al", de: "Angebot anfragen", en: "Get an offer" }],
  ["blog", { tr: "Blog", de: "Blog", en: "Blog" }],
  ["contact", { tr: "İletişim", de: "Kontakt", en: "Contact" }],
  ["favorites", { tr: "Favoriler", de: "Favoriten", en: "Favorites" }],
  [
    "reservation_check",
    { tr: "Rezervasyon kontrol", de: "Buchungsstatus", en: "Reservation check" },
  ],
] as const;
export type Ready = (typeof READY)[number][0];

export const readyOf = (i: Pick<Item, "sourceType" | "href">): Ready | null => {
  if (i.sourceType === "blog") return "blog";
  if (i.sourceType !== "custom" || !i.href) return null;
  const path = localizeHref("tr", i.href);
  return READY.find(([k]) => sitePath("tr", k) === path)?.[0] ?? null;
};

/** Öğe nereye gidiyor: panelde okunur ad ve simge. */
export function targetOf(i: Item): { kind: string; name: string | null; icon: IconName } {
  const ready = readyOf(i);
  if (ready)
    return {
      kind: "Hazır ekran",
      name: READY.find(([k]) => k === ready)?.[1].tr ?? null,
      icon: "home",
    };
  switch (i.sourceType) {
    case "page":
      return { kind: "Yazı sayfası", name: i.sourceTitle, icon: "page" };
    case "region":
      return { kind: "Bölge", name: i.sourceTitle, icon: "pin" };
    case "villa_type":
      return { kind: "Villa tipi", name: i.sourceTitle, icon: "tag" };
    case "blog_category":
      return { kind: "Blog kategorisi", name: i.sourceTitle, icon: "edit" };
    default:
      return i.href === "#"
        ? { kind: "Yalnız başlık", name: null, icon: "heading" }
        : { kind: "Bağlantı", name: i.href, icon: "link" };
  }
}

type Kind = "ready" | "page" | "region" | "villa_type" | "blog_category" | "link" | "title";
const KINDS: { value: Kind; label: string; icon: IconName }[] = [
  { value: "ready", label: "Hazır ekran", icon: "home" },
  { value: "region", label: "Bölge", icon: "pin" },
  { value: "villa_type", label: "Villa tipi", icon: "tag" },
  { value: "page", label: "Yazı sayfası", icon: "page" },
  { value: "blog_category", label: "Blog kategorisi", icon: "edit" },
  { value: "link", label: "Başka adres", icon: "link" },
  { value: "title", label: "Yalnız başlık", icon: "heading" },
];
const kindOf = (i: Item): Kind =>
  readyOf(i)
    ? "ready"
    : i.sourceType === "custom" || i.sourceType === "blog"
      ? i.href === "#"
        ? "title"
        : "link"
      : i.sourceType;

const toNames = (rows: { locale: string; name: string }[]): Names =>
  Object.fromEntries(rows.map((t) => [t.locale, t.name]));

export function MenuDialog({
  item,
  parentId,
  roots,
  onClose,
}: {
  item: Item | null;
  parentId: string | null;
  roots: Item[];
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
        await get<{
          items: {
            id: string;
            title: string | null;
            titleTr?: string | null;
            isActive: boolean;
          }[];
        }>("/pages?limit=100")
      ).items,
  });
  const [kind, setKind] = useState<Kind>(item ? kindOf(item) : "ready");
  /** Seçilen kayıt ya da hazır ekran. */
  const [picked, setPicked] = useState(item ? (readyOf(item) ?? item.sourceId ?? "") : "");
  const [href, setHref] = useState(item && kindOf(item) === "link" ? (item.href ?? "") : "");
  const [under, setUnder] = useState(parentId ?? "");
  const [isActive, setActive] = useState(item?.isActive ?? can("content.publish"));
  const [names, setNames] = useState<Names>(() => toNames(item?.translations ?? []));
  /** Kendiliğinden dolan adlar: elle değiştirilmemişse başka kayıt seçilince yenilenir. */
  const auto = useRef<Names>({});
  const last = useRef("");

  const fill = (next: Names) => {
    const before = auto.current;
    auto.current = next;
    setNames((n) => {
      const out = { ...n };
      for (const l of locales)
        if (!out[l]?.trim() || out[l] === before[l]) out[l] = (next[l] ?? "").slice(0, 80);
      return out;
    });
  };
  const pick = async (id: string) => {
    setPicked(id);
    last.current = id;
    if (!id) return;
    if (kind === "ready") return fill({ ...READY.find(([k]) => k === id)?.[1] });
    if (kind === "region") {
      const node = flattenRegions(regions.data ?? []).find((r) => r.id === id)?.node;
      return fill(toNames(node?.translations ?? []));
    }
    if (kind === "villa_type")
      return fill(toNames(types.data?.find((t) => t.id === id)?.translations ?? []));
    try {
      const d = await get<{ translations: { locale: string; name?: string; title?: string }[] }>(
        kind === "page" ? `/pages/${id}` : `/blog/categories/${id}`,
      );
      if (last.current === id)
        fill(
          toNames(d.translations.map((t) => ({ locale: t.locale, name: t.title ?? t.name ?? "" }))),
        );
    } catch {
      // Ad kendiliğinden dolmazsa elle yazılır.
    }
  };

  const options: { value: string; label: string }[] =
    kind === "ready"
      ? READY.map(([value, n]) => ({ value, label: n.tr }))
      : kind === "page"
        ? (pages.data ?? []).map((p) => ({
            value: p.id,
            label: `${p.titleTr ?? p.title ?? "(başlıksız)"}${p.isActive ? "" : " (taslak)"}`,
          }))
        : kind === "region"
          ? flattenRegions(regions.data ?? []).map((r) => ({ value: r.id, label: r.label }))
          : kind === "villa_type"
            ? (types.data ?? []).map((t) => ({ value: t.id, label: nameOf(t.translations) }))
            : kind === "blog_category"
              ? (cats.data ?? []).map((c) => ({ value: c.id, label: c.name ?? "(adsız)" }))
              : [];
  const hasChildren = Boolean(item?.children?.length);
  const places = roots.filter((r) => r.id !== item?.id);

  const save = useAction(
    () => {
      const ready = kind === "ready" ? (picked as Ready | "") : "";
      const sourceType: Source =
        kind === "ready"
          ? ready === "blog"
            ? "blog"
            : "custom"
          : kind === "link" || kind === "title"
            ? "custom"
            : kind;
      const body = {
        parentId: under || null,
        sourceType,
        sourceId: sourceType === "custom" || sourceType === "blog" ? null : picked || null,
        href:
          sourceType !== "custom"
            ? null
            : kind === "title"
              ? "#"
              : kind === "link"
                ? href.trim() || null
                : ready
                  ? // Dil öneksiz yazılır; site her dilde o dilin adresine çevirir.
                    sitePath("tr", ready).replace(/^\/tr/, "")
                  : null,
        isActive,
        translations: locales
          .filter((l) => names[l]?.trim())
          .map((l) => ({ locale: l, name: (names[l] ?? "").trim() })),
      };
      return item ? put(`/menu/${item.id}`, body) : post("/menu", body);
    },
    { success: "Menü kaydedildi.", invalidate: [["menu"], ["pages"]], onSuccess: onClose },
  );
  const err = save.fieldErrors;
  return (
    <Modal
      open
      wide
      title={item ? "Menü başlığını düzenle" : parentId ? "Alt başlık ekle" : "Başlık ekle"}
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
      <div className="stack mn-form">
        <fieldset className="mn-kinds">
          <legend>Tıklanınca nereye gitsin?</legend>
          {KINDS.filter((k) => k.value !== "title" || !under).map((k) => (
            <button
              key={k.value}
              type="button"
              aria-pressed={kind === k.value}
              onClick={() => {
                setKind(k.value);
                setPicked("");
                last.current = "";
              }}
            >
              <Icon name={k.icon} size={18} /> {k.label}
            </button>
          ))}
        </fieldset>
        {kind === "link" ? (
          <TextField
            label="Adres"
            placeholder="https://…"
            hint="Başka bir siteye https:// ile, kendi sitenizde / ile başlayan adres yazın."
            value={href}
            error={err["href"]}
            onChange={(e) => setHref(e.target.value)}
          />
        ) : kind === "title" ? (
          <p className="muted">
            Kendisi bir yere gitmez, basınca altındaki başlıklar açılır. Alt başlığı yoksa sitede
            görünmez.
          </p>
        ) : (
          <SelectField
            label={KINDS.find((k) => k.value === kind)?.label ?? ""}
            value={picked}
            error={err["sourceId"] ?? err["href"]}
            onChange={(e) => void pick(e.target.value)}
            options={[{ value: "", label: "Seçin" }, ...options]}
          />
        )}
        <div className="mn-names">
          {locales.map((l) => (
            <TextField
              key={l}
              label={`Menüde görünen ad, ${formLocale(l)}${l === defaultLocale ? " *" : ""}`}
              value={names[l] ?? ""}
              error={err[`translations.${l}.name`]}
              maxLength={80}
              onChange={(e) => setNames({ ...names, [l]: e.target.value })}
              hint={l !== defaultLocale ? "Boşsa bu dilde menüde görünmez." : undefined}
            />
          ))}
        </div>
        {err["translations"] ? <p className="field-msg">{err["translations"]}</p> : null}
        {places.length ? (
          <SelectField
            label="Menüdeki yeri"
            value={under}
            disabled={hasChildren}
            error={err["parentId"]}
            hint={hasChildren ? "Alt başlıkları olduğu için ana menüde kalır." : undefined}
            onChange={(e) => {
              setUnder(e.target.value);
              if (e.target.value && kind === "title") setKind("ready");
            }}
            options={[
              { value: "", label: "Ana menüde" },
              ...places.map((r) => ({ value: r.id, label: `“${itemName(r)}” altında` })),
            ]}
          />
        ) : null}
        <div className={`ce-live fq-live ${isActive ? "is-live" : ""}`}>
          <Checkbox
            label="Sitede görünsün"
            checked={isActive}
            disabled={!can("content.publish")}
            onChange={setActive}
          />
        </div>
        {err["isActive"] ? <p className="field-msg">{err["isActive"]}</p> : null}
      </div>
    </Modal>
  );
}
