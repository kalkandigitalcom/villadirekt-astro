import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Checkbox, Modal, SelectField } from "../../components/ui.tsx";
import { useToast } from "../../components/toast.tsx";
import { ApiError, errorMessage, post, put } from "../../lib/api.ts";
import { useCan, useMe } from "../../lib/auth.ts";
import { rangeTr, todayIso } from "../../lib/dates.ts";
import { formatMoneyShort, minorToAmount } from "../../lib/format.ts";
import { photoToJpeg } from "../../lib/photo.ts";
import { villaSaveBody } from "./general-form.tsx";
import { overlapping, type PriceRow } from "./price-calendar.tsx";
import { parsePriceMessage, type Currency, type MessageTerms } from "./price-message.ts";
import type { VillaDetail } from "./types.ts";

interface Term {
  key: string;
  label: string;
  now: string;
  next: string;
  patch: Record<string, unknown>;
}

/** Mesajdaki şartlar: villadaki değer, yeni değer ve kaydedilecek alanlar. */
function termsOf(t: MessageTerms, v: VillaDetail, canCommission: boolean): Term[] {
  const out: Term[] = [];
  const money = (minor: number | null, currency: string) =>
    minor === null ? "boş" : formatMoneyShort(minor, currency);
  const waived = (n: number | null) => (n === null ? "" : `, ${n} geceden itibaren ücretsiz`);
  if (t.minimumStayNights !== undefined)
    out.push({
      key: "min",
      label: "Minimum konaklama",
      now: v.minimumStayNights === null ? "boş" : `${v.minimumStayNights} gece`,
      next: `${t.minimumStayNights} gece`,
      patch: { minimumStayNights: t.minimumStayNights },
    });
  if (t.cleaningFee) {
    const nights = t.cleaningWaivedFromNights ?? null;
    out.push({
      key: "cleaning",
      label: "Temizlik ücreti",
      now: money(v.cleaningFeeMinor, v.cleaningCurrency) + waived(v.cleaningWaivedFromNights),
      next: money(t.cleaningFee.minor, t.cleaningFee.currency) + waived(nights),
      patch: {
        cleaningFeeMinor: t.cleaningFee.minor,
        cleaningCurrency: t.cleaningFee.currency,
        cleaningWaivedFromNights: nights,
      },
    });
  }
  if (t.deposit)
    out.push({
      key: "deposit",
      label: "Hasar depozitosu",
      now: money(v.depositMinor, v.depositCurrency),
      next: money(t.deposit.minor, t.deposit.currency),
      patch: { depositMinor: t.deposit.minor, depositCurrency: t.deposit.currency },
    });
  if (t.poolHeatingFee)
    out.push({
      key: "pool",
      label: "Havuz ısıtma (gecelik)",
      now: money(v.poolHeatingFeeMinor, v.poolHeatingCurrency),
      next: money(t.poolHeatingFee.minor, t.poolHeatingFee.currency),
      patch: {
        poolHeatingFeeMinor: t.poolHeatingFee.minor,
        poolHeatingCurrency: t.poolHeatingFee.currency,
      },
    });
  if (t.commissionPercent !== undefined && canCommission)
    out.push({
      key: "commission",
      label: "Komisyon",
      now: `%${v.commissionRateBp / 100}`,
      next: `%${t.commissionPercent}`,
      patch: { commissionRateBp: Math.round(t.commissionPercent * 100) },
    });
  if (t.prepaymentPercent !== undefined)
    out.push({
      key: "prepayment",
      label: "Ön ödeme",
      now: v.prepaymentRateBp === null ? "site ayarı" : `%${v.prepaymentRateBp / 100}`,
      next: `%${t.prepaymentPercent}`,
      patch: { prepaymentRateBp: Math.round(t.prepaymentPercent * 100) },
    });
  return out;
}

/**
 * Mesajdan fiyat girişi: mesaj yapıştırılır, okunanlar yanında canlı görünür, onaylanınca dönemler ve şartlar
 * birlikte kaydedilir. Şartlar önce, fiyatlar (tek işlemde) sonra yazılır; ikinci adım başarısız olursa pencere
 * açık kalır ve yeniden denemek güvenlidir.
 */
