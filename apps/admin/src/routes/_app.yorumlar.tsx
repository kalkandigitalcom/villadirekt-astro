import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { DateField } from "../components/date-picker.tsx";
import { StatusTabs } from "../components/filters.tsx";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import {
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
import { useToast } from "../components/toast.tsx";
import { initials } from "../features/inquiries.tsx";
import { VillaScene } from "../features/villas/villa-scene.tsx";
import "../villas.css";
import "../reviews.css";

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
  villaPhoto?: string | null;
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
  counts: { pending: number; approved: number; average: number | null; stars?: number[] };
}

const LIMIT = 30;
const LONG = 320;
const STATUS_WORDS: Record<Status, string> = {
  pending: "onay bekleyen",
  approved: "yayındaki",
  all: "",
};

function Stars({ value, size = 17 }: { value: number; size?: number }) {
  return (
    <span className="rev-stars" role="img" aria-label={`5 üzerinden ${value} puan`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} aria-hidden="true" className={value >= i ? "on" : ""}>
          <Icon name="star" size={size} />
        </span>
      ))}
    </span>
  );
}

function ReviewsPage() {
  const can = useCan();
  const toast = useToast();
  const [status, setStatus] = useState<Status>("pending");
  const [villaId, setVillaId] = useState("");
  const [rating, setRating] = useState<number | null>(null);
  const [offset, setOffset] = useState(0);
  const [edit, setEdit] = useState<ReviewRow | "new" | null>(null);
  const [removing, setRemoving] = useState<ReviewRow | null>(null);
  const villas = useVillaOptions(can("villas.view"));
  const q = useQuery({
    queryKey: ["reviews", status, villaId, rating, offset],
    queryFn: () =>
      get<ReviewList>(
        `/reviews${qs({
          status,
          villaId: villaId || undefined,
          rating: rating ?? undefined,
          limit: LIMIT,
          offset,
        })}`,
      ),
    placeholderData: keepPreviousData,
  });
  const inv = { invalidate: [["reviews"]] };
  const undo = useAction(
    (v: { id: string; on: boolean }) => post(`/reviews/${v.id}/${v.on ? "approve" : "unapprove"}`),
    { ...inv, success: "Geri alındı." },
  );
  /** Onayla / yayından kaldır; bildirimdeki "Geri al" tersini yapar. */
  const publish = useAction(
    (v: { id: string; on: boolean }) => post(`/reviews/${v.id}/${v.on ? "approve" : "unapprove"}`),
    {
      ...inv,
      onSuccess: (_, v) =>
        toast("success", v.on ? "Yorum yayında." : "Yorum yayından kaldırıldı.", {
          label: "Geri al",
          onClick: () => undo.mutate({ ...v, on: !v.on }),
        }),
    },
  );
  const feature = useAction(
    (v: { id: string; featured: boolean }) =>
      post(`/reviews/${v.id}/feature`, { featured: v.featured }),
    { success: "Öne çıkan yorum güncellendi.", ...inv },
  );
  const remove = useAction((id: string) => del(`/reviews/${id}`), {
    success: "Yorum silindi.",
    ...inv,
    onSuccess: () => setRemoving(null),
  });
  const counts = q.data?.counts;
  const show = (s: Status, stars: number | null = null) => {
    setStatus(s);
    setRating(stars);
    setOffset(0);
  };
  return (
    <>
      <PageHeader
        title="Misafir yorumları"
        subtitle="Yayına aldığınız yorumlar villa sayfasında ve ana sayfada görünür."
        actions={
          can("reviews.approve") ? (
            <Button variant="primary" onClick={() => setEdit("new")}>
              Yorum ekle
            </Button>
          ) : null
        }
      />
      <div className="stack">
        {counts ? (
          <Score counts={counts} rating={rating} onRating={(n) => show("approved", n)} />
        ) : null}
        <div className="rev-filters">
          <StatusTabs<Status>
            label="Durum"
            value={status}
            onChange={(v) => show(v ?? "all")}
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
        {rating ? (
          <p className="rev-only">
            Yalnız {rating} yıldızlı yorumlar.
            <button type="button" onClick={() => show(status)}>
              Hepsini göster
            </button>
          </p>
        ) : null}
        <QueryView
          query={q}
          isEmpty={(d) => d.items.length === 0}
          empty={
            <EmptyState
              title={
                status === "pending"
                  ? "Onay bekleyen yorum yok"
                  : `${rating ? `${rating} yıldızlı ` : ""}${STATUS_WORDS[status]} yorum yok`.replace(
                      /^./,
                      (x) => x.toLocaleUpperCase("tr"),
                    )
              }
            >
              {status === "pending" ? (
                <>
                  <p>Misafir villa sayfasından yorum yazınca burada görünür.</p>
                  {counts?.approved ? (
                    <Button onClick={() => show("approved")}>Yayındaki yorumları göster</Button>
                  ) : null}
                </>
              ) : (
                "Başka bir villa veya durum seçin."
              )}
            </EmptyState>
          }
        >
          {(d) => (
            <>
              <ul className="rev-list">
                {d.items.map((r, i) => (
                  <ReviewCard
                    key={r.id}
                    r={r}
                    index={i}
                    busy={publish.isPending || undo.isPending || feature.isPending}
                    onPublish={(on) => publish.mutate({ id: r.id, on })}
                    onFeature={() => feature.mutate({ id: r.id, featured: !r.isFeatured })}
                    onEdit={() => setEdit(r)}
                    onRemove={() => setRemoving(r)}
                  />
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
      {removing ? (
        <Modal
          open
          title="Yorum silinsin mi?"
          onClose={() => setRemoving(null)}
          footer={
            <>
              <Button onClick={() => setRemoving(null)}>Vazgeç</Button>
              <Button
                variant="danger"
                busy={remove.isPending}
                onClick={() => remove.mutate(removing.id)}
              >
                Yorumu sil
              </Button>
            </>
          }
        >
          <p>
            {removing.guestName} adlı misafirin yorumu kalıcı olarak silinir, geri alınamaz.
            {removing.isApproved
              ? " Yalnız sitede görünmesini istemiyorsanız “Yayından kaldır” yeterli."
              : ""}
          </p>
        </Modal>
      ) : null}
    </>
  );
}

/** Yayındaki yorumların ortalaması ve yıldız dağılımı; satıra basınca o puandaki yorumlar gelir. */
function Score({
  counts,
  rating,
  onRating,
}: {
  counts: ReviewList["counts"];
  rating: number | null;
  onRating: (n: number | null) => void;
}) {
  const stars = counts.stars ?? [0, 0, 0, 0, 0];
  if (!counts.approved || counts.average === null) return null;
  return (
    <section className="rev-score" aria-label="Puan özeti">
      <div className="rev-average">
        <strong>{counts.average.toFixed(1).replace(".", ",")}</strong>
        <span>
          <Stars value={Math.round(counts.average)} size={22} />
          <span>{counts.approved} yayındaki yorumun ortalaması</span>
        </span>
      </div>
      <ul className="rev-bars">
        {[5, 4, 3, 2, 1].map((n) => {
          const c = stars[n - 1] ?? 0;
          return (
            <li key={n}>
              <button
                type="button"
                aria-pressed={rating === n}
                aria-label={`${n} yıldız: ${c} yorum`}
                disabled={!c && rating !== n}
                onClick={() => onRating(rating === n ? null : n)}
              >
                <span>{n}</span>
                <Icon name="star" size={13} />
                <progress max={counts.approved} value={c} aria-hidden />
                <b>{c}</b>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ReviewCard({
  r,
  index,
  busy,
  onPublish,
  onFeature,
  onEdit,
  onRemove,
}: {
  r: ReviewRow;
  index: number;
  busy: boolean;
  onPublish: (on: boolean) => void;
  onFeature: () => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const can = useCan();
  const [open, setOpen] = useState(false);
  const long = r.comment.length > LONG;
  const villa = (
    <>
      <span className="rev-photo">
        {r.villaPhoto ? (
          <img src={r.villaPhoto} alt="" loading="lazy" />
        ) : (
          <VillaScene id={r.villaId} bedrooms={2} />
        )}
      </span>
      <span>{r.villaTitle ?? "Adsız villa"}</span>
    </>
  );
  return (
    <li
      className={`rev-card ${r.isApproved ? "" : "is-pending"} ${r.isFeatured ? "is-featured" : ""}`}
      style={{ ["--i" as string]: Math.min(index, 10) }}
    >
      <div className="rev-top">
        <Stars value={r.rating} />
        <span className="rev-state">
          {r.isFeatured ? "Öne çıkan" : r.isApproved ? "Yayında" : "Onay bekliyor"}
        </span>
      </div>
      <blockquote className={`rev-comment ${long && !open ? "is-cut" : ""}`}>
        {r.comment}
      </blockquote>
      {long ? (
        <button
          type="button"
          className="rev-more"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Kısalt" : "Devamını oku"}
        </button>
      ) : null}
      <div className="rev-who">
        <span className="rev-avatar" aria-hidden="true">
          {initials(r.guestName)}
        </span>
        <span>
          <strong>{r.guestName}</strong>
          <small>
            {formatDate(r.createdAt)} yazdı
            {r.stayDate ? `, ${formatDate(r.stayDate)} konakladı` : ""}
          </small>
        </span>
      </div>
      {can("villas.view") ? (
        <Link to="/villalar/$id" params={{ id: r.villaId }} className="rev-place">
          {villa}
        </Link>
      ) : (
        <span className="rev-place">{villa}</span>
      )}
      {can("reviews.approve") || can("reviews.delete") ? (
        <div className="rev-actions">
          {can("reviews.approve") ? (
            <>
              {r.isApproved ? (
                <button
                  type="button"
                  className="is-star"
                  aria-pressed={r.isFeatured}
                  title={
                    r.isFeatured
                      ? undefined
                      : "Villanın yorumlarında ve ana sayfada en başta görünür. Villa başına bir tane."
                  }
                  disabled={busy}
                  onClick={onFeature}
                >
                  <Icon name="star" size={15} />{" "}
                  {r.isFeatured ? "Öne çıkarmayı kaldır" : "Öne çıkar"}
                </button>
              ) : (
                <button
                  type="button"
                  className="is-ok"
                  disabled={busy}
                  onClick={() => onPublish(true)}
                >
                  <Icon name="check" size={16} /> Yayına al
                </button>
              )}
              <button type="button" className="is-edit" onClick={onEdit}>
                <Icon name="edit" size={15} /> Düzenle
              </button>
              {r.isApproved ? (
                <button
                  type="button"
                  className="is-hide"
                  disabled={busy}
                  onClick={() => onPublish(false)}
                >
                  <Icon name="hide" size={15} /> Yayından kaldır
                </button>
              ) : null}
            </>
          ) : null}
          {can("reviews.delete") ? (
            <button type="button" className="is-danger" onClick={onRemove}>
              <Icon name="trash" size={15} /> Sil
            </button>
          ) : null}
        </div>
      ) : null}
    </li>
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
          hint={`${comment.length}/1500, en az 10 karakter`}
          onChange={(ev) => setComment(ev.target.value)}
        />
        <div className="row">
          <Checkbox label="Sitede yayınla" checked={isApproved} onChange={setApproved} />
          <Checkbox
            label="Öne çıkar (villanın yorumlarında en başta)"
            checked={isApproved && isFeatured}
            disabled={!isApproved}
            onChange={setFeatured}
          />
        </div>
      </div>
    </Modal>
  );
}
