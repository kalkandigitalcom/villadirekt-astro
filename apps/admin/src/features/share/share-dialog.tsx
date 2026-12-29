import type { SHARED_LIST_HOURS } from "@villa/contracts";
import { useState } from "react";
import { Icon } from "../../components/icon.tsx";
import { useToast } from "../../components/toast.tsx";
import { Button, Modal, TextAreaField, TextField } from "../../components/ui.tsx";
import { patch, post } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { formatDateTime } from "../../lib/format.ts";
import { useAction } from "../../lib/mutation.ts";
import { useEnabledLocales } from "../content/locale-editor.tsx";
import { stayText } from "./finder.tsx";

type Life = keyof typeof SHARED_LIST_HOURS;
const LIVES: { value: Life; label: string }[] = [
  { value: "6h", label: "6 saat" },
  { value: "24h", label: "24 saat" },
  { value: "3d", label: "3 gün" },
  { value: "7d", label: "7 gün" },
  { value: "none", label: "Süresiz" },
];
const languageName = (l: string) => new Intl.DisplayNames(["tr"], { type: "language" }).of(l) ?? l;

/** Liste bir teklif talebi için hazırlanıyorsa. */
export interface ShareCustomer {
  offerId: string;
  /** Talep hâlâ bekliyor: gönderince "İletişime geçildi" yapılabilir. */
  pending: boolean;
  title: string;
  locale: string | null;
  /** Ülke kodlu numara; yoksa boş (WhatsApp kişi seçtirir). */
  whatsapp: string;
}

interface Created {
  url: string | null;
  path: string;
  expiresAt: string | null;
  /** Müşterinin dilinde adı olmadığı için görünmeyecek villa sayısı. */
  unnamed: number;
}

/** Listeyi paylaş: başlık, not, süre, dil; ardından bağlantı (yalnız burada görünür, veritabanında hash'i saklanır). */
export function ShareDialog({
  villaIds,
  stay,
  guests,
  customer,
  onClose,
  onDone,
}: {
  villaIds: string[];
  stay: { checkIn: string; checkOut: string } | null;
  guests: number | null;
  customer?: ShareCustomer | undefined;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const { locales, defaultLocale } = useEnabledLocales();
  const can = useCan();
  const [title, setTitle] = useState(customer?.title ?? "");
  const [note, setNote] = useState("");
  const [life, setLife] = useState<Life>("24h");
  const [locale, setLocale] = useState<string | null>(null);
  const wanted = locale ?? customer?.locale;
  const chosen = wanted && locales.includes(wanted) ? wanted : defaultLocale;
  const [made, setMade] = useState<Created | null>(null);
  const save = useAction(
    () =>
      post<Created>("/shared-lists", {
        title: title.trim() || null,
        note: note.trim() || null,
        villaIds,
        expiresIn: life,
        checkIn: stay?.checkIn ?? null,
        checkOut: stay?.checkOut ?? null,
        guests,
        locale: chosen,
      }),
    { invalidate: [["shared-lists"]], onSuccess: setMade },
  );
  const answered = useAction(
    () => patch(`/inquiries/offers/${customer?.offerId}`, { status: "contacted" }),
    {
      success: "Talep “İletişime geçildi” oldu.",
      invalidate: [["inquiries"], ["dashboard"], ["notifications"]],
      onSuccess: onDone,
    },
  );
  if (made) {
    const url = made.url ?? made.path;
    return (
      <Modal
        key="link"
        open
        title="Bağlantı hazır"
        onClose={onDone}
        footer={
          customer?.pending && can("inquiries.update") ? (
            <>
              <Button onClick={onDone}>Kapat</Button>
              <Button
                variant="primary"
                busy={answered.isPending}
                onClick={() => answered.mutate(undefined)}
              >
                Gönderdim, iletişime geçildi yap
              </Button>
            </>
          ) : (
            <Button onClick={onDone}>Bitti</Button>
          )
        }
      >
        <div className="stack sh-made">
          <p>
            Müşterinize gönderin.{" "}
            {made.expiresAt
              ? `${formatDateTime(made.expiresAt)} tarihine kadar açılır.`
              : "İptal edene kadar açılır."}{" "}
            Bağlantı yalnız şimdi görünüyor, kapatmadan önce kopyalayın.
          </p>
          {made.unnamed ? (
            <p className="alert alert-warning">
              {made.unnamed} villanın bu dilde adı girilmemiş, müşteri o villaları göremez.
            </p>
          ) : null}
          <div className="copy-box">
            <input
              readOnly
              value={url}
              aria-label="Paylaşım bağlantısı"
              data-autofocus
              onFocus={(e) => e.currentTarget.select()}
            />
            <Button
              variant="primary"
              onClick={() =>
                void navigator.clipboard?.writeText(url).then(
                  () => toast("success", "Bağlantı kopyalandı."),
                  () => toast("error", "Kopyalanamadı, bağlantıyı elle seçip kopyalayın."),
                )
              }
            >
              <Icon name="copy" size={15} /> Kopyala
            </Button>
          </div>
          <a
            className="sh-wa"
            href={`https://wa.me/${customer?.whatsapp ?? ""}?text=${encodeURIComponent([title.trim(), url].filter(Boolean).join("\n"))}`}
            target="_blank"
            rel="noopener"
          >
            <Icon name="chat" size={17} /> WhatsApp’ta gönder
          </a>
        </div>
      </Modal>
    );
  }
  return (
    <Modal
      key="form"
      open
      title={`${villaIds.length} villayı paylaş`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate(undefined)}>
            Bağlantı oluştur
          </Button>
        </>
      }
    >
      <div className="stack">
        <p className="sh-sum">
          <Icon name="calendar" size={18} />
          {stay
            ? `${stayText(stay)}${guests ? `, ${guests} kişi` : ""}. Müşteri bu tarihlerin toplam fiyatını görür.`
            : "Tarih seçmediniz, müşteri gecelik başlangıç fiyatlarını görür."}
        </p>
        <TextField
          label="Başlık"
          hint="Müşteri görür. Boşsa “Sizin için seçilen villalar” yazar."
          placeholder="Örn. Ayşe Hanım için seçtiklerimiz"
          value={title}
          maxLength={160}
          error={save.fieldErrors["title"]}
          onChange={(e) => setTitle(e.target.value)}
        />
        <TextAreaField
          label="Not"
          hint="Müşteri görür, isteğe bağlı."
          rows={3}
          value={note}
          maxLength={2000}
          error={save.fieldErrors["note"]}
          onChange={(e) => setNote(e.target.value)}
        />
        <Pills
          label="Bağlantı ne kadar açık kalsın?"
          options={LIVES}
          value={life}
          onChange={setLife}
        />
        {locales.length > 1 ? (
          <Pills
            label="Müşterinin dili"
            options={locales.map((l) => ({ value: l, label: languageName(l) }))}
            value={chosen}
            onChange={setLocale}
          />
        ) : null}
      </div>
    </Modal>
  );
}

function Pills<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <fieldset className="sh-pills">
      <legend>{label}</legend>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </fieldset>
  );
}