export function MessagePricesDialog({
  villa,
  prices,
  currency,
  onVillaSaved,
  onClose,
}: {
  villa: VillaDetail;
  prices: PriceRow[];
  currency: string;
  onVillaSaved: (v: VillaDetail) => void;
  onClose: () => void;
}) {
  const can = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const [text, setText] = useState("");
  const [year, setYear] = useState<number>();
  const [off, setOff] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const photoOn = useMe().data?.photoReader ?? false;
  const picker = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  /** Fotoğrafı kim okudu: google (anahtar varsa) veya tarayıcıdaki ücretsiz okuyucu. */
  const [reader, setReader] = useState<"google" | "local" | null>(null);
  const [progress, setProgress] = useState(0);
  const [checked, setChecked] = useState(false);
  useEffect(() => () => void (photo && URL.revokeObjectURL(photo)), [photo]);

  /**
   * Fotoğraftaki yazı mesaj kutusuna eklenir; gerisi yazılmış mesajla aynıdır. Google anahtarı varsa o okur, yoksa
   * veya Google okuyamazsa tarayıcıdaki okuyucu devreye girer.
   */
  const readPhoto = async (file: File | null | undefined) => {
    if (!file || reading) return;
    setPhotoError(null);
    setChecked(false);
    setProgress(0);
    let data: string;
    try {
      data = await photoToJpeg(file);
    } catch {
      setPhotoError(
        "Bu dosya açılamadı. JPEG veya PNG deneyin; iPhone fotoğrafı ise ekran görüntüsünü alıp yükleyin.",
      );
      return;
    }
    setPhoto(URL.createObjectURL(file));
    setReading(true);
    const add = (found: string, by: "google" | "local") => {
      setText((t) => (t.trim() ? `${t.trimEnd()}\n\n${found}` : found));
      setReader(by);
      setFailed(null);
    };
    let why = "";
    try {
      if (photoOn)
        try {
          const res = await post<{ text: string }>(`/villas/${villa.id}/prices/read-photo`, {
            data,
          });
          add(res.text, "google");
          return;
        } catch (err) {
          why = errorMessage(err);
        }
      const { readPhotoLocally } = await import("../../lib/photo-ocr.ts");
      const found = await readPhotoLocally(file, setProgress);
      if (found) {
        add(found, "local");
        if (why) setPhotoError(`${why} Bu fotoğrafı ücretsiz okuyucu okudu.`);
      } else
        setPhotoError(
          "Fotoğrafta okunabilir yazı bulunamadı. Daha yakından ve aydınlık bir fotoğraf deneyin.",
        );
    } catch {
      setPhotoError(
        `${why ? `${why} ` : ""}Fotoğraf okuyucu açılamadı. Sayfayı yenileyip yeniden deneyin.`,
      );
    } finally {
      setReading(false);
    }
  };
  const imageIn = (d: DataTransfer | null) =>
    [...(d?.files ?? [])].find((f) => f.type.startsWith("image/"));

  /**
   * Dosya pencerenin neresine bırakılırsa bırakılsın alınır. Olay burada durdurulmazsa tarayıcı fotoğrafı sayfanın
   * yerine açar ve yazılanlar gider.
   */
  const [dragging, setDragging] = useState(false);
  const drop = useRef((_: DataTransfer) => {});
  drop.current = (d) => {
    const files = [...d.files];
    const file = files.find((f) => f.type.startsWith("image/")) ?? files[0];
    if (!file || reading || busy) return;
    void readPhoto(file);
    if (files.length > 1)
      setPhotoError("Fotoğraflar tek tek okunur. İlki alındı, diğerini bu bitince ekleyin.");
  };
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
      drop.current(e.dataTransfer);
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

  const today = todayIso();
  const r = useMemo(
    () => parsePriceMessage(text, { today, currency: currency as Currency, year }),
    [text, today, currency, year],
  );
  const editVilla = can("villas.update");
  const terms = editVilla ? termsOf(r.terms, villa, can("owners.update")) : [];
  const chosen = terms.filter((t) => !off.includes(t.key));
  const replaced = new Set(
    r.periods.flatMap((p) => overlapping(prices, p.firstNight, p.lastNight).map((x) => x.id)),
  ).size;
  const canReplace = can("prices.update");
  const mustCheck = reader === "local" && !checked;
  const blocked = mustCheck || r.errors.length > 0 || (replaced > 0 && !canReplace);
  const nothing = r.periods.length === 0 && chosen.length === 0;
  const label = [
    r.periods.length ? `${r.periods.length} dönem` : null,
    chosen.length ? `${chosen.length} şart` : null,
  ]
    .filter(Boolean)
    .join(" ve ");

  const save = async () => {
    setBusy(true);
    setFailed(null);
    try {
      if (chosen.length) {
        const patch = Object.assign({}, ...chosen.map((t) => t.patch)) as Record<string, unknown>;
        onVillaSaved(await put<VillaDetail>(`/villas/${villa.id}`, villaSaveBody(villa, patch)));
      }
      if (r.periods.length)
        await post(`/villas/${villa.id}/prices/bulk`, {
          mode: canReplace ? "overwrite" : "strict",
          periods: r.periods.map((p) => ({
            firstNight: p.firstNight,
            lastNight: p.lastNight,
            nightlyAmount: minorToAmount(p.nightlyMinor),
            currency: p.currency,
          })),
        });
      await qc.invalidateQueries({ queryKey: ["prices", villa.id] });
      await qc.invalidateQueries({ queryKey: ["villa", villa.id] });
      toast("success", `${label} kaydedildi.`);
      onClose();
    } catch (err) {
      const detail = err instanceof ApiError ? err.issues.map((i) => i.message).join(" ") : "";
      setFailed([errorMessage(err), detail].filter(Boolean).join(" "));
    } finally {
      setBusy(false);
    }
  };

  const thisYear = Number(today.slice(0, 4));
  return (
    <Modal
      open
      wide
      title="Mesajdan veya fotoğraftan fiyat gir"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={nothing || blocked}
            onClick={() => void save()}
          >
            {nothing ? "Kaydet" : `${label} kaydet`}
          </Button>
        </>
      }
    >
      <div className="pm">
        <div
          className="pm-in"
          onPaste={(e) => {
            const file = imageIn(e.clipboardData);
            if (!file) return;
            e.preventDefault();
            void readPhoto(file);
          }}
        >
          <input
            ref={picker}
            type="file"
            accept="image/*"
            hidden
            aria-label="Fiyat listesi fotoğrafı"
            onChange={(e) => {
              void readPhoto(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          {photo ? (
            <div className={`pm-shot${reading ? " is-reading" : ""}${dragging ? " is-over" : ""}`}>
              <a href={photo} target="_blank" rel="noopener" className="pm-photo" title="Büyüt">
                <img src={photo} alt="Yüklenen fiyat listesi" />
              </a>
              {reading ? (
                <div className="pm-reading" role="status">
                  <span>Fotoğraf okunuyor{progress ? ` %${Math.round(progress * 100)}` : "…"}</span>
                  <i style={{ transform: `scaleX(${Math.max(progress, 0.04)})` }} aria-hidden />
                </div>
              ) : (
                <Button size="sm" onClick={() => picker.current?.click()}>
                  {dragging ? "Bırakın, bunu okuyalım" : "Başka fotoğraf"}
                </Button>
              )}
            </div>
          ) : (
            <button
              type="button"
              className={`pm-drop${dragging ? " is-over" : ""}`}
              onClick={() => picker.current?.click()}
            >
              <svg viewBox="0 0 72 60" width="72" height="60" fill="none" aria-hidden>
                <g className="pm-drop-back">
                  <rect x="25" y="7" width="34" height="42" rx="6" />
                  <path d="M33 18h18M33 26h18M33 34h11" />
                </g>
                <g className="pm-drop-front">
                  <rect x="9" y="12" width="38" height="38" rx="7" />
                  <circle cx="21" cy="24" r="4" />
                  <path d="m10 44 11-10 8 7 6-5 11 9" />
                </g>
              </svg>
              <span className="pm-drop-text">
                <strong>{dragging ? "Bırakın, okuyalım" : "Fotoğraf ekleyin"}</strong>
                <span className="pm-mouse">Buraya sürükleyip bırakın ya da tıklayıp seçin</span>
                <span className="pm-touch">Kamerayla çekin ya da galeriden seçin</span>
              </span>
            </button>
          )}
          {photoError ? (
            <div className="alert alert-error" role="alert">
              {photoError}
            </div>
          ) : null}
          <label htmlFor="pm-text">{photo ? "Okunan yazı" : "Ya da mesajı yapıştırın"}</label>
          <textarea
            id="pm-text"
            data-autofocus
            spellCheck={false}
            placeholder={
              "Mal sahibinin mesajını olduğu gibi yapıştırın.\n\n15 – 30 Nisan  3.500 TL\n1 – 14 Mayıs  4.500 TL\nminimum 3 gece\n7 gece altı temizlik 4.000 TL\ndepozito 5 bin\nkomisyon %20"
            }
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (!e.target.value.trim()) setReader(null);
              setFailed(null);
            }}
          />
          <p className="field-hint">
            {photo
              ? "Rakamları fotoğrafla karşılaştırın. Okunamayan rakamın yerinde ? durur, doğrusunu yazın."
              : "Yanlış okunan bir şey varsa mesajı burada düzeltin, sonuç hemen değişir."}
          </p>
          {!photoOn ? (
            <details className="pm-setup">
              <summary>El yazısını daha iyi okutmak ister misiniz?</summary>
              <p>Google&apos;dan ücretsiz bir anahtar almanız gerekiyor. Bir kez yapılır:</p>
              <ol>
                <li>
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Google AI Studio
                  </a>
                  &apos;ya Google hesabınızla girin veya kaydolun.
                </li>
                <li>“Create API key” deyip anahtarı kopyalayın. Kart eklemeyin.</li>
                <li>Anahtarı yazılımcınıza iletin, fotoğraf okumayı o açar.</li>
              </ol>
              <p>Anahtar şifre gibidir, yazılımcınızdan başkasına vermeyin.</p>
            </details>
          ) : null}
          {photoOn && !photo ? (
            <p className="field-hint">
              Fotoğraf, yazısı okunsun diye Google&apos;a gönderilir ve panelde saklanmaz. Ücretsiz
              hizmette Google fotoğrafı kendi geliştirmesinde kullanabilir: IBAN, telefon veya
              kimlik görünüyorsa kırpıp yükleyin.
            </p>
          ) : null}
        </div>
        <div className="pm-out" aria-live="polite">
          {failed ? (
            <div className="alert alert-error" role="alert">
              {failed}
            </div>
          ) : null}
          {text.trim() === "" ? (
            <p className="pm-empty">Okunan dönemler ve şartlar burada görünecek.</p>
          ) : null}
          {r.errors.map((e) => (
            <div key={e} className="alert alert-error" role="alert">
              {e}
            </div>
          ))}
          {r.unread.length ? (
            <div className="alert alert-warning">
              <strong>Okunamayan satırlar, bunlar kaydedilmez:</strong>
              <ul className="pm-list">
                {r.unread.map((u) => (
                  <li key={u}>{u}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {r.yearGuessed ? (
            <SelectField
              label="Mesajda yıl yazmıyor. Hangi yıl?"
              value={String(year ?? r.year)}
              onChange={(e) => setYear(Number(e.target.value))}
              options={[thisYear, thisYear + 1, thisYear + 2].map((y) => ({
                value: String(y),
                label: String(y),
              }))}
            />
          ) : null}
          {reader === "local" ? (
            <div className="alert alert-warning">
              <span>
                <strong>Rakamları fotoğrafla tek tek karşılaştırın.</strong> Ücretsiz okuyucu el
                yazısında yanılabilir; emin olamadığı yere ? koyar.
                <Checkbox checked={checked} onChange={setChecked} label="Karşılaştırdım, doğru" />
              </span>
            </div>
          ) : null}
          {terms.length ? (
            <fieldset className="pm-terms">
              <legend>Şartlar</legend>
              {terms.map((t) => (
                <Checkbox
                  key={t.key}
                  checked={!off.includes(t.key)}
                  onChange={(on) => setOff(on ? off.filter((k) => k !== t.key) : [...off, t.key])}
                  label={
                    <span className="pm-term">
                      <span>{t.label}</span>
                      <strong>{t.next}</strong>
                      <small>{t.now === t.next ? "Aynı" : `Şu an: ${t.now}`}</small>
                    </span>
                  }
                />
              ))}
            </fieldset>
          ) : null}
          {r.periods.some((p) => p.weeklyMinor !== null) ? (
            <div className="alert alert-info">
              Haftalık fiyatlar 7&apos;ye bölünerek geceliğe çevrildi, küsurat yukarı yuvarlandı.
            </div>
          ) : null}
          {r.periods.length ? (
            <table className="pm-table">
              <caption>Fiyat dönemleri</caption>
              <thead>
                <tr>
                  <th scope="col">İlk ve son gece</th>
                  <th scope="col">Gece</th>
                  <th scope="col">Gecelik</th>
                </tr>
              </thead>
              <tbody>
                {r.periods.map((p) => (
                  <tr key={p.firstNight}>
                    <td>{rangeTr(p.firstNight, p.lastNight)}</td>
                    <td>{p.nights}</td>
                    <td>
                      {formatMoneyShort(p.nightlyMinor, p.currency)}
                      {p.weeklyMinor === null ? null : (
                        <small>Haftalık {formatMoneyShort(p.weeklyMinor, p.currency)}</small>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          {replaced > 0 ? (
            <div className={`alert ${canReplace ? "alert-info" : "alert-error"}`}>
              {canReplace
                ? `Bu tarihlerde kayıtlı ${replaced} dönem var. Çakışan geceler yeni fiyatı alır, diğer geceler değişmez.`
                : `Bu tarihlerde kayıtlı ${replaced} dönem var ve fiyat değiştirme yetkiniz yok.`}
            </div>
          ) : null}
          {r.notes.length ? (
            <ul className="pm-notes">
              {r.notes.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
