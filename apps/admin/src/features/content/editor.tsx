import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent, type ReactNode } from "react";
import { PageHeader } from "../../components/layout.tsx";
import { QueryView } from "../../components/states.tsx";
import { Badge, Button, Card, Checkbox } from "../../components/ui.tsx";
import { ApiError, del, get, post, put } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { formatDateTime } from "../../lib/format.ts";
import { useAction } from "../../lib/mutation.ts";
import { AssetPicker, type AssetView } from "./asset-picker.tsx";
import {
  LocaleEditor,
  toLocaleValues,
  toTranslations,
  useEnabledLocales,
  type LocaleField,
  type LocaleValues,
} from "./locale-editor.tsx";

/**
 * Sayfa ve blog yazısı için ortak düzenleyici: yayın (yalnız content.publish), noindex, kapak görseli, çok
 * dilli içerik, iyimser kilit (409 → güncel hâli yükle), silme. Kural ve doğrulama API'de; burada yalnız form.
 */
export interface EditorDetail {
  id: string;
  isActive: boolean;
  noindex: boolean;
  coverAssetId: string | null;
  cover: AssetView | null;
  updatedAt: string;
  translations: Record<string, unknown>[];
}

export interface EditorConfig<D extends EditorDetail, X> {
  title: string;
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
  });
  if (isNew)
    return <EditorForm<D, X> key="new" detail={null} config={config} onReload={() => undefined} />;
  return (
    <QueryView query={q}>
      {(d) => (
        <EditorForm<D, X>
          key={d.updatedAt}
          detail={d}
          config={config}
          onReload={() => void q.refetch()}
        />
      )}
    </QueryView>
  );
}

function EditorForm<D extends EditorDetail, X>({
  detail,
  config,
  onReload,
}: {
  detail: D | null;
  config: EditorConfig<D, X>;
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
        qc.setQueryData([config.queryKey, r.id], r);
        if (!detail) void navigate({ to: config.detailPath, params: { id: r.id } });
      },
    },
  );
  const remove = useAction(() => del(`${config.endpoint}/${detail?.id ?? ""}`), {
    success: "Silindi.",
    invalidate: [[config.queryKey]],
    onSuccess: () => void navigate({ to: config.listPath }),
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
  const slugs = (detail?.translations ?? []).map((t) => ({
    locale: String(t["locale"]),
    slug: String(t["slug"] ?? ""),
  }));

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <PageHeader
        title={detail ? config.title : `Yeni ${config.title.toLowerCase()}`}
        subtitle={
          detail ? (
            <span>
              {detail.isActive ? <Badge tone="success">Yayında</Badge> : <Badge>Taslak</Badge>} Son
              değişiklik: {formatDateTime(detail.updatedAt)}
            </span>
          ) : undefined
        }
        back={{ to: config.listPath, label: "Liste" }}
        actions={
          <>
            {detail && can("content.delete") ? (
              <Button
                variant="danger"
                busy={remove.isPending}
                disabled={detail.isActive && !canPublish}
                title={
                  detail.isActive && !canPublish
                    ? "Yayındaki kaydı silmek için yayın yetkisi gerekir"
                    : undefined
                }
                onClick={() =>
                  confirm("Kalıcı olarak silinsin mi? Eski adresler de kaldırılır.") &&
                  remove.mutate(undefined)
                }
              >
                Sil
              </Button>
            ) : null}
            {canEdit ? (
              <Button
                type="submit"
                variant="primary"
                busy={save.isPending}
                disabled={!localesReady || !!blocked}
              >
                Kaydet
              </Button>
            ) : null}
          </>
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
        <Card
          title="İçerik"
          className="ce-main"
          actions={
            <span className="ce-locales" aria-label="Çeviri durumu">
              {locales.map((l) => (
                <span
                  key={l}
                  className={`locale-chip ${values[l]?.[config.fields[0]?.key ?? "title"]?.trim() ? "is-done" : ""}`}
                  title={
                    values[l]?.[config.fields[0]?.key ?? "title"]?.trim()
                      ? "Çeviri var"
                      : "Çeviri yok"
                  }
                >
                  {l.toUpperCase()}
                </span>
              ))}
            </span>
          }
        >
          <div>
            <LocaleEditor
              fields={config.fields}
              value={values}
              onChange={setValues}
              errors={save.fieldErrors}
              order={order}
              disabled={!canEdit}
              previewPath={config.publicPath}
            />
          </div>
        </Card>
        <aside className="ce-side" aria-label="Yayın ve ayarlar">
          <Card title="Yayın">
            <div className="stack">
              <div className={`ce-state ${isActive ? "is-live" : ""}`}>
                <span className="ce-dot" aria-hidden />
                <span>
                  <strong>{isActive ? "Yayında" : "Taslak"}</strong>
                  <span className="muted">
                    {isActive
                      ? noindex
                        ? "Sitede görünür; arama motorlarına kapalı."
                        : "Sitede ve arama motorlarında görünür."
                      : "Sitede görünmez."}
                    {detail && isActive !== detail.isActive ? " Kaydedince uygulanır." : ""}
                  </span>
                </span>
              </div>
              <Checkbox
                label="Yayında"
                checked={isActive}
                disabled={!canPublish || !canEdit}
                onChange={setActive}
              />
              {!canPublish ? (
                <p className="muted">
                  Yayına alma/kaldırma yetkiniz yok; kayıt taslak olarak saklanır.
                </p>
              ) : null}
              <Checkbox
                label="Arama motorlarına kapalı (noindex)"
                checked={noindex}
                disabled={!canEdit}
                onChange={setNoindex}
              />
              {save.fieldErrors["isActive"] ? (
                <p className="field-msg">{save.fieldErrors["isActive"]}</p>
              ) : null}
              {config.publicPath && slugs.length > 0 ? (
                <ul className="ce-paths" aria-label="Sitedeki adresler">
                  {slugs.map((s) => (
                    <li key={s.locale}>
                      <span className="locale-chip">{s.locale.toUpperCase()}</span>
                      <span className="code">{config.publicPath?.(s.locale, s.slug)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {canEdit ? (
                <Button
                  type="submit"
                  variant="primary"
                  className="btn-cta ce-save"
                  busy={save.isPending}
                  disabled={!localesReady || !!blocked}
                  aria-label="Kaydet (yan panel)"
                >
                  Kaydet
                </Button>
              ) : null}
            </div>
          </Card>
          <Card title="Görsel">
            <div>
              <AssetPicker
                label="Kapak görseli"
                purpose={config.coverPurpose}
                value={cover}
                disabled={!canEdit}
                onChange={setCover}
                hint="En az 600 px; WebP boyutları otomatik üretilir."
              />
              {save.fieldErrors["coverAssetId"] ? (
                <p className="field-msg">{save.fieldErrors["coverAssetId"]}</p>
              ) : null}
            </div>
          </Card>
          {config.renderExtra ? (
            <Card title="Ayrıntılar">
              <div className="stack">
                {config.renderExtra(extra, (p) => setExtra((x) => ({ ...x, ...p })), {
                  disabled: !canEdit,
                  errors: save.fieldErrors,
                })}
              </div>
            </Card>
          ) : null}
        </aside>
      </div>
    </form>
  );
}
