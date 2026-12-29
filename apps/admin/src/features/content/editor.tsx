import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useBlocker, useNavigate } from "@tanstack/react-router";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Icon } from "../../components/icon.tsx";
import { PageHeader } from "../../components/layout.tsx";
import { QueryView } from "../../components/states.tsx";
import { Badge, Button, Checkbox, Modal } from "../../components/ui.tsx";
import { ApiError, del, get, post, put } from "../../lib/api.ts";
import { useCan, useMe } from "../../lib/auth.ts";
import { formatDateTime } from "../../lib/format.ts";
import { useAction } from "../../lib/mutation.ts";
import { formLocale } from "../inquiries.tsx";
import { AssetPicker, type AssetView } from "./asset-picker.tsx";
import {
  LocaleEditor,
  toLocaleValues,
  toTranslations,
  useEnabledLocales,
  type LocaleField,
  type LocaleValues,
  type LocaleView,
} from "./locale-editor.tsx";

/**
 * Sayfa ve blog yazısı için ortak düzenleyici: yayın (yalnız content.publish), noindex, kapak görseli, çok
 * dilli içerik, iyimser kilit (409 → güncel hâli yükle), silme. Kural ve doğrulama API'de; burada yalnız form.
 */
export type PageUse = "menu" | "privacy" | "terms" | "cookies";
const NEEDED =
  "Rezervasyon formu bu sayfaya bağlantı veriyor. Kapatır veya silerseniz sitede rezervasyon talebi alınmaz.";

export interface EditorDetail {
  id: string;
  isActive: boolean;
  noindex: boolean;
  coverAssetId: string | null;
  cover: AssetView | null;
  updatedAt: string;
  /** Sayfanın özel görevi (rezervasyon formu metni, çerez sayfası, menü). */
  uses?: PageUse[];
  translations: Record<string, unknown>[];
}

export interface EditorConfig<D extends EditorDetail, X> {
  title: string;
  /** Belirtme hâli: "sayfayı", "yazıyı". */
  one: string;
  listLabel: string;
  listPath: "/icerik/sayfalar" | "/icerik/blog";
  detailPath: "/icerik/sayfalar/$id" | "/icerik/blog/$id";
  endpoint: string;
  queryKey: string;
  coverPurpose: string;
  fields: LocaleField[];
  /** Ek alanlar (yazı: kategori, yazar, yayın tarihi, OG görseli). */
  initialExtra: (d: D | null) => X;
  extraBody: (x: X) => Record<string, unknown>;
  renderExtra?: (
    x: X,
    set: (patch: Partial<X>) => void,
    ctx: { disabled: boolean; errors: Record<string, string> },
  ) => ReactNode;
  publicPath?: (locale: string, slug: string) => string;
  /** Ek alanlar tamamlanmamışsa engelleme nedeni (ör. tarih var, saat yok); kayıt gönderilmez. */
  blockSave?: (x: X) => string | null;
}

export function ContentEditor<D extends EditorDetail, X>({
  id,
  config,
}: {
  id: string;
  config: EditorConfig<D, X>;
}) {
  const isNew = id === "yeni";
  const q = useQuery({
    queryKey: [config.queryKey, id],
    queryFn: () => get<D>(`${config.endpoint}/${id}`),
    enabled: !isNew,
    // Bağlantı gidip gelince yazılanların üstüne sunucudaki sürüm kurulmasın.
    refetchOnReconnect: false,
  });
  const [view, setView] = useState<LocaleView>({});
  if (isNew)
    return (
      <EditorForm<D, X>
        key="new"
        detail={null}
        config={config}
        view={view}
        onView={setView}
        onReload={() => undefined}
      />
    );
  return (
    <QueryView query={q}>
      {(d) => (
        <EditorForm<D, X>
          key={d.updatedAt}
          detail={d}
          config={config}
          view={view}
          onView={setView}
          onReload={() => void q.refetch()}
        />
      )}
    </QueryView>
  );
}

