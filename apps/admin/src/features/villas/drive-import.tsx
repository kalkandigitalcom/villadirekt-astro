import type { DriveList, DrivePhoto } from "@villa/contracts";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/icon.tsx";
import { Button, Modal, TextField } from "../../components/ui.tsx";
import { errorMessage, post } from "../../lib/api.ts";
import { useMe } from "../../lib/auth.ts";
import { PaidPromo, type LockedText } from "./paid-promo.tsx";
import { uploadImage } from "./upload-image.ts";
import { isZip, previewOf, readZips, type ZipPhotos } from "./zip-photos.ts";

export const DRIVE_LOCKED: LockedText = {
  what: "Ev sahibinin Google Drive linkini ya da ZIP dosyasını vererek bütün fotoğrafları tek seferde villaya eklersiniz.",
  meanwhile: "Bu sırada fotoğrafları bilgisayarınızdan yüklemeye devam edebilirsiniz.",
  ask: "Merhaba, villa panelindeki Drive linkinden ve ZIP’ten fotoğraf aktarma özelliğini açtırmak istiyorum.",
};

export function DrivePromo({ onOpen }: { onOpen: () => void }) {
  return (
    <PaidPromo
      feature="driveImport"
      title="Fotoğrafları tek tek yüklemeyin"
      text="Ev sahibinin Google Drive linkini yapıştırın ya da gönderdiği ZIP dosyasını açmadan bırakın. İstediğiniz fotoğrafları seçin; küçültülüp villaya kendiliğinden eklenir."
      button="Drive linki veya ZIP’ten aktar"
      icon="M3.5 6.5h6l2 2.5h9V19h-17z M12 11.5v5 M9.8 14.5l2.2 2.2 2.2-2.2"
      onOpen={onOpen}
      locked={DRIVE_LOCKED}
    >
      <div className="drv-link">
        <span>drive.google.com/…/villa</span>
        <span>fotograflar.zip</span>
      </div>
      <div className="drv-grid">
        {["#7cc4f5", "#f6c667", "#8fd6a8", "#f3a683", "#a9b8ff", "#6fd3d0"].map((tint) => (
          <svg key={tint} viewBox="0 0 48 36">
            <rect width="48" height="36" rx="6" fill={tint} />
            <circle cx="36" cy="10" r="4" fill="#fff" />
            <path d="M4 32 17 16l9 10 6-6 12 12z" fill="#fff" opacity=".85" />
          </svg>
        ))}
      </div>
    </PaidPromo>
  );
}

type State = "wait" | "run" | "done" | { error: string };

/**
 * Link veya ZIP → seçim → aktarma. Drive fotoğraflarını sunucu indirir; ZIP tarayıcıda okunur ve içindekiler elle
 * yüklenen fotoğraflar gibi gönderilir. Sıra korunur; biri olmazsa diğerleri sürer.
 * Aktarma bu pencereden yürür: sayfa kapanırsa kalanlar aktarılmaz, o ana kadarkiler durur.
 */
