import type { DriveList, DrivePhoto } from "@villa/contracts";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/icon.tsx";
import { Button, Modal, TextField } from "../../components/ui.tsx";
import { errorMessage, post } from "../../lib/api.ts";
import { useMe } from "../../lib/auth.ts";
import { PaidPromo } from "./paid-promo.tsx";

export function DrivePromo({ onOpen }: { onOpen: () => void }) {
  return (
    <PaidPromo
      feature="driveImport"
      title="Fotoğrafları indirip yüklemeyin"
      text="Ev sahibinin gönderdiği Google Drive linkini yapıştırın. İstediğiniz fotoğrafları seçin; küçültülüp villaya kendiliğinden eklenir."
      button="Drive linkinden aktar"
      icon="M3.5 6.5h6l2 2.5h9V19h-17z M12 11.5v5 M9.8 14.5l2.2 2.2 2.2-2.2"
      onOpen={onOpen}
      locked={{
        what: "Ev sahibinin Google Drive linkini yapıştırarak bütün fotoğrafları tek seferde villaya eklersiniz.",
        meanwhile: "Bu sırada fotoğrafları bilgisayarınızdan yüklemeye devam edebilirsiniz.",
        ask: "Merhaba, villa panelindeki Drive linkinden fotoğraf aktarma özelliğini açtırmak istiyorum.",
      }}
    >
      <div className="drv-link">
        <span>drive.google.com/…/villa</span>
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
 * Link → seçim → aktarma. Fotoğraflar sunucuda tek tek indirilir (sıra korunur); biri olmazsa diğerleri sürer.
 * Aktarma bu pencereden yürür: sayfa kapanırsa kalanlar aktarılmaz, o ana kadarkiler durur.
 */
export function DriveImportDialog({
  villaId,
  room,
  onClose,
  onChanged,
}: {
  villaId: string;
  /** Villaya daha kaç fotoğraf eklenebilir. */
  room: number;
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

  const fetchList = async (link: string) => {
    if (!link.trim() || loading) return;
    setLoading(true);
    setError(null);
    setList(null);
    setStates({});
    try {
      const found = await post<DriveList>(`/villas/${villaId}/images/drive/list`, { url: link });
      setList(found);
      setPicked(
        new Set(
          found.photos
            .filter((p) => !p.issue)
            .slice(0, free)
            .map((p) => p.fileId),
        ),
      );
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
      title="Drive linkinden fotoğraf aktar"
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
            Google Drive anahtarı henüz girilmemiş, aktarma çalışmaz. Yazılımcınıza iletin.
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
        {!list && !error ? (
          <p className="di-help">
            Klasörün paylaşım ayarı “Bağlantıya sahip olan herkes” olmalı. Fotoğraflar
            bilgisayarınıza inmez.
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
              <p className="di-help">Bu klasörde fotoğraf yok.</p>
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
