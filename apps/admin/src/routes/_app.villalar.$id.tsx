import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { z } from "zod";
import { RequirePermission, guarded } from "../components/layout.tsx";
import { QueryView } from "../components/states.tsx";
import { Badge, Button, Card, Modal, Tabs } from "../components/ui.tsx";
import { VF_STEPS, VillaGeneralForm } from "../features/villas/general-form.tsx";
import { VillaImages } from "../features/villas/images.tsx";
import { VillaPrices } from "../features/villas/prices.tsx";
import { READINESS_LABEL, type VillaDetail } from "../features/villas/types.ts";
import { VillaScene } from "../features/villas/villa-scene.tsx";
import "../villas.css";
import { ApiError, del, get, post, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDateTime } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";
import { Icon } from "../components/icon.tsx";

type Tab = "genel" | "gorseller" | "fiyatlar" | "yayin";
type VfStepId = (typeof VF_STEPS)[number]["id"];
export const Route = createFileRoute("/_app/villalar/$id")({
  validateSearch: z.object({
    tab: z.enum(["genel", "gorseller", "fiyatlar", "yayin"]).optional(),
    /** Genel sekmesindeki form adımı (soldaki menü). */
    adim: z.enum(VF_STEPS.map((s) => s.id) as [VfStepId, ...VfStepId[]]).optional(),
  }),
  component: guarded(["villas.view"], VillaPage),
});

function VillaPage() {
  const { id } = Route.useParams();
  const { tab = "genel", adim } = Route.useSearch();
  const navigate = Route.useNavigate();
  const can = useCan();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["villa", id], queryFn: () => get<VillaDetail>(`/villas/${id}`) });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["villa", id] });
  const save = useAction(
    (body: Record<string, unknown>) => put<VillaDetail>(`/villas/${id}`, body),
    {
      success: (v) =>
        v.isActive || v.deletedAt
          ? "Villa kaydedildi."
          : v.readiness.blocking.length
            ? `Villa kaydedildi — taslakta, sitede görünmüyor. Yayın için eksik: ${v.readiness.blocking
                .map((b) => READINESS_LABEL[b.code] ?? b.code)
                .join(", ")}.`
            : "Villa kaydedildi — hâlâ taslakta. Sitede görünmesi için Yayın sekmesinden yayına alın.",
      onSuccess: (v) => (
        qc.setQueryData(["villa", id], v),
        void qc.invalidateQueries({ queryKey: ["villas"] })
      ),
    },
  );
  const conflict = save.error instanceof ApiError && save.error.isConflict;
  return (
    <RequirePermission perms={["villas.view"]}>
      <QueryView query={q}>
        {(v) => (
          <>
            <VillaHero
              v={v}
              actions={
                can("availability.view") ? (
                  <Link to="/takvim" search={{ villaId: id }} className="btn btn-secondary btn-md">
                    Takvim
                  </Link>
                ) : null
              }
              onPublishTab={() => void navigate({ search: { tab: "yayin" }, replace: true })}
            />
            <Tabs<Tab>
              value={tab}
              onChange={(t) => void navigate({ search: { tab: t }, replace: true })}
              tabs={[
                { value: "genel", label: "Genel" },
                { value: "gorseller", label: `Görseller (${v.images.length})` },
                { value: "fiyatlar", label: "Fiyatlar", hidden: !can("prices.view") },
                {
                  value: "yayin",
                  label: `Yayın${v.readiness.blocking.length ? ` (${v.readiness.blocking.length} eksik)` : ""}`,
                },
              ]}
            />
            {!v.isActive && !v.deletedAt ? (
              <DraftNotice
                villa={v}
                onPublishTab={
                  tab === "yayin"
                    ? null
                    : () => void navigate({ search: { tab: "yayin" }, replace: true })
                }
              />
            ) : null}
            {tab === "genel" ? (
              <>
                {conflict ? (
                  <div className="alert alert-warning row" role="alert">
                    {save.error?.message}
                    <Button size="sm" onClick={() => (save.reset(), refresh())}>
                      Güncel hâlini yükle
                    </Button>
                  </div>
                ) : null}
                <VillaGeneralForm
                  key={v.revision}
                  villa={v}
                  busy={save.isPending}
                  fieldErrors={save.fieldErrors}
                  issues={save.issues}
                  onSave={(b) => save.mutate(b)}
                  step={adim ?? "temel"}
                  onStep={(s) =>
                    void navigate({
                      search: { tab: "genel", ...(s === "temel" ? {} : { adim: s }) },
                      replace: true,
                    })
                  }
                />
              </>
            ) : tab === "gorseller" ? (
              <VillaImages villaId={id} images={v.images} onChanged={refresh} />
            ) : tab === "fiyatlar" ? (
              <VillaPrices
                villaId={id}
                villa={v}
                onVillaSaved={(nv) => (
                  qc.setQueryData(["villa", id], nv),
                  void qc.invalidateQueries({ queryKey: ["villas"] })
                )}
              />
            ) : (
              <PublishPanel villa={v} onChanged={refresh} />
            )}
          </>
        )}
      </QueryView>
    </RequirePermission>
  );
}

