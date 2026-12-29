import { useRef, useState } from "react";
import { Button } from "../../components/ui.tsx";
import { putToStorage } from "../../lib/upload.ts";
import { useToast } from "../../components/toast.tsx";
import { errorMessage, patch, post } from "../../lib/api.ts";
import "../../content.css";

/**
 * Site/içerik görseli seçici (ADR 0016). Akış: imzalı yükleme bağlantısı → dosya doğrudan depoya →
 * sunucu doğrular ve WebP üretir → varlık kimliği forma döner. Kayıt, form kaydedilince bağlanır;
 * bağlanmayan görsel temizlik işiyle silinir. İzin ve doğrulama API'de.
 */
export interface AssetView {
  id: string;
  purpose: string;
  status: "pending" | "ready" | "failed";
  width: number | null;
  height: number | null;
  alt: string | null;
  url: string | null;
  variants: { width: number; height: number; url: string }[];
}

const ACCEPT = "image/jpeg,image/png,image/webp,image/avif";
const MAX_BYTES = 25 * 1024 * 1024;

export function AssetPicker({
  label,
  purpose,
  value,
  onChange,
  hint,
  disabled,
  darkPreview,
  noAlt,
}: {
  label: string;
  purpose: string;
  value: AssetView | null;
  onChange: (asset: AssetView | null) => void;
  hint?: string | undefined;
  disabled?: boolean | undefined;
  /** Beyaz/açık renkli görsel: önizleme koyu zeminde. */
  darkPreview?: boolean | undefined;
  /** Logo ve simgede "fotoğrafta ne görünüyor" sorulmaz. */
  noAlt?: boolean | undefined;
}) {
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const [state, setState] = useState<string | null>(null);
  const [alt, setAlt] = useState(value?.alt ?? "");

  const upload = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.size > MAX_BYTES) throw new Error("Dosya 25 MB'tan büyük.");
      setState("Yükleniyor…");
      const { assetId, upload: target } = await post<{
        assetId: string;
        upload: { url: string; method: string; headers: Record<string, string> };
      }>("/assets/uploads", {
        purpose,
        contentType: file.type,
        byteSize: file.size,
        name: file.name.replace(/\.[^.]+$/, ""),
      });
      await putToStorage(target, file);
      setState("İşleniyor…");
      const asset = await post<AssetView>(`/assets/${assetId}/complete`);
      onChange(asset);
      setAlt(asset.alt ?? "");
      setState(null);
    } catch (err) {
      setState(null);
      toast("error", `${label}: ${errorMessage(err)}`);
    } finally {
      if (input.current) input.current.value = "";
    }
  };

  const saveAlt = async () => {
    if (!value) return;
    try {
      onChange(await patch<AssetView>(`/assets/${value.id}`, { alt: alt.trim() || null }));
      toast("success", "Fotoğraf açıklaması kaydedildi.");
    } catch (err) {
      toast("error", errorMessage(err));
    }
  };

  return (
    <div className="field asset-picker">
      <span className="field-label">{label}</span>
      {value?.url ? (
        <div className="row">
          <img
            src={value.url}
            alt={value.alt ?? ""}
            className={`asset-thumb ${darkPreview ? "on-dark" : ""}`}
          />
          <span className="muted asset-size">
            {value.width}×{value.height}
          </span>
        </div>
      ) : (
        <p className="muted">Görsel yok</p>
      )}
      {!disabled ? (
        <div className="row">
          <input
            ref={input}
            type="file"
            accept={ACCEPT}
            hidden
            onChange={(e) => void upload(e.target.files?.[0])}
            aria-label={`${label} dosyası`}
          />
          <Button size="sm" busy={state !== null} onClick={() => input.current?.click()}>
            {value ? "Değiştir" : "Yükle"}
          </Button>
          {value ? (
            <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
              Kaldır
            </Button>
          ) : null}
          {state ? <span className="muted">{state}</span> : null}
        </div>
      ) : null}
      {value && !disabled && !noAlt ? (
        <div className="asset-alt">
          <label>
            <span>Fotoğrafta ne görünüyor?</span>
            <input
              placeholder="Örneğin: havuzlu villa ve deniz"
              value={alt}
              maxLength={250}
              onChange={(e) => setAlt(e.target.value)}
            />
          </label>
          {alt.trim() !== (value.alt ?? "") ? (
            <Button size="sm" onClick={() => void saveAlt()}>
              Açıklamayı kaydet
            </Button>
          ) : null}
        </div>
      ) : null}
      {hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  );
}