export function DriveImportDialog({
  villaId,
  room,
  zips,
  onClose,
  onChanged,
}: {
  villaId: string;
  /** Villaya daha kaç fotoğraf eklenebilir. */
  room: number;
  /** Pencere bırakılan ZIP'le açıldıysa. */
  zips?: File[] | undefined;
  onClose: () => void;
  onChanged: () => void;
}) {
  const ready = useMe().data?.driveImport?.ready ?? false;
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [list, setList] = useState<DriveList | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [states, setStates] = useState<Record<string, State>>({});
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const stop = useRef(false);
  /** Pencere açıldığındaki yer; aktarma sürerken liste yenilense de hesap bozulmaz. */
  const [free] = useState(Math.max(room, 0));

  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  /** ZIP'ten gelen fotoğrafların dosyaları (kimlik → dosya). Drive'dan gelenler burada yoktur. */
  const files = useRef<ZipPhotos["files"]>(new Map());
  const urls = useRef<string[]>([]);
  /** Artar: eski listenin küçük resimleri artık üretilmez. */
  const round = useRef(0);
  const clear = () => {
    round.current++;
    for (const u of urls.current) URL.revokeObjectURL(u);
    urls.current = [];
    files.current = new Map();
  };
  useEffect(() => clear, []);

  /** Küçük resimler tek tek çıkarılır; seçim onları beklemez. Çok küçük fotoğraf bu sırada anlaşılır. */
  const preview = async (found: DriveList) => {
    const mine = round.current;
    for (const p of found.photos) {
      const file = files.current.get(p.fileId);
      if (p.issue || !file) continue;
      const result = await previewOf(file);
      if (mine !== round.current) {
        if (result.thumb) URL.revokeObjectURL(result.thumb);
        return;
      }
      if (result.thumb) urls.current.push(result.thumb);
      setList(
        (l) =>
          l && {
            ...l,
            photos: l.photos.map((x) => (x.fileId === p.fileId ? { ...x, ...result } : x)),
          },
      );
    }
  };
  const fetchList = async (link: string) => {
    if (!link.trim()) return;
    await load(() => post<DriveList>(`/villas/${villaId}/images/drive/list`, { url: link }));
  };
  const openZips = async (dropped: File[]) => {
    const list = dropped.filter(isZip);
    if (!list.length) {
      setError("Bu bir ZIP dosyası değil.");
      return;
    }
    setUrl("");
    await load(async () => {
      const found = await readZips(list);
      files.current = found.files;
      return found.list;
    });
  };
  const load = async (get: () => Promise<DriveList>) => {
    if (loading || running) return;
    clear();
    setLoading(true);
    setError(null);
    setList(null);
    setStates({});
    try {
      const found = await get();
      setList(found);
      setPicked(
        new Set(
          found.photos
            .filter((p) => !p.issue)
            .slice(0, free)
            .map((p) => p.fileId),
        ),
      );
      void preview(found);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const photos = list?.photos ?? [];
  const usable = photos.filter((p) => !p.issue);
  const isDone = (p: DrivePhoto) => states[p.fileId] === "done";
  const done = photos.filter(isDone).length;
  const todo = usable.filter((p) => picked.has(p.fileId) && !isDone(p));
  const failed = photos.filter((p) => typeof states[p.fileId] === "object").length;
  const over = done + todo.length - free;
  const all = usable.length > 0 && usable.every((p) => picked.has(p.fileId));
  const total = done + todo.length;

  const run = async () => {
    stop.current = false;
    setRunning(true);
    setError(null);
    const mark = (id: string, state: State) => setStates((s) => ({ ...s, [id]: state }));
    for (const p of todo) mark(p.fileId, "wait");
    for (const p of todo) {
      if (stop.current) break;
      mark(p.fileId, "run");
      try {
        const file = files.current.get(p.fileId);
        if (file) await uploadImage(villaId, await file());
        else
          await post(`/villas/${villaId}/images/drive/import`, {
            fileId: p.fileId,
            resourceKey: p.resourceKey,
          });
        mark(p.fileId, "done");
      } catch (err) {
        mark(p.fileId, { error: errorMessage(err) });
      }
    }
    setStates((s) => Object.fromEntries(Object.entries(s).filter(([, v]) => v !== "wait")));
    setRunning(false);
    setStopping(false);
    onChanged();
  };
  // ZIP pencerenin neresine bırakılırsa bırakılsın alınır; durdurulmazsa tarayıcı dosyayı kendisi açar.
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const latest = useRef(openZips);
  latest.current = openZips;
  useEffect(() => {
    const hasFile = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
    const over = (e: DragEvent) => {
      if (!hasFile(e)) return;
      e.preventDefault();
      setDragging(true);
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setDragging(false);
    };
    const dropped = (e: DragEvent) => {
      setDragging(false);
      if (!hasFile(e) || !e.dataTransfer) return;
      e.preventDefault();
      void latest.current([...e.dataTransfer.files]);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", dropped);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", dropped);
    };
  }, []);
  useEffect(() => {
    if (zips?.length) void latest.current(zips);
  }, [zips]);

  const toggle = (id: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <Modal
      open
      wide
      title="Drive linki veya ZIP’ten fotoğraf aktar"
      onClose={() => (running ? undefined : onClose())}
      footer={
        running ? (
          <>
            <span className="di-progress" role="status">
              {done} / {total} aktarıldı. Bu pencereyi kapatmayın.
              <i style={{ transform: `scaleX(${total ? done / total : 0})` }} aria-hidden />
            </span>
            <Button
              busy={stopping}
              onClick={() => {
                stop.current = true;
                setStopping(true);
              }}
            >
              Durdur
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose}>{done ? "Kapat" : "Vazgeç"}</Button>
            {list && (todo.length || !done) ? (
              <Button
                variant="primary"
                disabled={!todo.length || over > 0}
                onClick={() => void run()}
              >
                {!todo.length
                  ? "Fotoğraf seçin"
                  : done || failed
                    ? `Kalan ${todo.length} fotoğrafı aktar`
                    : `${todo.length} fotoğrafı aktar`}
              </Button>
            ) : null}
          </>
        )
      }
    >
      <div className="di">
        {!ready ? (
          <div className="alert alert-warning">
            Google Drive anahtarı henüz girilmemiş, link çalışmaz. Yazılımcınıza iletin. ZIP ile
            aktarabilirsiniz.
          </div>
        ) : null}
        <form
          className="di-link"
          onSubmit={(e) => {
            e.preventDefault();
            void fetchList(url);
          }}
        >
          <TextField
            label="Google Drive linki"
            placeholder="https://drive.google.com/drive/folders/…"
            value={url}
            data-autofocus
            inputMode="url"
            autoComplete="off"
            disabled={running}
            onChange={(e) => setUrl(e.target.value)}
            onPaste={(e) => {
              // Link yapıştırılınca beklemeden getirilir.
              const text = e.clipboardData.getData("text").trim();
              if (!/^https?:\/\/drive\.google\.com\/\S+$/.test(text)) return;
              e.preventDefault();
              setUrl(text);
              void fetchList(text);
            }}
          />
          <Button
            type="submit"
            variant={list ? "secondary" : "primary"}
            busy={loading}
            disabled={!url.trim() || running}
          >
            {loading ? "Getiriliyor…" : "Fotoğrafları getir"}
          </Button>
        </form>
        {error ? (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        ) : null}
        <input
          ref={picker}
          type="file"
          accept=".zip,application/zip,application/x-zip-compressed"
          multiple
          hidden
          aria-label="ZIP dosyası"
          onChange={(e) => {
            const chosen = [...(e.target.files ?? [])];
            e.target.value = "";
            if (chosen.length) void openZips(chosen);
          }}
        />
        {!list && !loading ? (
          <>
            <p className="di-help">
              Klasörün paylaşım ayarı “Bağlantıya sahip olan herkes” olmalı.
            </p>
            <button
              type="button"
              className={`pm-drop${dragging ? " is-over" : ""}`}
              onClick={() => picker.current?.click()}
            >
              <svg viewBox="0 0 72 60" width="72" height="60" fill="none" aria-hidden>
                <g className="pm-drop-back">
                  <rect x="25" y="7" width="34" height="42" rx="6" />
                </g>
                <g className="pm-drop-front">
                  <rect x="12" y="8" width="34" height="44" rx="6" />
                  <path d="M29 9v3M29 17v3M29 25v3M25 34h8v9h-8z" />
                </g>
              </svg>
              <span className="pm-drop-text">
                <strong>{dragging ? "Bırakın, açalım" : "ZIP dosyası bırakın"}</strong>
                <span className="pm-mouse">
                  Açmadan buraya sürükleyin ya da tıklayıp seçin. Birden fazla olabilir.
                </span>
                <span className="pm-touch">Dokunup seçin. Birden fazla olabilir.</span>
              </span>
            </button>
          </>
        ) : null}
        {loading && !url ? (
          <p className="di-help" role="status">
            ZIP okunuyor…
          </p>
        ) : null}
        {list ? (
          <>
            <div className="di-head">
              <h3>{list.folder}</h3>
              <span className="muted">
                {photos.length} fotoğraf
                {list.skipped ? `, ${list.skipped} video/belge atlandı` : ""}
              </span>
              {usable.length && !running ? (
                <Button
                  size="sm"
                  onClick={() => setPicked(all ? new Set() : new Set(usable.map((p) => p.fileId)))}
                >
                  {all ? "Seçimi kaldır" : "Tümünü seç"}
                </Button>
              ) : null}
            </div>
            {!running && done && !todo.length ? (
              <div className="alert alert-info" role="status">
                {done} fotoğraf villaya eklendi. Sırayı ve kapağı Görseller sekmesinden
                değiştirebilirsiniz.
              </div>
            ) : null}
            {!running && failed ? (
              <div className="alert alert-error" role="alert">
                {failed} fotoğraf aktarılamadı, nedeni altında yazıyor. Yeniden deneyebilirsiniz.
              </div>
            ) : null}
            {over > 0 ? (
              <div className="alert alert-warning" role="status">
                Bir villada en fazla 80 fotoğraf olabilir. {over} fotoğrafın seçimini kaldırın.
              </div>
            ) : null}
            {photos.length ? (
              <ul className="di-grid">
                {photos.map((p) => {
                  const st = states[p.fileId];
                  const why = p.issue ?? (typeof st === "object" ? st.error : null);
                  const on = picked.has(p.fileId) && !p.issue;
                  return (
                    <li
                      key={p.fileId}
                      className={`di-item${on ? " is-on" : ""}${p.issue ? " is-off" : ""}${typeof st === "string" ? ` is-${st}` : st ? " is-err" : ""}`}
                    >
                      <label>
                        <Thumb src={p.thumb} />
                        <input
                          type="checkbox"
                          checked={on}
                          disabled={running || p.issue !== null || st === "done"}
                          onChange={() => toggle(p.fileId)}
                        />
                        <span className="di-name">{p.name}</span>
                        {st === "done" ? (
                          <span className="di-state">
                            <Icon name="check" size={18} /> <span className="sr-only">Eklendi</span>
                          </span>
                        ) : null}
                        {why ? <span className="di-why">{why}</span> : null}
                      </label>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="di-help">Burada fotoğraf yok.</p>
            )}
          </>
        ) : null}
      </div>
    </Modal>
  );
}

/** Google küçük resmi vermezse yerinde simge durur. */
function Thumb({ src }: { src: string | null }) {
  const [broken, setBroken] = useState(false);
  return src && !broken ? (
    <img
      src={src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
    />
  ) : (
    <span className="di-noimg" aria-hidden>
      <Icon name="upload" size={26} />
    </span>
  );
}
