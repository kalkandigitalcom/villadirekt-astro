import { sitePath } from "@villa/domain";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Icon, type IconName } from "../../components/icon.tsx";
import { useToast } from "../../components/toast.tsx";
import { Button, Modal } from "../../components/ui.tsx";
import { del, post } from "../../lib/api.ts";
import { useCan, useMe } from "../../lib/auth.ts";
import { formatDateTime } from "../../lib/format.ts";
import { useAction } from "../../lib/mutation.ts";
import { formLocale } from "../inquiries.tsx";
import type { VillaDetail } from "./types.ts";
import "../../content.css";
import "../../villa-detail.css";

type Go = { tab: "genel"; adim?: "temel" | "icerik" } | { tab: "gorseller" } | { tab: "fiyatlar" };
interface Check {
  /** Tamamsa. */
  ok: string;
  title: string;
  text: string;
  button: string;
  icon: IconName;
  go: Go | "bolgeler";
}
const basics: Go = { tab: "genel" };
/** Yayın kontrolündeki her koşul: tamamsa ne yazar, değilse ne yapılır ve nereden düzeltilir. */
const CHECKS: Record<string, Check> = {
  MISSING_DEFAULT_TRANSLATION: {
    ok: "Ana dilde başlık var",
    title: "Ana dilde başlık yok",
    text: "Villanın sitede görünecek adını yazın.",
    button: "Başlığı yaz",
    icon: "heading",
    go: { tab: "genel", adim: "icerik" },
  },
  MISSING_REGION: {
    ok: "Bölge seçili",
    title: "Bölge seçilmedi",
    text: "Misafir villayı bölgesine göre arar.",
    button: "Bölge seç",
    icon: "pin",
    go: basics,
  },
  INACTIVE_REGION: {
    ok: "Bölge sitede açık",
    title: "Villanın bölgesi sitede kapalı",
    text: "Bölge kapalıyken villa bölge sayfasında görünmez.",
    button: "Bölgelere git",
    icon: "pin",
    go: "bolgeler",
  },
  MISSING_CAPACITY: {
    ok: "Kişi sayısı girildi",
    title: "Kişi sayısı girilmedi",
    text: "Villada en çok kaç kişi kalabileceğini yazın.",
    button: "Kişi sayısını yaz",
    icon: "edit",
    go: basics,
  },
  NO_IMAGES: {
    ok: "Fotoğraf var",
    title: "Fotoğraf yok",
    text: "En az bir fotoğraf yükleyin.",
    button: "Fotoğraf ekle",
    icon: "image",
    go: { tab: "gorseller" },
  },
  NO_COVER: {
    ok: "Kapak fotoğrafı seçili",
    title: "Kapak fotoğrafı seçilmedi",
    text: "Villa kartında görünecek fotoğrafı seçin.",
    button: "Kapağı seç",
    icon: "image",
    go: { tab: "gorseller" },
  },
  IMAGES_PROCESSING: {
    ok: "Bütün fotoğraflar hazır",
    title: "Hazır olmayan fotoğraflar var",
    text: "Biraz bekleyin. Uzun sürerse o fotoğrafları silip yeniden yükleyin.",
    button: "Fotoğraflara bak",
    icon: "image",
    go: { tab: "gorseller" },
  },
  NO_FUTURE_PRICES: {
    ok: "Önümüzdeki 12 ay için fiyat var",
    title: "Önümüzdeki 12 ay için fiyat yok",
    text: "En az bir döneme fiyat girin.",
    button: "Fiyat gir",
    icon: "tag",
    go: { tab: "fiyatlar" },
  },
  PRICE_GAPS: {
    ok: "Fiyatsız tarih yok",
    title: "Bazı tarihlerde fiyat yok",
    text: "Bu tarihlerde kiralamıyorsanız böyle kalabilir.",
    button: "Fiyat gir",
    icon: "tag",
    go: { tab: "fiyatlar" },
  },
  MISSING_TRANSLATION: {
    ok: "Bütün dillerde başlık var",
    title: "Bir dilde başlık yok",
    text: "Villa o dilde eksik görünür.",
    button: "Başlığı yaz",
    icon: "globe",
    go: { tab: "genel", adim: "icerik" },
  },
  MISSING_OWNER: {
    ok: "Mülk sahibi seçili",
    title: "Mülk sahibi seçilmedi",
    text: "Sitede görünmez, komisyon ve iletişim takibi için gerekir.",
    button: "Mülk sahibini seç",
    icon: "home",
    go: basics,
  },
};

const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("tr-TR", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
/** "2026-12-31/2027-04-15,…" → okunur aralıklar (ikinci tarih çıkış günüdür). */
export function gapRanges(detail: string | undefined) {
  return (detail ?? "").split(",").flatMap((r) => {
    const [from, to] = r.split("/");
    if (!from || !to) return [];
    return [
      {
        text: `${longDate(from)} – ${longDate(to)}`,
        nights: Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000),
      },
    ];
  });
}

