import type { VillaTextResult } from "@villa/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import "../../villa-text.css";
import { useToast } from "../../components/toast.tsx";
import { Button, Checkbox, Modal } from "../../components/ui.tsx";
import { errorMessage, post } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { useParams } from "@tanstack/react-router";

/** Formdan gönderilen villa bilgileri (POST /villas/:id/write-text gövdesinin villa kısmı). */
export type VillaTextFacts = { title: string } & Record<string, unknown>;

const LANGUAGES = { de: "Almanca", tr: "Türkçe", en: "İngilizce" } as const;
type Lang = keyof typeof LANGUAGES;
type Texts = VillaTextResult["texts"];

/** Açıklama kutusunun üstündeki yazma alanı. */
export function TextWriter({
  facts,
  locales,
  old,
  onUse,
  onSeo,
}: {
  facts: () => VillaTextFacts;
  locales: string[];
  /** Kutularda şu an duran açıklamalar (dil → metin). */
  old: Record<string, string>;
  onUse: (texts: Texts, seo: boolean) => void;
  /** Verilirse "Yalnız Google metinleri" düğmesi çıkar: açıklamalara dokunmadan SEO kutularını doldurur. */
  onSeo?: (texts: Texts) => void;
}) {
  const can = useCan();
  const { id } = useParams({ strict: false }) as { id: string };
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const turn = useRef(0);
  const languages = locales.filter((l): l is Lang => l in LANGUAGES);
  if (!can("villas.update") || !languages.length) return null;
  const writeSeo = async () => {
    const body = facts();
    if (!body.title) return toast("error", "Önce villanın başlığını yazın.");
    setBusy(true);
    try {
      const found = await post<VillaTextResult>(`/villas/${id}/write-text`, {
        ...body,
        locales: languages,
        length: "short",
        variant: turn.current++,
      });
      onSeo?.(found.texts);
      toast("success", "Google metinleri kutulara kondu. Kontrol edip Kaydet'e basın.");
    } catch (err) {
      toast("error", errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="tw">
        <div>
          <strong>Açıklamayı sizin için yazalım</strong>
          <span>
            Villanın bilgilerinden {languages.map((l) => LANGUAGES[l]).join(", ")} yazı ve Google
            metinleri hazırlanır.
            {onSeo ? " Açıklamalar kalsın isterseniz yalnız Google metinlerini yazdırın." : null}
          </span>
        </div>
        <div className="tw-actions">
          {onSeo ? (
            <Button busy={busy} onClick={() => void writeSeo()}>
              Yalnız Google metinleri
            </Button>
          ) : null}
          <Button variant="primary" onClick={() => setOpen(true)}>
            Açıklamayı yaz
          </Button>
        </div>
      </div>
      {open ? (
        <WriterDialog
          facts={facts}
          languages={languages}
          old={old}
          onClose={() => setOpen(false)}
          onUse={onUse}
        />
      ) : null}
    </>
  );
}

const plainText = (html: string) =>
  new DOMParser().parseFromString(html, "text/html").body.textContent?.trim() ?? "";

function WriterDialog({
  facts,
  languages,
  old,
  onClose,
  onUse,
}: {
  facts: () => VillaTextFacts;
  languages: Lang[];
  old: Record<string, string>;
  onClose: () => void;
  onUse: (texts: Texts, seo: boolean) => void;
}) {
  const { id } = useParams({ strict: false }) as { id: string };
  const toast = useToast();
  // Pencere açıkken form değişmez: bilgiler bir kez alınır.
  const [body] = useState(facts);
  const [length, setLength] = useState<"long" | "short">("long");
  const [variant, setVariant] = useState(0);
  const [tab, setTab] = useState<Lang>(languages[0] ?? "de");
  const [use, setUse] = useState<Set<Lang>>(new Set(languages));
  const [seo, setSeo] = useState(true);
  const [result, setResult] = useState<VillaTextResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const turn = useRef(0);
  const codes = languages.join();

  const write = useCallback(async () => {
    const mine = ++turn.current;
    if (!body.title) {
      setError("Önce villanın başlığını yazın.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const found = await post<VillaTextResult>(`/villas/${id}/write-text`, {
        ...body,
        locales: codes.split(","),
        length,
        variant,
      });
      if (mine === turn.current) setResult(found);
    } catch (err) {
      if (mine === turn.current) setError(errorMessage(err));
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  }, [body, codes, id, length, variant]);
  useEffect(() => {
    void write();
  }, [write]);

  const text = result?.texts.find((t) => t.locale === tab);
  const before = old[tab] ? plainText(old[tab]) : "";
  const chosen = result?.texts.filter((t) => use.has(t.locale)) ?? [];
  const replaced = chosen.filter((t) => old[t.locale]).map((t) => LANGUAGES[t.locale]);
  return (
    <Modal
      open
      wide
      title="Villa açıklaması"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button
            variant="primary"
            disabled={!chosen.length || busy}
            onClick={() => {
              onUse(chosen, seo);
              toast("success", "Yazılar kutulara kondu. Kontrol edip Kaydet'e basın.");
              onClose();
            }}
          >
            {chosen.length === 1
              ? `${LANGUAGES[chosen[0]?.locale ?? "de"]} yazıyı kullan`
              : `${chosen.length} dili kullan`}
          </Button>
        </>
      }
    >
      <div className="twd">
        <div className="twd-bar">
          <div className="seg-tabs" role="tablist" aria-label="Dil">
            {languages.map((l) => (
              <button
                key={l}
                type="button"
                role="tab"
                aria-selected={tab === l}
                onClick={() => setTab(l)}
              >
                {LANGUAGES[l]}
              </button>
            ))}
          </div>
          <div className="seg-tabs" role="group" aria-label="Uzunluk">
            {(["long", "short"] as const).map((x) => (
              <button
                key={x}
                type="button"
                aria-pressed={length === x}
                aria-selected={length === x}
                onClick={() => setLength(x)}
              >
                {x === "long" ? "Ayrıntılı" : "Kısa"}
              </button>
            ))}
          </div>
          <Button size="sm" busy={busy} onClick={() => setVariant((n) => n + 1)}>
            Başka türlü yaz
          </Button>
        </div>
        {error ? (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        ) : null}
        <div className="twd-cols">
          <div className="twd-text" lang={tab} aria-live="polite">
            {text ? (
              <>
                {text.sections.map((s) => (
                  <section key={s.heading ?? "giris"}>
                    {s.heading ? <h3>{s.heading}</h3> : null}
                    <p>{s.text}</p>
                  </section>
                ))}
                <div className="twd-seo">
                  <small lang="tr">Google’da böyle görünür</small>
                  <b>{text.seoTitle}</b>
                  <p>{text.seoDescription}</p>
                </div>
              </>
            ) : error ? null : (
              <div className="skeleton" style={{ height: 260 }} />
            )}
          </div>
          <aside className="twd-side">
            {result?.hints.length ? (
              <div className="alert alert-warning">
                <strong>Eski yazıda var, panelde işaretli değil:</strong> {result.hints.join(", ")}.
                Doğruysa villada işaretleyip yeniden yazdırın, yoksa yeni yazıda geçmez.
              </div>
            ) : null}
            {result?.missing.length ? (
              <div>
                <h3>Girerseniz yazı zenginleşir</h3>
                <ul>
                  {result.missing.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <div>
              <h3>Neler kullanılsın?</h3>
              {languages.map((l) => (
                <Checkbox
                  key={l}
                  label={LANGUAGES[l]}
                  checked={use.has(l)}
                  onChange={(on) =>
                    setUse((s) => {
                      const next = new Set(s);
                      if (on) next.add(l);
                      else next.delete(l);
                      return next;
                    })
                  }
                />
              ))}
              <Checkbox label="Google metinleri de" checked={seo} onChange={setSeo} />
            </div>
            {replaced.length ? (
              <p className="twd-note">
                {replaced.join(" ve ")} kutusundaki eski yazının yerine geçer. Kaydetmeden kalıcı
                olmaz.
              </p>
            ) : null}
            {before ? (
              <details>
                <summary>Şu anki {LANGUAGES[tab]} yazıyı göster</summary>
                <p>{before}</p>
              </details>
            ) : null}
          </aside>
        </div>
        <p className="twd-note">
          Yazı yalnız panelde kayıtlı bilgilerden kurulur. Kullanmadan önce okuyun.
        </p>
      </div>
    </Modal>
  );
}
