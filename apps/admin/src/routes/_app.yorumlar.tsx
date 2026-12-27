import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { DateField } from "../components/date-picker.tsx";
import { StatusTabs } from "../components/filters.tsx";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import {
  Badge,
  Button,
  Checkbox,
  Modal,
  Pagination,
  TextAreaField,
  TextField,
} from "../components/ui.tsx";
import { useVillaOptions } from "../features/reservations/hooks.ts";
import { VillaSearch } from "../features/reservations/villa-search.tsx";
import { del, get, post, put, qs } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDate } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";
import { Icon } from "../components/icon.tsx";

/**
 * Misafir yorumları: sitedeki formdan gelenler onay bekler. Onaylanan yorum villa sayfasında görünür ve puan
 * ortalamasına girer; öne çıkan yorum (villa başına bir) listenin başında vurgulanır. Geçmiş misafirlerin
 * yorumları elle de eklenebilir.
 */
export const Route = createFileRoute("/_app/yorumlar")({
  component: guarded(["reviews.view"], ReviewsPage),
});

type Status = "pending" | "approved" | "all";
interface ReviewRow {
  id: string;
  villaId: string;
  villaTitle: string | null;
  guestName: string;
  rating: number;
  comment: string;
  stayDate: string | null;
  isApproved: boolean;
  isFeatured: boolean;
  createdAt: string;
}
interface ReviewList {
  items: ReviewRow[];
  total: number;
  counts: { pending: number; approved: number; average: number | null };
}

const LIMIT = 30;

function Stars({ value }: { value: number }) {
  return (
    <span className="rev-stars" role="img" aria-label={`5 üzerinden ${value} puan`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} aria-hidden="true" className={value >= i ? "on" : ""}>
          <Icon name="star" size={14} />
        </span>
      ))}
    </span>
  );
}

