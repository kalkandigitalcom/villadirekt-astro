import "../../gallery.css";
import { useEffect, useRef, useState } from "react";
import { EmptyState } from "../../components/states.tsx";
import { useToast } from "../../components/toast.tsx";
import { Button, Card, Modal, TextField } from "../../components/ui.tsx";
import { del, errorMessage, patch, post, put } from "../../lib/api.ts";
import { useCan, useMe } from "../../lib/auth.ts";
import { useAction } from "../../lib/mutation.ts";
import { DriveImportDialog, DrivePromo } from "./drive-import.tsx";
import { DRIVE_LOCKED } from "./paid-features.tsx";
import type { VillaImage } from "./types.ts";
import { LockedDialog } from "./paid-promo.tsx";
import { uploadImage } from "./upload-image.ts";
import { isZip } from "./zip-photos.ts";
import { ConfirmDialog } from "../../components/confirm.tsx";
import { Icon } from "../../components/icon.tsx";

const ACCEPT = "image/jpeg,image/png,image/webp,image/avif,.zip";
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_IMAGES = 80;
/** Galeri içi sürükleme türü: dosya bırakma (yükleme) ile karışmasın. */
const DRAG_TYPE = "application/x-villa-image";

/**
 * Seçili öğeleri (kendi aralarındaki sırayı koruyarak) birlikte `pos` (1'den başlar) sırasından itibaren yerleştirir.
 * pos, seçili olmayanlar arasına göre sınırlanır: 1 = başa, çok büyük = sona.
 */
export function moveSelected(ids: string[], selected: Set<string>, pos: number): string[] {
  const picked = ids.filter((id) => selected.has(id));
  const rest = ids.filter((id) => !selected.has(id));
  const at = Math.min(Math.max(Math.trunc(pos) - 1, 0), rest.length);
  return [...rest.slice(0, at), ...picked, ...rest.slice(at)];
}

/** `from` sırasındaki öğeyi `to` sırasına taşır (diğerleri kayar). */
export function moveId(ids: string[], from: number, to: number): string[] {
  const next = [...ids];
  const [it] = next.splice(from, 1);
  if (it !== undefined) next.splice(to, 0, it);
  return next;
}

/**
 * Görsel yükleme: imzalı bağlantıya doğrudan yükleme → sunucu doğrulama + WebP boyutları + meta veri temizliği.
 * Tarayıcı dosyayı API'ye değil depoya gönderir; sunucu içeriği yine de baştan doğrular.
 */