/** Villa başlığı: kapak görseli, ad, durum, özet bilgiler ve yayın hazırlığı. */
function VillaHero({
  v,
  actions,
  onPublishTab,
}: {
  v: VillaDetail;
  actions: ReactNode;
  onPublishTab: () => void;
}) {
  const cover =
    v.images.find((i) => i.isCover && i.status === "ready") ??
    v.images.find((i) => i.status === "ready");
  const src =
    cover?.variants.filter((x) => x.width <= 1600).sort((a, b) => b.width - a.width)[0]?.url ??
    cover?.variants[0]?.url;
  const publicTitle =
    v.translations.find((t) => t.locale === "tr")?.title ?? v.translations[0]?.title;
  const total = Object.keys(READINESS_LABEL).length;
  const ok = Math.max(0, total - v.readiness.blocking.length);
  return (
    <section className="villa-hero has-cover">
      {src ? (
        <img className="villa-hero-img" src={src} alt="" />
      ) : (
        <VillaScene id={v.id} bedrooms={v.bedrooms} className="villa-hero-img" />
      )}
      <div className="villa-hero-inner">
        <div className="villa-hero-main">
          <Link to="/villalar" className="back-link">
            <Icon name="chevron-left" size={15} /> Villalar
          </Link>
          <div className="rd-title-row">
            <h1>{v.realTitle ?? publicTitle ?? "Villa"}</h1>
            {v.deletedAt ? (
              <Badge tone="danger">Silinmiş</Badge>
            ) : v.isActive ? (
              <Badge tone="success">Yayında</Badge>
            ) : (
              <Badge>Taslak</Badge>
            )}
          </div>
          <p className="subtitle">
            {v.realTitle && publicTitle && publicTitle !== v.realTitle
              ? `Sitede: ${publicTitle} · `
              : ""}
            Revizyon {v.revision}
            {v.publishedAt ? ` · Yayın: ${formatDateTime(v.publishedAt)}` : ""}
          </p>
          <ul className="villa-facts">
            <li>{v.maxGuests ? `${v.maxGuests} kişi` : "Kapasite yok"}</li>
            <li>{v.bedrooms ?? "—"} yatak odası</li>
            <li>{v.bathrooms ?? "—"} banyo</li>
            <li>{v.images.length} görsel</li>
            {v.owner ? (
              <li>Sahip: {[v.owner.firstName, v.owner.lastName].filter(Boolean).join(" ")}</li>
            ) : null}
          </ul>
        </div>
        <div className="villa-hero-side">
          {actions}
          <button type="button" className="ready-pill" onClick={onPublishTab}>
            <span className="ready-bar" aria-hidden>
              <span style={{ width: `${(ok / total) * 100}%` }} />
            </span>
            {v.readiness.blocking.length
              ? `Yayın için ${v.readiness.blocking.length} eksik`
              : "Yayına hazır"}
          </button>
        </div>
      </div>
    </section>
  );
}

/**
 * Taslak villa her sekmede açıkça belirtilir: villa sessizce taslakta kalmasın (ör. görsel yüklenemediği için
 * "Hazır görsel yok" eksiği varken yalnız Yayın sekmesine bakılmadan fark edilmeyebilir).
 */
function DraftNotice({
  villa,
  onPublishTab,
}: {
  villa: VillaDetail;
  onPublishTab: (() => void) | null;
}) {
  const { blocking } = villa.readiness;
  return (
    <div className={`alert ${blocking.length ? "alert-warning" : "alert-info"} row`} role="status">
      <span>
        <strong>Taslak — sitede görünmüyor.</strong>{" "}
        {blocking.length
          ? `Yayına alınabilmesi için eksik: ${blocking.map((b) => READINESS_LABEL[b.code] ?? b.code).join(", ")}.`
          : "Eksik yok; Yayın sekmesinden yayına alabilirsiniz."}
      </span>
      {onPublishTab ? (
        <Button size="sm" onClick={onPublishTab}>
          Yayın sekmesine git
        </Button>
      ) : null}
    </div>
  );
}

/** Karşılanan koşulun olumlu ifadesi (kontrol listesi). */
const OK_LABEL: Record<string, string> = {
  MISSING_DEFAULT_TRANSLATION: "Varsayılan dilde başlık var",
  MISSING_REGION: "Bölge seçili",
  INACTIVE_REGION: "Bölge aktif",
  MISSING_CAPACITY: "Kapasite girildi",
  NO_IMAGES: "Hazır görsel var",
  NO_COVER: "Kapak görseli seçili",
  NO_FUTURE_PRICES: "Gelecek 12 ay için fiyat var",
  PRICE_GAPS: "Fiyatsız dönem yok",
  MISSING_TRANSLATION: "Tüm dillerde çeviri var",
  IMAGES_PROCESSING: "Bekleyen görsel işlemi yok",
  MISSING_OWNER: "Mülk sahibi seçili",
};
const okLabel = (code: string, fallback: string) => OK_LABEL[code] ?? fallback;