function ReviewsPage() {
  const can = useCan();
  const [status, setStatus] = useState<Status>("pending");
  const [villaId, setVillaId] = useState("");
  const [offset, setOffset] = useState(0);
  const [edit, setEdit] = useState<ReviewRow | "new" | null>(null);
  const villas = useVillaOptions(can("villas.view"));
  const q = useQuery({
    queryKey: ["reviews", status, villaId, offset],
    queryFn: () =>
      get<ReviewList>(
        `/reviews${qs({ status, villaId: villaId || undefined, limit: LIMIT, offset })}`,
      ),
    placeholderData: keepPreviousData,
  });
  const inv = { invalidate: [["reviews"]] };
  const approve = useAction((id: string) => post(`/reviews/${id}/approve`), {
    success: "Yorum yayına alındı.",
    ...inv,
  });
  const unapprove = useAction((id: string) => post(`/reviews/${id}/unapprove`), {
    success: "Yorum yayından kaldırıldı.",
    ...inv,
  });
  const feature = useAction(
    (v: { id: string; featured: boolean }) =>
      post(`/reviews/${v.id}/feature`, { featured: v.featured }),
    { success: "Öne çıkan yorum güncellendi.", ...inv },
  );
  const remove = useAction((id: string) => del(`/reviews/${id}`), {
    success: "Yorum silindi.",
    ...inv,
  });
  const counts = q.data?.counts;
  const busy = approve.isPending || unapprove.isPending || feature.isPending;
  return (
    <>
      <PageHeader
        title="Misafir yorumları"
        subtitle="Sitedeki formdan gelen yorumlar onayınızdan sonra villa sayfasında ve ana sayfada görünür. Ana sayfada önce öne çıkardıklarınız, sonra en yeniler gelir."
        actions={
          can("reviews.approve") ? (
            <Button variant="primary" onClick={() => setEdit("new")}>
              Yorum ekle
            </Button>
          ) : null
        }
      />
      <div className="stack">
        <dl className="mini-stats">
          <div>
            <dt>Onay bekleyen</dt>
            <dd>{counts?.pending ?? "—"}</dd>
          </div>
          <div>
            <dt>Yayında</dt>
            <dd>{counts?.approved ?? "—"}</dd>
          </div>
          <div>
            <dt>Ortalama puan</dt>
            <dd>
              {counts?.average !== null && counts?.average !== undefined
                ? counts.average.toFixed(1).replace(".", ",")
                : "—"}
            </dd>
          </div>
        </dl>
        <div className="rev-filters">
          <StatusTabs<Status>
            label="Durum"
            value={status}
            onChange={(v) => {
              setStatus(v ?? "all");
              setOffset(0);
            }}
            options={[
              { value: "pending", label: "Onay bekleyen", count: counts?.pending, tone: "warning" },
              { value: "approved", label: "Yayında", count: counts?.approved, tone: "success" },
              { value: "all", label: "Tümü" },
            ]}
          />
          {can("villas.view") ? (
            <div className="rev-villa">
              <VillaSearch
                villas={villas.data ?? []}
                loading={villas.isPending}
                value={villaId}
                withCovers
                compact
                label="Villa"
                emptyLabel="Tüm villalar"
                onSelect={(id) => {
                  setVillaId(id);
                  setOffset(0);
                }}
              />
            </div>
          ) : null}
        </div>
        <QueryView
          query={q}
          isEmpty={(d) => d.items.length === 0}
          empty={
            <EmptyState
              title={status === "pending" ? "Onay bekleyen yorum yok" : "Yorum bulunamadı"}
            >
              {status === "pending"
                ? "Sitedeki formdan yeni yorum geldiğinde burada görünür ve e-posta ile bildirilir."
                : "Seçili ölçütlere uyan yorum yok."}
            </EmptyState>
          }
        >
          {(d) => (
            <>
              <ul className="rev-list">
                {d.items.map((r) => (
                  <li
                    key={r.id}
                    className={`rev-card ${r.isApproved ? "" : "is-pending"} ${r.isFeatured ? "is-featured" : ""}`}
                  >
                    <div className="rev-head">
                      <span className="rev-avatar" aria-hidden="true">
                        {r.guestName
                          .split(/\s+/)
                          .slice(0, 2)
                          .map((w) => w[0]?.toLocaleUpperCase("tr"))
                          .join("")}
                      </span>
                      <div className="rev-who">
                        <strong>{r.guestName}</strong>
                        <span className="muted">
                          {r.villaTitle ?? "—"} · {formatDate(r.createdAt)}
                          {r.stayDate ? ` · Konaklama: ${formatDate(r.stayDate)}` : ""}
                        </span>
                      </div>
                      <Stars value={r.rating} />
                    </div>
                    <p className="rev-comment">{r.comment}</p>
                    <div className="rev-foot">
                      <div className="rev-badges">
                        {r.isApproved ? (
                          <Badge tone="success">Yayında</Badge>
                        ) : (
                          <Badge tone="warning">Onay bekliyor</Badge>
                        )}
                        {r.isFeatured ? <Badge tone="info">Öne çıkan</Badge> : null}
                      </div>
                      <div className="rev-actions">
                        {can("reviews.approve") ? (
                          <>
                            {r.isApproved ? (
                              <>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={busy}
                                  onClick={() =>
                                    feature.mutate({ id: r.id, featured: !r.isFeatured })
                                  }
                                >
                                  {r.isFeatured ? "Öne çıkarmayı kaldır" : "Öne çıkar"}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={busy}
                                  onClick={() => unapprove.mutate(r.id)}
                                >
                                  Yayından kaldır
                                </Button>
                              </>
                            ) : (
                              <Button
                                size="sm"
                                variant="primary"
                                disabled={busy}
                                onClick={() => approve.mutate(r.id)}
                              >
                                Onayla
                              </Button>
                            )}
                            <Button size="sm" variant="ghost" onClick={() => setEdit(r)}>
                              Düzenle
                            </Button>
                          </>
                        ) : null}
                        {can("reviews.delete") ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              confirm(`${r.guestName} adlı misafirin yorumu silinsin mi?`) &&
                              remove.mutate(r.id)
                            }
                          >
                            Sil
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              <Pagination offset={offset} limit={LIMIT} total={d.total} onChange={setOffset} />
            </>
          )}
        </QueryView>
      </div>
      {edit ? (
        <ReviewForm initial={edit === "new" ? null : edit} onClose={() => setEdit(null)} />
      ) : null}
    </>
  );
}

function ReviewForm({ initial, onClose }: { initial: ReviewRow | null; onClose: () => void }) {
  const villas = useVillaOptions();
  const [villaId, setVillaId] = useState(initial?.villaId ?? "");
  const [guestName, setName] = useState(initial?.guestName ?? "");
  const [rating, setRating] = useState(initial?.rating ?? 5);
  const [comment, setComment] = useState(initial?.comment ?? "");
  const [stayDate, setStayDate] = useState(initial?.stayDate ?? "");
  const [isApproved, setApproved] = useState(initial?.isApproved ?? true);
  const [isFeatured, setFeatured] = useState(initial?.isFeatured ?? false);
  const save = useAction(
    () => {
      const body = {
        villaId,
        guestName,
        rating,
        comment,
        stayDate: stayDate || null,
        isApproved,
        isFeatured: isApproved && isFeatured,
      };
      return initial ? put(`/reviews/${initial.id}`, body) : post("/reviews", body);
    },
    { success: "Yorum kaydedildi.", invalidate: [["reviews"]], onSuccess: onClose },
  );
  const e = save.fieldErrors;
  return (
    <Modal
      open
      title={initial ? "Yorumu düzenle" : "Yorum ekle"}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button
            variant="primary"
            busy={save.isPending}
            disabled={!villaId}
            onClick={() => save.mutate(undefined)}
          >
            Kaydet
          </Button>
        </>
      }
    >
      <div className="stack">
        {!initial ? (
          <p className="muted">
            Geçmiş misafirlerinizden aldığınız yorumları buradan ekleyebilirsiniz.
          </p>
        ) : null}
        <VillaSearch
          villas={(villas.data ?? []).filter((v) => !v.deletedAt)}
          loading={villas.isPending}
          value={villaId}
          withCovers
          compact
          required
          error={e["villaId"]}
          onSelect={setVillaId}
        />
        <div className="row">
          <TextField
            label="Misafir adı"
            required
            maxLength={80}
            value={guestName}
            error={e["guestName"]}
            hint="Sitede görünür; örneğin “Ayşe K.”"
            onChange={(ev) => setName(ev.target.value)}
          />
          <DateField
            label="Konaklama tarihi"
            value={stayDate}
            onChange={setStayDate}
            error={e["stayDate"]}
            hint="İsteğe bağlı; sitede ay ve yıl gösterilir."
          />
        </div>
        <fieldset className="rev-rate">
          <legend>Puan *</legend>
          <div className="rev-rate-btns" role="radiogroup" aria-label="Puan">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={rating === n}
                aria-label={`${n} yıldız`}
                className={rating >= n ? "on" : ""}
                onClick={() => setRating(n)}
              >
                <Icon name="star" size={22} />
              </button>
            ))}
            <span className="muted">{rating} / 5</span>
          </div>
        </fieldset>
        <TextAreaField
          label="Yorum"
          required
          rows={6}
          maxLength={1500}
          value={comment}
          error={e["comment"]}
          hint={`${comment.length}/1500 · en az 10 karakter`}
          onChange={(ev) => setComment(ev.target.value)}
        />
        <div className="row">
          <Checkbox
            label="Yayında (villa sayfasında görünür)"
            checked={isApproved}
            onChange={setApproved}
          />
          <Checkbox
            label="Öne çıkan yorum"
            checked={isApproved && isFeatured}
            disabled={!isApproved}
            onChange={setFeatured}
          />
        </div>
      </div>
    </Modal>
  );
}
