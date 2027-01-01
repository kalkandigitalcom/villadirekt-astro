import type { WhatsappRequestRow } from "@villa/contracts";
import { useState } from "react";
import { DateRangeField } from "../../components/date-picker.tsx";
import { Button, Modal, TextAreaField, TextField } from "../../components/ui.tsx";
import { post } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { rangeTr } from "../../lib/dates.ts";
import { useAction } from "../../lib/mutation.ts";
import { useVillaOptions } from "../reservations/hooks.ts";
import { VillaSearch } from "../reservations/villa-search.tsx";

/** Mesajdan okunan tarihi düzeltme ya da hiç okunamayanı seçme; kapatma ve açma aynı pencereden onaylanır. */
export function DecideDialog({
  row,
  canOpen,
  onClose,
}: {
  row: WhatsappRequestRow;
  canOpen: boolean;
  onClose: () => void;
}) {
  const [action, setAction] = useState<"close" | "open">(
    row.kind === "open" && canOpen ? "open" : "close",
  );
  const [range, setRange] = useState({ from: row.firstNight ?? "", to: row.checkOut ?? "" });
  const ready = Boolean(range.from && range.to && range.from < range.to);
  const m = useAction(
    () =>
      post(`/whatsapp/requests/${row.id}/apply`, {
        action,
        firstNight: range.from,
        checkOut: range.to,
      }),
    {
      success: action === "close" ? "Tarihler kapatıldı." : "Tarihler yeniden açıldı.",
      invalidate: [["whatsapp", "requests"], ["calendar"]],
      onSuccess: onClose,
    },
  );
  return (
    <Modal
      open
      title={row.villaTitle ?? "Villa"}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button
            variant="primary"
            busy={m.isPending}
            disabled={!ready}
            onClick={() => m.mutate(undefined)}
          >
            {action === "close" ? "Takvimi kapat" : "Yeniden aç"}
          </Button>
        </>
      }
    >
      <div className="wa-form">
        <blockquote className="wa-quote">{row.body}</blockquote>
        {canOpen ? (
          <div className="st-seg" role="group" aria-label="Ne yapılsın?">
            <button
              type="button"
              aria-pressed={action === "close"}
              onClick={() => setAction("close")}
            >
              Kapat
            </button>
            <button
              type="button"
              aria-pressed={action === "open"}
              onClick={() => setAction("open")}
            >
              Yeniden aç
            </button>
          </div>
        ) : null}
        <DateRangeField
          from={range.from}
          to={range.to}
          onChange={setRange}
          fromLabel="Giriş günü"
          toLabel="Çıkış günü"
          unit="checkout"
          minSpan={1}
          presets={[]}
          toError={m.fieldErrors["checkOut"]}
          required
        />
        {action === "open" && ready ? (
          <div className="alert alert-warning">
            {rangeTr(range.from, range.to)} açılınca misafirler bu tarihlere hemen rezervasyon
            yapabilir.
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

/** Grupta yazılanı elle yapıştırma: bilgisayar kapalıyken ya da denemek için. */
export function PasteDialog({ onClose }: { onClose: () => void }) {
  const villas = useVillaOptions();
  const can = useCan();
  const [villaId, setVillaId] = useState("");
  const [text, setText] = useState("");
  const m = useAction(() => post<{ added: number }>("/whatsapp/paste", { villaId, text }), {
    success: (r) => `${r.added} kayıt okundu, listede onayınızı bekliyor.`,
    invalidate: [["whatsapp", "requests"]],
    onSuccess: onClose,
  });
  return (
    <Modal
      open
      wide
      title="Mesaj yapıştır"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button
            variant="primary"
            busy={m.isPending}
            disabled={!villaId || !text.trim()}
            onClick={() => m.mutate(undefined)}
          >
            Mesajları oku
          </Button>
        </>
      }
    >
      <div className="wa-form">
        <p>
          Gruptan kopyaladığınız bir ya da birçok mesajı yapıştırın. Tarihler okunur, takvim siz
          onaylayınca değişir.
        </p>
        <VillaSearch
          villas={villas.data ?? []}
          loading={villas.isPending}
          value={villaId}
          withCovers={can("villas.view")}
          onSelect={setVillaId}
          required
          compact
        />
        <TextAreaField
          label="Mesajlar"
          rows={7}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="5-10 Temmuz kapatalım"
          error={m.fieldErrors["text"]}
        />
      </div>
    </Modal>
  );
}

/** Cihaz ekleme: anahtar yalnız bir kez gösterilir. */
export function DeviceDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("Ofis bilgisayarı");
  const [token, setToken] = useState("");
  const [copied, setCopied] = useState(false);
  const m = useAction(() => post<{ token: string }>("/whatsapp/devices", { name }), {
    invalidate: [["whatsapp", "setup"]],
    onSuccess: (r) => setToken(r.token),
  });
  const copy = () =>
    void navigator.clipboard?.writeText(token).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  return (
    <Modal
      open
      title={token ? "Bağlantı anahtarı" : "Bilgisayar ekle"}
      onClose={onClose}
      footer={
        token ? (
          <>
            <Button onClick={onClose}>Bitti</Button>
            <Button variant="primary" onClick={copy}>
              {copied ? "Kopyalandı" : "Anahtarı kopyala"}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose}>Vazgeç</Button>
            <Button
              variant="primary"
              busy={m.isPending}
              disabled={!name.trim()}
              onClick={() => m.mutate(undefined)}
            >
              Anahtar oluştur
            </Button>
          </>
        )
      }
    >
      {token ? (
        <div className="wa-form">
          <p>
            Anahtarı kopyalayıp bilgisayardaki programa yapıştırın. Bu pencereyi kapatınca bir daha
            gösterilmez, gerekirse yenisini oluşturursunuz.
          </p>
          <code className="wa-key">{token}</code>
        </div>
      ) : (
        <TextField
          label="Bilgisayarın adı"
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          error={m.fieldErrors["name"]}
          hint="Hangi bilgisayar olduğunu siz tanıyın diye."
        />
      )}
    </Modal>
  );
}