function PublishPanel({ villa, onChanged }: { villa: VillaDetail; onChanged: () => void }) {
  const can = useCan();
  const [link, setLink] = useState<string | null>(null);
  const inv = { invalidate: [["villas"]], onSuccess: onChanged };
  const publish = useAction(() => post(`/villas/${villa.id}/publish`), {
    success: "Villa yayına alındı.",
    ...inv,
  });
  const unpublish = useAction(() => post(`/villas/${villa.id}/unpublish`), {
    success: "Villa yayından kaldırıldı.",
    ...inv,
  });
  const remove = useAction(() => del(`/villas/${villa.id}`), {
    success: "Villa silindi (geri yüklenebilir).",
    ...inv,
  });
  const restore = useAction(() => post(`/villas/${villa.id}/restore`), {
    success: "Villa geri yüklendi (taslak).",
    ...inv,
  });
  const privateLink = useAction(
    () => post<{ path: string; url: string | null }>(`/villas/${villa.id}/private-link`),
    {
      success: "Gizli bağlantı oluşturuldu.",
      onSuccess: (r) => (setLink(r.url ?? r.path), onChanged()),
    },
  );
  const revokeLink = useAction(() => del(`/villas/${villa.id}/private-link`), {
    success: "Gizli bağlantı kaldırıldı.",
    onSuccess: onChanged,
  });
  const { blocking, warnings } = villa.readiness;
  return (
    <div className="stack">
      <Card title="Yayın kontrolü">
        {blocking.length === 0 ? (
          <div className="alert alert-info">Yayın için engel yok.</div>
        ) : null}
        <ul className="checklist">
          {blocking.map((b) => (
            <li key={b.code + (b.detail ?? "")} className="ck-bad">
              <span className="ck-icon" aria-hidden>
                <Icon name="x" size={14} />
              </span>
              <Badge tone="danger">Eksik</Badge> {READINESS_LABEL[b.code] ?? b.code}{" "}
              {b.detail ?? ""}
            </li>
          ))}
          {warnings.map((w) => (
            <li key={w.code + (w.detail ?? "")} className="ck-warn">
              <span className="ck-icon" aria-hidden>
                !
              </span>
              <Badge tone="warning">Uyarı</Badge> {READINESS_LABEL[w.code] ?? w.code}{" "}
              {w.detail ?? ""}
            </li>
          ))}
          {Object.entries(READINESS_LABEL)
            .filter(
              ([code]) =>
                !blocking.some((b) => b.code === code) && !warnings.some((w) => w.code === code),
            )
            .map(([code, label]) => (
              <li key={code} className="ck-ok">
                <span className="ck-icon" aria-hidden>
                  <Icon name="check" size={14} />
                </span>
                {okLabel(code, label)}
              </li>
            ))}
        </ul>
        <div className="row">
          {!villa.deletedAt && !villa.isActive && can("villas.publish") ? (
            <Button
              variant="primary"
              disabled={blocking.length > 0}
              busy={publish.isPending}
              onClick={() => publish.mutate(undefined)}
            >
              Yayına al
            </Button>
          ) : null}
          {villa.isActive && can("villas.publish") ? (
            <Button busy={unpublish.isPending} onClick={() => unpublish.mutate(undefined)}>
              Yayından kaldır
            </Button>
          ) : null}
          {!villa.deletedAt && can("villas.delete") ? (
            <Button
              variant="danger"
              busy={remove.isPending}
              onClick={() =>
                confirm("Villa silinsin mi? (Geri yüklenebilir)") && remove.mutate(undefined)
              }
            >
              Sil
            </Button>
          ) : null}
          {villa.deletedAt && can("villas.delete") ? (
            <Button busy={restore.isPending} onClick={() => restore.mutate(undefined)}>
              Geri yükle
            </Button>
          ) : null}
        </div>
      </Card>
      {!villa.deletedAt && can("villas.update") ? (
        <Card title="Gizli bağlantı (yayında değilken paylaşmak için)">
          <p className="muted">
            Bağlantı yalnız oluşturulduğunda gösterilir; yenisi oluşturulursa eskisi geçersiz olur.
          </p>
          <div className="row">
            <Button busy={privateLink.isPending} onClick={() => privateLink.mutate(undefined)}>
              {villa.hasPrivateLink ? "Yeni bağlantı oluştur" : "Bağlantı oluştur"}
            </Button>
            {villa.hasPrivateLink ? (
              <Button
                variant="ghost"
                busy={revokeLink.isPending}
                onClick={() => revokeLink.mutate(undefined)}
              >
                Kaldır
              </Button>
            ) : null}
          </div>
        </Card>
      ) : null}
      {link ? (
        <Modal
          open
          title="Gizli bağlantı"
          onClose={() => setLink(null)}
          footer={<Button onClick={() => setLink(null)}>Kapat</Button>}
        >
          <div className="alert alert-warning">Bu bağlantı yalnız şimdi gösterilir.</div>
          <p className="code">{link}</p>
        </Modal>
      ) : null}
    </div>
  );
}
