import { useRef, useState } from "react";
import { EmptyState } from "../../components/states.tsx";
import { useToast } from "../../components/toast.tsx";
import { Badge, Button, Card, Modal, TextField } from "../../components/ui.tsx";
import { del, errorMessage, patch, post, put } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { useAction } from "../../lib/mutation.ts";
import type { VillaImage } from "./types.ts";

const ACCEPT = "image/jpeg,image/png,image/webp,image/avif";
const MAX_BYTES = 25 * 1024 * 1024;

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
    ...opts,
  });

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const list = [...files];
    setUploading(list.map((f) => ({ name: f.name, state: "bekliyor" })));
    for (const [i, file] of list.entries()) {
      const mark = (state: string) =>
        setUploading((u) => u.map((x, j) => (j === i ? { ...x, state } : x)));
      try {
        if (file.size > MAX_BYTES) throw new Error("Dosya 25 MB'tan büyük.");
        mark("yükleniyor");
        const { imageId, upload: target } = await post<{
          imageId: string;
          upload: { url: string; method: string; headers: Record<string, string> };
        }>(`/villas/${villaId}/images/uploads`, { contentType: file.type, byteSize: file.size });
        const res = await fetch(target.url, {
          method: target.method,
          headers: target.headers,
          body: file,
        });
        if (!res.ok) throw new Error(`Depoya yüklenemedi (${res.status}).`);
        mark("işleniyor");
        await post(`/villas/${villaId}/images/${imageId}/complete`);
        mark("tamam");
      } catch (err) {
        mark(`hata: ${errorMessage(err)}`);
        toast("error", `${file.name}: ${errorMessage(err)}`);
      }
    }
    onChanged();
    if (input.current) input.current.value = "";
  };

  const move = (idx: number, delta: number) => {
    const ids = images.map((i) => i.id);
    const j = idx + delta;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j] as string, ids[idx] as string];
    order.mutate(ids);
  };

  return (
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
              onChange={(e) => void upload(e.target.files)}
              aria-label="Görsel seç"
            />
            <Button size="sm" variant="primary" onClick={() => input.current?.click()}>
              Görsel yükle
            </Button>
          </>
        ) : null
      }
    >
      {uploading.length ? (
        <ul className="muted" aria-live="polite">
          {uploading.map((u) => (
            <li key={u.name}>
              {u.name}: {u.state}
            </li>
          ))}
        </ul>
      ) : null}
      {images.length === 0 ? (
        <EmptyState title="Görsel yok">
          Yayın için en az bir hazır görsel ve kapak gerekir.
        </EmptyState>
      ) : (
        <div className="thumbs">
          {images.map((img, idx) => {
            const src = img.variants.find((v) => v.width <= 640)?.url ?? img.variants[0]?.url;
            return (
              <figure key={img.id} className="thumb" style={{ margin: 0 }}>
                {src ? (
                  <img src={src} alt={img.alts["tr"] ?? ""} loading="lazy" />
                ) : (
                  <div
                    style={{ aspectRatio: "4 / 3", display: "grid", placeItems: "center" }}
                    className="muted"
                  >
                    {img.status === "failed" ? "Hata" : "İşleniyor"}
                  </div>
                )}
                <figcaption className="meta">
                  {img.isCover ? <Badge tone="success">Kapak</Badge> : null}
                  {img.status !== "ready" ? (
                    <Badge tone={img.status === "failed" ? "danger" : "warning"}>
                      {img.status === "failed" ? (img.errorMessage ?? "Hata") : "İşleniyor"}
                    </Badge>
                  ) : null}
                  {can("media.update") ? (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label="Sola taşı"
                        disabled={idx === 0}
                        onClick={() => move(idx, -1)}
                      >
                        ‹
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label="Sağa taşı"
                        disabled={idx === images.length - 1}
                        onClick={() => move(idx, 1)}
                      >
                        ›
                      </Button>
                      {!img.isCover && img.status === "ready" ? (
                        <Button size="sm" variant="ghost" onClick={() => cover.mutate(img.id)}>
                          Kapak yap
                        </Button>
                      ) : null}
                      <Button size="sm" variant="ghost" onClick={() => setAltFor(img)}>
                        Alt metin
                      </Button>
                    </>
                  ) : null}
                  {can("media.delete") ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => confirm("Görsel silinsin mi?") && remove.mutate(img.id)}
                    >
                      Sil
                    </Button>
                  ) : null}
                </figcaption>
              </figure>
            );
          })}
        </div>
      )}
      {altFor ? (
        <AltDialog
          villaId={villaId}
          image={altFor}
          onClose={() => setAltFor(null)}
          onSaved={onChanged}
        />
      ) : null}
    </Card>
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