function EditorForm<D extends EditorDetail, X>({
  detail,
  config,
  view,
  onView,
  onReload,
}: {
  detail: D | null;
  config: EditorConfig<D, X>;
  view: LocaleView;
  onView: (v: LocaleView) => void;
  onReload: () => void;
}) {
  const can = useCan();
  const qc = useQueryClient();
  const navigate = useNavigate();
  // Dil listesi yüklenmeden kayıt, açık dillerin çevirilerini göndermez ve sunucu onları siler.
  const { locales, ready: localesReady } = useEnabledLocales();
  const [isActive, setActive] = useState(detail?.isActive ?? false);
  const [noindex, setNoindex] = useState(detail?.noindex ?? false);
  const [cover, setCover] = useState<AssetView | null>(detail?.cover ?? null);
  const [values, setValues] = useState<LocaleValues>(() =>
    toLocaleValues(detail?.translations ?? [], config.fields),
  );
  const [extra, setExtra] = useState<X>(() => config.initialExtra(detail));
  const [order, setOrder] = useState<string[]>([]);
  const canEdit = detail ? can("content.update") : can("content.create");
  const canPublish = can("content.publish");
  const me = useMe();
  const isLive = detail?.isActive;
  const [asking, setAsking] = useState(false);
  const state = JSON.stringify([isActive, noindex, cover?.id ?? null, values, extra]);
  const start = useRef(state);
  const dirty = state !== start.current;
  /** Kayıt veya silme bitti: açılan ekrana geçişte "kaydedilmedi" sorulmaz. */
  const done = useRef(false);
  const leave = useBlocker({
    shouldBlockFn: () => canEdit && dirty && !done.current,
    enableBeforeUnload: () => canEdit && dirty && !done.current,
    withResolver: true,
  });

  const save = useAction(
    () => {
      const { list, order: o } = toTranslations(values, locales, config.fields);
      setOrder(o);
      const body = {
        ...(detail ? { expectedUpdatedAt: detail.updatedAt } : {}),
        isActive,
        noindex,
        coverAssetId: cover?.id ?? null,
        ...config.extraBody(extra),
        translations: list,
      };
      return detail
        ? put<D>(`${config.endpoint}/${detail.id}`, body)
        : post<D>(config.endpoint, body);
    },
    {
      success: "Kaydedildi.",
      invalidate: [[config.queryKey]],
      onSuccess: (r) => {
        done.current = true;
        qc.setQueryData([config.queryKey, r.id], r);
        if (!detail) void navigate({ to: config.detailPath, params: { id: r.id } });
      },
    },
  );
  const remove = useAction(() => del(`${config.endpoint}/${detail?.id ?? ""}`), {
    success: "Silindi.",
    invalidate: [[config.queryKey]],
    onSuccess: () => {
      done.current = true;
      void navigate({ to: config.listPath });
    },
  });
  const conflict =
    save.error instanceof ApiError &&
    save.error.isConflict &&
    /değiştirildi/.test(save.error.message);
  const blocked = config.blockSave?.(extra) ?? null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!blocked) save.mutate(undefined);
  };
  const slugs = (detail?.translations ?? [])
    .map((t) => ({ locale: String(t["locale"]), slug: String(t["slug"] ?? "") }))
    .filter((t) => t.slug && locales.includes(t.locale));
  const name = String(
    ["tr", ...locales]
      .map((l) => detail?.translations.find((t) => t["locale"] === l))
      .map((t) => t?.["title"])
      .find(Boolean) ?? "",
  );
  const site = isLive ? me.data?.siteUrl?.replace(/\/$/, "") : undefined;
  const needed = detail?.uses?.some((u) => u === "privacy" || u === "terms") ?? false;
  const lockedDelete = Boolean(isLive && !canPublish);

  return (
    <form className="stack ce" onSubmit={submit} noValidate>
      <PageHeader
        title={detail ? name || "(başlıksız)" : `Yeni ${config.title.toLowerCase()}`}
        subtitle={
          detail ? (
            <span>
              {isLive ? <Badge tone="success">Yayında</Badge> : <Badge>Taslak</Badge>} Son
              değişiklik: {formatDateTime(detail.updatedAt)}
            </span>
          ) : undefined
        }
        back={{ to: config.listPath, label: config.listLabel }}
        actions={
          canEdit ? (
            <Button
              type="submit"
              variant="primary"
              busy={save.isPending}
              disabled={!localesReady || !!blocked}
            >
              Kaydet
            </Button>
          ) : null
        }
      />
      {blocked ? (
        // Alan hatası zaten role="alert" ile duyurulur; bu şerit görsel özet (çift duyuru olmasın).
        <div className="alert alert-warning">{blocked}</div>
      ) : null}
      {conflict ? (
        <div className="alert alert-warning row" role="alert">
          {save.error?.message}
          <Button size="sm" onClick={() => (save.reset(), onReload())}>
            Güncel hâli yükle
          </Button>
        </div>
      ) : null}
      <div className="ce-layout">
        <section className="ce-paper">
          <LocaleEditor
            fields={config.fields}
            value={values}
            onChange={setValues}
            errors={save.fieldErrors}
            order={order}
            disabled={!canEdit}
            previewPath={config.publicPath}
            view={view}
            onView={onView}
          />
        </section>
        <aside className="ce-side" aria-label="Yayın ve ayarlar">
          <section className={`ce-box ce-live ${isActive ? "is-live" : ""}`}>
            <Checkbox
              label="Yayında"
              checked={isActive}
              disabled={!canPublish || !canEdit}
              onChange={setActive}
            />
            <p>
              {isActive
                ? noindex
                  ? "Sitede açık, Google’da çıkmaz."
                  : "Sitede açık, Google’da çıkabilir."
                : "Taslak, sitede görünmez."}
              {isActive !== Boolean(isLive) ? " Kaydedince uygulanır." : ""}
            </p>
            {needed && isLive && !isActive ? (
              <p className="alert alert-warning" role="alert">
                {NEEDED}
              </p>
            ) : null}
            {!canPublish ? (
              <p>Yayına alma/kaldırma yetkiniz yok; kayıt taslak olarak saklanır.</p>
            ) : null}
            {save.fieldErrors["isActive"] ? (
              <p className="field-msg">{save.fieldErrors["isActive"]}</p>
            ) : null}
            <Checkbox
              label="Google’da çıkmasın"
              checked={noindex}
              disabled={!canEdit}
              onChange={setNoindex}
            />
          </section>
          {config.publicPath && slugs.length > 0 ? (
            <section className="ce-box">
              <h2>{site ? "Sitede aç" : "Sitedeki adresi"}</h2>
              <ul className="ce-paths" aria-label="Sitedeki adresler">
                {slugs.map((s) => {
                  const path = config.publicPath?.(s.locale, s.slug) ?? "";
                  const inner = (
                    <>
                      <b>{formLocale(s.locale)}</b>
                      <span>{path}</span>
                    </>
                  );
                  return (
                    <li key={s.locale}>
                      {site ? (
                        <a href={site + path} target="_blank" rel="noopener">
                          {inner}
                          <Icon name="external" size={16} />
                        </a>
                      ) : (
                        <span>{inner}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
          <section className="ce-box">
            <AssetPicker
              label="Kapak görseli"
              purpose={config.coverPurpose}
              value={cover}
              disabled={!canEdit}
              onChange={setCover}
              hint="Sayfanın üstünde görünür. Yatay ve geniş bir fotoğraf seçin."
            />
            {save.fieldErrors["coverAssetId"] ? (
              <p className="field-msg">{save.fieldErrors["coverAssetId"]}</p>
            ) : null}
          </section>
          {config.renderExtra ? (
            <section className="ce-box">
              <h2>Ayrıntılar</h2>
              <div className="stack">
                {config.renderExtra(extra, (p) => setExtra((x) => ({ ...x, ...p })), {
                  disabled: !canEdit,
                  errors: save.fieldErrors,
                })}
              </div>
            </section>
          ) : null}
          {detail && can("content.delete") ? (
            <button
              type="button"
              className="ce-del"
              disabled={lockedDelete}
              title={lockedDelete ? "Yayındaki kaydı silmek için yayın yetkisi gerekir" : undefined}
              onClick={() => setAsking(true)}
            >
              <Icon name="trash" size={16} /> Bu {config.one} sil
            </button>
          ) : null}
        </aside>
      </div>
      {canEdit && dirty ? (
        <div className="save-bar ce-bar" role="status">
          <p>Kaydedilmemiş değişiklikler var.</p>
          <Button
            type="submit"
            variant="primary"
            busy={save.isPending}
            disabled={!localesReady || !!blocked}
          >
            Değişiklikleri kaydet
          </Button>
        </div>
      ) : null}
      {asking ? (
        <Modal
          open
          title={`Bu ${config.one} silinsin mi?`}
          onClose={() => setAsking(false)}
          footer={
            <>
              <Button onClick={() => setAsking(false)}>Vazgeç</Button>
              <Button
                variant="danger"
                busy={remove.isPending}
                onClick={() => remove.mutate(undefined)}
              >
                Kalıcı olarak sil
              </Button>
            </>
          }
        >
          <div className="stack">
            {needed ? <p className="alert alert-warning">{NEEDED}</p> : null}
            <p>
              “{name}” bütün dilleriyle silinir ve geri alınamaz. Yalnızca siteden kaldırmak
              isterseniz yayından kaldırmanız yeterli.
            </p>
          </div>
        </Modal>
      ) : null}
      {leave.status === "blocked" ? (
        <Modal
          open
          title="Kaydedilmemiş değişiklikler var"
          onClose={() => leave.reset()}
          footer={
            <>
              <Button onClick={() => leave.reset()}>Burada kal</Button>
              <Button variant="danger" onClick={() => leave.proceed()}>
                Kaydetmeden çık
              </Button>
            </>
          }
        >
          <p>Şimdi çıkarsanız yazdıklarınız kaybolur.</p>
        </Modal>
      ) : null}
    </form>
  );
}