export function VillaImages({
  villaId,
  images,
  onChanged,
}: {
  villaId: string;
  images: VillaImage[];
  onChanged: () => void;
}) {
  const can = useCan();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<{ name: string; state: string }[]>([]);
  const [altFor, setAltFor] = useState<VillaImage | null>(null);
  const [dragging, setDragging] = useState(false);
  const [failedIds, setFailedIds] = useState<Set<string>>(new Set());
  const [failedCount, setFailedCount] = useState(0);
  // Sürükle-bırak sırasında anında görünen sıra; sunucu yanıtı gelince yeniden sunucudan okunur.
  const [localOrder, setLocalOrder] = useState<string[] | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** Silme onayı: tek görsel ya da seçilenler. */
  const [asking, setAsking] = useState<VillaImage | "selected" | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [targetPos, setTargetPos] = useState("1");
  useEffect(() => {
    setLocalOrder(null);
    // Silinen görseller seçimden düşer.
    setSelected((sel) => {
      const ids = new Set(images.map((i) => i.id));
      const next = new Set([...sel].filter((id) => ids.has(id)));
      return next.size === sel.size ? sel : next;
    });
  }, [images]);
  const byId = new Map(images.map((i) => [i.id, i]));
  const shown = localOrder
    ? localOrder.flatMap((id) => (byId.has(id) ? [byId.get(id) as VillaImage] : []))
    : images;
  const ready = images.filter((i) => i.status === "ready").length;
  const abandoned = (img: VillaImage) =>
    img.status === "pending" && (img.uploadAbandoned === true || failedIds.has(img.id));
  const opts = { onSuccess: onChanged };
  const order = useAction(
    (ids: string[]) => put(`/villas/${villaId}/images/order`, { imageIds: ids }),
    { success: "Sıra kaydedildi.", ...opts },
  );
  const cover = useAction((id: string) => post(`/villas/${villaId}/images/${id}/cover`), {
    success: "Kapak güncellendi.",
    ...opts,
  });
  const remove = useAction((id: string) => del(`/villas/${villaId}/images/${id}`), {
    success: "Görsel silindi.",
    onSuccess: () => {
      setAsking(null);
      onChanged();
    },
  });

  const upload = async (list: File[]) => {
    if (!list.length) return;
    let failed = 0;
    setFailedCount(0);
    setUploading(list.map((f) => ({ name: f.name, state: "bekliyor" })));
    for (const [i, file] of list.entries()) {
      const mark = (state: string) =>
        setUploading((u) => u.map((x, j) => (j === i ? { ...x, state } : x)));
      try {
        if (file.size > MAX_BYTES) throw new Error("Dosya 25 MB'tan büyük.");
        mark("yükleniyor");
        await uploadImage(villaId, file, {
          onStored: () => mark("işleniyor"),
          // Kayıt silinmez (otomatik silme yok); kartı hemen "yüklenemedi" gösterilir, admin siler.
          onLost: (imageId) => setFailedIds((f) => new Set(f).add(imageId)),
        });
        mark("tamam");
      } catch (err) {
        failed += 1;
        mark(`hata: ${errorMessage(err)}`);
        toast("error", `${file.name}: ${errorMessage(err)}`);
      }
    }
    setFailedCount(failed);
    onChanged();
  };

  const reorder = (ids: string[]) => {
    setLocalOrder(ids);
    order.mutate(ids, { onError: () => setLocalOrder(null) });
  };
  const move = (idx: number, delta: number) => {
    const j = idx + delta;
    if (j < 0 || j >= shown.length) return;
    reorder(
      moveId(
        shown.map((i) => i.id),
        idx,
        j,
      ),
    );
  };
  const dropOn = (targetId: string) => {
    const ids = shown.map((i) => i.id);
    const from = dragId ? ids.indexOf(dragId) : -1;
    const to = ids.indexOf(targetId);
    setDragId(null);
    setOverId(null);
    if (from < 0 || to < 0 || from === to) return;
    reorder(moveId(ids, from, to));
  };

  const allSelected = images.length > 0 && selected.size === images.length;
  const moveSel = (pos: number) => {
    const ids = shown.map((i) => i.id);
    const next = moveSelected(ids, selected, pos);
    if (next.join() !== ids.join()) reorder(next);
  };
  const posNum = Number(targetPos);
  const posValid = Number.isInteger(posNum) && posNum >= 1 && posNum <= images.length;
  const toggle = (id: string) =>
    setSelected((sel) => {
      const next = new Set(sel);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  /** Seçilenleri sırayla siler; silinemeyenler (ör. yayındaki villanın son görseli) bildirilir. */
  const removeSelected = async () => {
    const ids = shown.map((i) => i.id).filter((id) => selected.has(id));
    if (!ids.length) return;
    setBulkBusy(true);
    let ok = 0;
    const errors: string[] = [];
    for (const id of ids) {
      try {
        await del(`/villas/${villaId}/images/${id}`);
        ok += 1;
      } catch (err) {
        errors.push(errorMessage(err));
      }
    }
    setBulkBusy(false);
    setSelected(new Set());
    setAsking(null);
    if (ok) toast("success", `${ok} görsel silindi.`);
    if (errors.length)
      toast("error", `${errors.length} görsel silinemedi: ${[...new Set(errors)].join(" ")}`);
    onChanged();
  };

  const paid = useMe().data?.driveImport;
  const [drive, setDrive] = useState<{ zips?: File[] } | null>(null);
  const [locked, setLocked] = useState(false);
  /** Fotoğraf alanına bırakılan ZIP, ücretli aktarma penceresini açar; yanındaki fotoğraflar yine yüklenir. */
  const receive = (files: File[]) => {
    const zips = files.filter(isZip);
    const rest = files.filter((f) => !isZip(f));
    if (zips.length) {
      if (paid?.allowed) setDrive({ zips });
      else setLocked(true);
    }
    void upload(rest);
  };
  return (
    <div className="stack">
      {can("media.create") ? <DrivePromo onOpen={() => setDrive({})} /> : null}
      {drive ? (
        <DriveImportDialog
          villaId={villaId}
          room={MAX_IMAGES - images.filter((i) => i.status !== "failed").length}
          zips={drive.zips}
          onClose={() => setDrive(null)}
          onChanged={onChanged}
        />
      ) : null}
      {locked ? (
        <LockedDialog
          text={DRIVE_LOCKED}
          whatsapp={paid?.whatsapp ?? null}
          onClose={() => setLocked(false)}
        />
      ) : null}
      <Card
        title={`Görseller (${images.length})`}
        actions={
          can("media.create") ? (
            <>
              <input
                ref={input}
                type="file"
                accept={ACCEPT}
                multiple
                hidden
                onChange={(e) => {
                  const chosen = [...(e.target.files ?? [])];
                  e.target.value = "";
                  receive(chosen);
                }}
                aria-label="Görsel seç"
              />
              <Button size="sm" variant="primary" onClick={() => input.current?.click()}>
                Görsel yükle
              </Button>
            </>
          ) : null
        }
      >
        <div className="gallery-stats" aria-label="Görsel durumu">
          <span>
            <b>{ready}</b> hazır
          </span>
          {images.length - ready ? (
            <span>
              <b>{images.length - ready}</b> işlenen / hatalı
            </span>
          ) : null}
          <span>
            Kapak: <b>{images.some((i) => i.isCover) ? "seçili" : "yok"}</b>
          </span>
          <span>
            Alt metni eksik: <b>{images.filter((i) => !i.alts["tr"]).length}</b>
          </span>
        </div>
        {can("media.create") ? (
          <div
            className={`dropzone ${dragging ? "is-over" : ""}`}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes(DRAG_TYPE)) return;
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              receive([...e.dataTransfer.files]);
            }}
          >
            <span className="dropzone-icon" aria-hidden>
              <Icon name="upload" size={28} />
            </span>
            <p>
              <strong>Görselleri buraya sürükleyip bırakın</strong>
              <span>JPEG, PNG, WebP, AVIF veya ZIP · fotoğraf başına en fazla 25 MB</span>
            </p>
            <Button size="sm" onClick={() => input.current?.click()}>
              Dosya seç
            </Button>
          </div>
        ) : null}
        {failedCount > 0 ? (
          <div className="alert alert-error" role="alert">
            {failedCount} görsel yüklenemedi.{" "}
            {ready === 0
              ? "Villada hazır görsel olmadığı için villa yayına alınamaz ve taslakta kalır."
              : "Diğer görseller etkilenmedi."}{" "}
            Ayrıntı yukarıdaki bildirimde ve listede; yüklenemeyen kayıtları silip yeniden deneyin.
          </div>
        ) : null}
        {images.some(abandoned) ? (
          <div className="alert alert-warning" role="status">
            Yarım kalmış yükleme var: dosya depoya ulaşmadı. Bu kayıtlar otomatik silinmez; “Sil”
            ile kaldırıp görseli yeniden yükleyin.
          </div>
        ) : null}
        {uploading.length ? (
          <ul className="upload-list" aria-live="polite">
            {uploading.map((u) => (
              <li
                key={u.name}
                className={`up-${u.state.startsWith("hata") ? "err" : u.state === "tamam" ? "ok" : "run"}`}
              >
                <span className="up-name">{u.name}</span>
                <span className="up-state">{u.state}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {images.length === 0 ? (
          <EmptyState title="Görsel yok">
            Yayın için en az bir hazır görsel ve kapak gerekir.
          </EmptyState>
        ) : (
          <>
            {can("media.delete") || can("media.update") ? (
              <div className="g-toolbar">
                {can("media.delete") ? (
                  <>
                    <label className="g-selall">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        ref={(el) => {
                          if (el) el.indeterminate = selected.size > 0 && !allSelected;
                        }}
                        onChange={() =>
                          setSelected(allSelected ? new Set() : new Set(images.map((i) => i.id)))
                        }
                      />
                      Tümünü seç
                    </label>
                    <span className="muted" aria-live="polite">
                      {selected.size} / {images.length} seçili
                    </span>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={selected.size === 0 || bulkBusy}
                      onClick={() => setAsking("selected")}
                    >
                      {bulkBusy
                        ? "Siliniyor…"
                        : allSelected
                          ? `Tümünü sil (${selected.size})`
                          : `Seçilenleri sil${selected.size ? ` (${selected.size})` : ""}`}
                    </Button>
                  </>
                ) : null}
                {can("media.update") && selected.size > 0 && !allSelected ? (
                  <span className="g-move" role="group" aria-label="Seçilenleri taşı">
                    <span className="muted">Taşı:</span>
                    <Button size="sm" onClick={() => moveSel(1)}>
                      Başa
                    </Button>
                    <Button size="sm" onClick={() => moveSel(images.length)}>
                      Sona
                    </Button>
                    <input
                      type="number"
                      className="g-pos"
                      min={1}
                      max={images.length}
                      inputMode="numeric"
                      aria-label="Hedef sıra"
                      value={targetPos}
                      aria-invalid={posValid ? undefined : true}
                      onChange={(e) => setTargetPos(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && posValid) {
                          e.preventDefault();
                          moveSel(posNum);
                        }
                      }}
                    />
                    <Button size="sm" disabled={!posValid} onClick={() => moveSel(posNum)}>
                      . sıraya taşı
                    </Button>
                  </span>
                ) : null}
                {selected.size > 0 ? (
                  <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                    Seçimi kaldır
                  </Button>
                ) : null}
                {can("media.update") && images.length > 1 ? (
                  <span className="g-hint muted">
                    <span className="on-mouse">
                      Düğmeler için fotoğrafın üstüne gelin, sıralamak için sürükleyip bırakın.
                    </span>
                    <span className="on-touch">Sıralamak için ok düğmelerini kullanın.</span>
                  </span>
                ) : null}
              </div>
            ) : null}
            <ol className="gallery">
              {shown.map((img, idx) => {
                // Tarayıcı kutunun boyuna yeten dosyayı seçer (kapak iki kat büyük).
                const sizes = [...img.variants].sort((a, b) => a.width - b.width);
                const src = (sizes.find((v) => v.width >= 480) ?? sizes.at(-1))?.url;
                const noAlt = img.status === "ready" && !img.alts["tr"];
                const sortable = can("media.update") && shown.length > 1;
                return (
                  <li
                    key={img.id}
                    className={`g-item ${img.isCover ? "is-cover" : ""} ${dragId === img.id ? "is-dragging" : ""} ${overId === img.id && dragId !== img.id ? "is-over" : ""} ${selected.has(img.id) ? "is-selected" : ""}`}
                    draggable={sortable}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData(DRAG_TYPE, img.id);
                      setDragId(img.id);
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setOverId(null);
                    }}
                    onDragOver={(e) => {
                      if (!dragId) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      if (overId !== img.id) setOverId(img.id);
                    }}
                    onDrop={(e) => {
                      if (!dragId) return;
                      e.preventDefault();
                      dropOn(img.id);
                    }}
                  >
                    <figure className="g-fig">
                      {src ? (
                        <img
                          src={src}
                          srcSet={sizes.map((v) => `${v.url} ${v.width}w`).join(", ")}
                          sizes={img.isCover ? "(max-width: 900px) 100vw, 620px" : "340px"}
                          alt={img.alts["tr"] ?? ""}
                          loading="lazy"
                          draggable={false}
                        />
                      ) : (
                        <div className="g-placeholder">
                          {img.status === "failed"
                            ? "Hata"
                            : abandoned(img)
                              ? "Yüklenemedi"
                              : "İşleniyor"}
                        </div>
                      )}
                      <div className="g-top">
                        <span className="g-order" aria-label={`Sıra ${idx + 1}`}>
                          {idx + 1}
                        </span>
                        {img.isCover ? (
                          <span className="g-cover">
                            <Icon name="star" size={14} /> Kapak
                          </span>
                        ) : null}
                        {can("media.delete") ? (
                          <input
                            type="checkbox"
                            className="g-check"
                            aria-label={`${idx + 1}. görseli seç`}
                            checked={selected.has(img.id)}
                            onChange={() => toggle(img.id)}
                          />
                        ) : null}
                      </div>
                      {img.status !== "ready" ? (
                        <p
                          className={`g-state ${img.status === "failed" || abandoned(img) ? "is-bad" : ""}`}
                        >
                          {img.status === "failed"
                            ? (img.errorMessage ?? "Hata")
                            : abandoned(img)
                              ? "Yarım kalmış yükleme"
                              : "İşleniyor"}
                        </p>
                      ) : null}
                      <figcaption className="g-meta">
                        {can("media.update") ? (
                          <>
                            <button
                              type="button"
                              className="g-btn is-round"
                              aria-label="Sola taşı"
                              title="Sola taşı"
                              disabled={idx === 0}
                              onClick={() => move(idx, -1)}
                            >
                              <Icon name="chevron-left" />
                            </button>
                            <button
                              type="button"
                              className="g-btn is-round"
                              aria-label="Sağa taşı"
                              title="Sağa taşı"
                              disabled={idx === shown.length - 1}
                              onClick={() => move(idx, 1)}
                            >
                              <Icon name="chevron-right" />
                            </button>
                          </>
                        ) : null}
                        {can("media.delete") ? (
                          <button
                            type="button"
                            className="g-btn is-round is-delete"
                            aria-label="Sil"
                            title="Sil"
                            onClick={() => setAsking(img)}
                          >
                            <Icon name="trash" />
                          </button>
                        ) : null}
                        {can("media.update") ? (
                          <span className="g-words">
                            {!img.isCover && img.status === "ready" ? (
                              <button
                                type="button"
                                className="g-btn"
                                onClick={() => cover.mutate(img.id)}
                              >
                                <Icon name="star" size={14} /> Kapak yap
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className={`g-btn ${noAlt ? "is-missing" : ""}`}
                              onClick={() => setAltFor(img)}
                            >
                              {noAlt ? "Alt metin ekle" : "Alt metin"}
                            </button>
                          </span>
                        ) : null}
                      </figcaption>
                    </figure>
                  </li>
                );
              })}
            </ol>
          </>
        )}
        {asking ? (
          <ConfirmDialog
            title={
              asking !== "selected"
                ? "Fotoğraf silinsin mi?"
                : allSelected
                  ? "Bütün fotoğraflar silinsin mi?"
                  : `${selected.size} fotoğraf silinsin mi?`
            }
            action="Sil"
            danger
            busy={bulkBusy || remove.isPending}
            onConfirm={() =>
              asking === "selected" ? void removeSelected() : remove.mutate(asking.id)
            }
            onClose={() => setAsking(null)}
          >
            <p>
              {asking === "selected" ? `${selected.size} fotoğraf` : "Fotoğraf"} hem panelden hem
              siteden kalkar ve geri alınamaz.
            </p>
          </ConfirmDialog>
        ) : null}
        {altFor ? (
          <AltDialog
            villaId={villaId}
            image={altFor}
            onClose={() => setAltFor(null)}
            onSaved={onChanged}
          />
        ) : null}
      </Card>
    </div>
  );
}

function AltDialog({
  villaId,
  image,
  onClose,
  onSaved,
}: {
  villaId: string;
  image: VillaImage;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [alts, setAlts] = useState<Record<string, string>>({ tr: "", en: "", ...image.alts });
  const m = useAction(() => patch(`/villas/${villaId}/images/${image.id}`, { alts }), {
    success: "Alt metin kaydedildi.",
    onSuccess: () => (onSaved(), onClose()),
  });
  return (
    <Modal
      open
      title="Alt metin"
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
        {Object.keys(alts).map((l) => (
          <TextField
            key={l}
            label={l.toUpperCase()}
            value={alts[l] ?? ""}
            onChange={(e) => setAlts({ ...alts, [l]: e.target.value })}
          />
        ))}
      </div>
    </Modal>
  );
}