export function PublishPanel({
  villa,
  onChanged,
  onGo,
}: {
  villa: VillaDetail;
  onChanged: () => void;
  onGo: (search: Go) => void;
}) {
  const can = useCan();
  const toast = useToast();
  const siteUrl = useMe().data?.siteUrl;
  const navigate = useNavigate();
  const [link, setLink] = useState<string | null>(null);
  const [ask, setAsk] = useState<"unpublish" | "delete" | null>(null);
  const inv = {
    invalidate: [["villas"]],
    onSuccess: () => {
      setAsk(null);
      onChanged();
    },
  };
  const publish = useAction(() => post(`/villas/${villa.id}/publish`), {
    success: "Villa yayına alındı.",
    ...inv,
  });
  const unpublish = useAction(() => post(`/villas/${villa.id}/unpublish`), {
    success: "Villa yayından kaldırıldı.",
    ...inv,
  });
  const remove = useAction(() => del(`/villas/${villa.id}`), {
    success: "Villa çöp kutusuna taşındı.",
    ...inv,
  });
  const restore = useAction(() => post(`/villas/${villa.id}/restore`), {
    success: "Villa geri alındı. Sitede görünmesi için yayına alın.",
    ...inv,
  });
  const privateLink = useAction(
    () => post<{ path: string; url: string | null }>(`/villas/${villa.id}/private-link`),
    {
      success: "Gizli bağlantı hazır.",
      onSuccess: (r) => {
        setLink(r.url ?? r.path);
        onChanged();
      },
    },
  );
  const revokeLink = useAction(() => del(`/villas/${villa.id}/private-link`), {
    success: "Gizli bağlantı artık açılmaz.",
    onSuccess: () => {
      setLink(null);
      onChanged();
    },
  });
  const copy = (text: string) =>
    navigator.clipboard.writeText(text).then(
      () => toast("success", "Bağlantı kopyalandı."),
      () => toast("error", "Kopyalanamadı, bağlantıyı elle seçip kopyalayın."),
    );
  const { blocking, warnings } = villa.readiness;
  const live = villa.isActive && !villa.deletedAt;
  const main = villa.translations.find((t) => t.locale === "tr") ?? villa.translations[0];
  const url =
    live && main?.slug && siteUrl
      ? siteUrl.replace(/\/$/, "") + sitePath(main.locale, "villa", main.slug)
      : null;
  const todo = [
    ...blocking.map((x) => ({ ...x, missing: true })),
    ...warnings.map((x) => ({ ...x, missing: false })),
  ];
  const done = Object.entries(CHECKS).filter(
    ([code]) =>
      !todo.some((x) => x.code === code) &&
      // Hiç fiyat yokken "fiyatsız tarih yok", fotoğraf yokken "kapak seçili" denmez.
      !(code === "PRICE_GAPS" && todo.some((x) => x.code === "NO_FUTURE_PRICES")) &&
      !(
        ["NO_COVER", "IMAGES_PROCESSING"].includes(code) && todo.some((x) => x.code === "NO_IMAGES")
      ) &&
      !(code === "INACTIVE_REGION" && todo.some((x) => x.code === "MISSING_REGION")),
  );
  return (
    <div className="pb">
      <section className={`pb-state ${live ? "is-live" : ""}`}>
        <div>
          <h2>
            {villa.deletedAt
              ? "Villa çöp kutusunda"
              : live
                ? "Villa sitede yayında"
                : blocking.length
                  ? `Yayına almak için ${blocking.length} eksik var`
                  : "Villa yayına hazır"}
          </h2>
          <p>
            {villa.deletedAt
              ? "Sitede görünmez. Geri alırsanız taslak olarak döner."
              : live
                ? villa.publishedAt
                  ? `${formatDateTime(villa.publishedAt)} tarihinden beri misafirler görebiliyor.`
                  : "Misafirler görebiliyor."
                : blocking.length
                  ? "Aşağıdakileri tamamlayınca düğme açılır."
                  : "Şu an taslak, sitede görünmüyor."}
          </p>
        </div>
        <div className="pb-acts">
          {url ? (
            <a href={url} target="_blank" rel="noreferrer">
              <Icon name="external" size={18} /> Sitede aç
            </a>
          ) : null}
          {live && can("villas.publish") ? (
            <button type="button" className="is-quiet" onClick={() => setAsk("unpublish")}>
              <Icon name="hide" size={18} /> Yayından kaldır
            </button>
          ) : null}
          {!live && !villa.deletedAt && can("villas.publish") ? (
            <button
              type="button"
              className="is-go"
              disabled={blocking.length > 0 || publish.isPending}
              onClick={() => publish.mutate(undefined)}
            >
              <Icon name="check" size={18} /> Yayına al
            </button>
          ) : null}
          {villa.deletedAt && can("villas.delete") ? (
            <button
              type="button"
              className="is-go"
              disabled={restore.isPending}
              onClick={() => restore.mutate(undefined)}
            >
              Geri al
            </button>
          ) : null}
        </div>
      </section>

      {todo.length ? (
        <section className="pb-box">
          <h2>{blocking.length ? "Tamamlanacaklar" : "Göz atmanızda fayda var"}</h2>
          <ul className="pb-todo">
            {todo.map((x) => {
              const c = CHECKS[x.code];
              const gaps = x.code === "PRICE_GAPS" ? gapRanges(x.detail) : [];
              const go = c?.go;
              return (
                <li key={x.code + (x.detail ?? "")} className={x.missing ? "is-missing" : ""}>
                  <span className="pb-ic">
                    <Icon
                      name={c?.icon ?? "alert"}
                      size={21}
                      label={x.missing ? "Eksik" : "Uyarı"}
                    />
                  </span>
                  <div>
                    <h3>
                      {x.code === "MISSING_TRANSLATION" && x.detail
                        ? `${formLocale(x.detail)} başlık yok`
                        : (c?.title ?? x.code)}
                    </h3>
                    {c ? <p>{c.text}</p> : null}
                    {gaps.length ? (
                      <ul className="pb-dates">
                        {gaps.map((g) => (
                          <li key={g.text}>
                            <span>{g.text}</span>
                            <small>{g.nights} gece</small>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                  {c &&
                  go &&
                  !(go !== "bolgeler" && go.tab === "fiyatlar" && !can("prices.view")) ? (
                    <div className="fq-actions">
                      <button
                        type="button"
                        className="is-edit"
                        onClick={() =>
                          go === "bolgeler" ? void navigate({ to: "/bolgeler" }) : onGo(go)
                        }
                      >
                        {c.button}
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {done.length ? (
        <section className="pb-box">
          <h2>{todo.length ? "Tamam olanlar" : "Her şey tamam"}</h2>
          <ul className="pb-ok">
            {done.map(([code, c]) => (
              <li key={code}>
                <span>
                  <Icon name="check" size={15} />
                </span>
                {c.ok}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {!villa.deletedAt && can("villas.update") ? (
        <section className="pb-box">
          <h2>Gizli bağlantı</h2>
          <p>
            Villa sitede kapalıyken yalnız bağlantıyı gönderdiğiniz kişi görebilir.
            {villa.hasPrivateLink && !link
              ? " Daha önce verilen bir bağlantı var; yenisini oluşturursanız eskisi açılmaz."
              : ""}
          </p>
          {link ? (
            <>
              <div className="pb-link">
                <code>{link}</code>
                <div className="fq-actions">
                  <button type="button" onClick={() => void copy(link)}>
                    <Icon name="copy" size={17} /> Kopyala
                  </button>
                </div>
              </div>
              <p>Şimdi kopyalayın, sayfadan çıkınca bir daha gösterilmez.</p>
            </>
          ) : null}
          <div className="fq-actions">
            <button
              type="button"
              disabled={privateLink.isPending}
              onClick={() => privateLink.mutate(undefined)}
            >
              <Icon name="link" size={17} />
              {villa.hasPrivateLink ? "Yeni bağlantı oluştur" : "Bağlantı oluştur"}
            </button>
            {villa.hasPrivateLink ? (
              <button
                type="button"
                className="is-del"
                disabled={revokeLink.isPending}
                onClick={() => revokeLink.mutate(undefined)}
              >
                Bağlantıyı kapat
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {!villa.deletedAt && can("villas.delete") ? (
        <div className="pb-del">
          <p>Bu villayla artık çalışmıyorsanız çöp kutusuna taşıyabilirsiniz.</p>
          <div className="fq-actions">
            <button type="button" className="is-del" onClick={() => setAsk("delete")}>
              <Icon name="trash" size={17} /> Villayı sil
            </button>
          </div>
        </div>
      ) : null}

      {ask ? (
        <Modal
          open
          title={ask === "delete" ? "Villa silinsin mi?" : "Villa yayından kaldırılsın mı?"}
          onClose={() => setAsk(null)}
          footer={
            <>
              <Button onClick={() => setAsk(null)}>Vazgeç</Button>
              <Button
                variant="danger"
                busy={remove.isPending || unpublish.isPending}
                onClick={() => (ask === "delete" ? remove : unpublish).mutate(undefined)}
              >
                {ask === "delete" ? "Çöp kutusuna taşı" : "Siteden kaldır"}
              </Button>
            </>
          }
        >
          <p>
            {ask === "delete"
              ? "Villa siteden kalkar ve çöp kutusuna gider. Oradan geri alabilirsiniz."
              : "Misafirler villayı sitede göremez. Bilgileri ve fiyatları silinmez, istediğinizde yeniden yayına alırsınız."}
          </p>
        </Modal>
      ) : null}
    </div>
  );
}
