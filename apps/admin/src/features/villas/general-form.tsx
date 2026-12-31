import {
  DEFAULT_CHECK_IN_TIME,
  DEFAULT_CHECK_OUT_TIME,
  type VillaTextResult,
} from "@villa/contracts";
import { SEARCH_FROM } from "../../components/search-select.tsx";
import { searchKey } from "../../lib/search.ts";
import { RichEditor } from "../../components/rich-editor-lazy.tsx";
import { useBlocker } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import {
  Button,
  Checkbox,
  Modal,
  SelectField,
  TextAreaField,
  TextField,
} from "../../components/ui.tsx";
import { formLocale } from "../inquiries.tsx";
import { Icon } from "../../components/icon.tsx";
import { SeoPreview } from "../content/locale-editor.tsx";
import { Switch } from "../settings/shared.tsx";
import { parseYoutubeVideoId, sitePath } from "@villa/domain";
import { TimeField } from "../../components/time-field.tsx";
import type { ApiIssue } from "../../lib/api.ts";
import { useCan, useMe } from "../../lib/auth.ts";
import { fmtCoord, parseLatLng, pointOf, type LatLng } from "./location.ts";
import { minorToAmount, parseAmount, amountToMinor } from "../../lib/format.ts";
import {
  flattenRegions,
  nameOf,
  useCatalog,
  useLocales,
  useOwners,
  useRegions,
  type CatalogPath,
} from "./hooks.ts";
import { PoolsEditor } from "./pools-editor.tsx";
import { percentOf, percentText, ReservationStep, TurnoverNote } from "./reservation-step.tsx";
import { Counter } from "./counter.tsx";
import { TextWriter, type VillaTextFacts } from "./text-writer.tsx";
import type { VillaDetail } from "./types.ts";
import { DistancesEditor, parseDistanceValue, type DistanceRow } from "./distances-editor.tsx";
import {
  BathroomsEditor,
  BedroomsEditor,
  bedroomRows,
  bedroomsPayload,
  hasBed,
  roomsPayload,
  validCount,
  type BathroomRow,
} from "./bedrooms-editor.tsx";

type Translation = VillaDetail["translations"][number];

/**
 * Villa formu adımları (soldaki menü). Her adım aynı kaydın bir bölümü; Kaydet tüm adımları birlikte kaydeder.
 * Adım adreste (?adim=) tutulur: kayıttan sonra form yenilense de aynı adımda kalınır.
 */
export const VF_STEPS = [
  {
    id: "temel",
    label: "Temel bilgiler",
    desc: "Villanın adı, yeri, kaç kişilik olduğu ve özellikleri.",
  },
  {
    id: "icerik",
    label: "SEO & Bağlantı",
    desc: "Dillere göre başlık, adres (slug), rozet ve SEO bilgileri.",
  },
  {
    id: "odalar",
    label: "Odalar & Havuz",
    desc: "Misafirin sitede gördüğü yatak odaları, banyolar ve havuzlar.",
  },
  {
    id: "kurallar",
    label: "Kurallar",
    desc: "Giriş ve çıkış saati, ev kuralları ve fiyata dahil olanlar.",
  },
  {
    id: "rezervasyon",
    label: "Rezervasyon",
    desc: "Minimum gece, ön ödeme, komisyon ve turizm belgesi numarası.",
  },
  {
    id: "ek",
    label: "Mesafeler",
    desc: "Villa plaja, markete, havaalanına ne kadar uzak?",
  },
  {
    id: "diger",
    label: "Diğer bilgiler",
    desc: "Villa Google aramalarında çıksın mı?",
  },
] as const;
export type VfStep = (typeof VF_STEPS)[number]["id"];

/**
 * Villa kaydetme belgesi (PUT /villas/:id), kayıtlı detaydan. Formun dışında tek bölüm kaydeden ekranlar
 * (ör. Fiyatlar sekmesindeki ek ücretler) değişen alanları `patch` ile verir; diğer alanlar olduğu gibi gider.
 */
/** API sayısal (numeric) alanları metin döndürür; kayıtta sayıya çevir. */
const numOrNull = (x: number | string | null | undefined) =>
  x === null || x === undefined || x === "" ? null : Number(x);
const poolsBody = (pools: VillaDetail["pools"]) =>
  pools.map((p) => ({
    ...p,
    widthM: numOrNull(p.widthM),
    lengthM: numOrNull(p.lengthM),
    depthM: numOrNull(p.depthM),
  }));

export function villaSaveBody(villa: VillaDetail, patch: Record<string, unknown> = {}) {
  return {
    expectedRevision: villa.revision,
    realTitle: villa.realTitle,
    regionId: villa.regionId,
    ownerId: villa.ownerId,
    maxGuests: villa.maxGuests,
    bedrooms: villa.bedrooms,
    bathrooms: villa.bathrooms,
    bedroomLayout: villa.bedroomLayout,
    bathroomLayout: villa.bathroomLayout,
    cleaningFeeMinor: villa.cleaningFeeMinor,
    cleaningCurrency: villa.cleaningCurrency,
    cleaningWaivedFromNights: villa.cleaningWaivedFromNights,
    depositMinor: villa.depositMinor,
    depositCurrency: villa.depositCurrency,
    poolHeatingFeeMinor: villa.poolHeatingFeeMinor,
    poolHeatingCurrency: villa.poolHeatingCurrency,
    poolHeatingMonths: villa.poolHeatingMonths?.length ? villa.poolHeatingMonths : null,
    minimumStayNights: villa.minimumStayNights,
    checkInTime: villa.checkInTime,
    checkOutTime: villa.checkOutTime,
    prepaymentRateBp: villa.prepaymentRateBp,
    commissionRateBp: villa.commissionRateBp,
    latitude: numOrNull(villa.latitude),
    longitude: numOrNull(villa.longitude),
    tourismDocumentNumber: villa.tourismDocumentNumber || null,
    noindex: villa.noindex,
    translations: villa.translations
      .filter((t) => t.title.trim())
      .map((t) => ({
        locale: t.locale,
        title: t.title,
        ...(t.slug ? { slug: t.slug } : {}),
        description: t.description || null,
        badge: t.badge || null,
        seoTitle: t.seoTitle || null,
        seoDescription: t.seoDescription || null,
      })),
    typeIds: villa.typeIds,
    featureIds: villa.featureIds,
    ruleIds: villa.ruleIds,
    inclusionIds: villa.inclusionIds,
    pools: poolsBody(villa.pools),
    distances: villa.distances,
    videos: villa.videos,
    ...patch,
  };
}

/** API alan hatası → ait olduğu adım (hatalı adım menüde işaretlenir). */
const stepOfField = (key: string, defaultLocale: string): VfStep => {
  // Varsayılan dilin başlığı ve açıklaması Temel bilgiler adımında; diğer dillerinki İçerik adımında.
  if (
    [`translations.${defaultLocale}.title`, `translations.${defaultLocale}.description`].includes(
      key,
    )
  )
    return "temel";
  if (/^(realTitle|regionId|ownerId|maxGuests|bedrooms|bathrooms|typeIds|featureIds)\b/.test(key))
    return "temel";
  if (/^(ruleIds|inclusionIds|checkInTime|checkOutTime)\b/.test(key)) return "kurallar";
  if (/^translations\b/.test(key)) return "icerik";
  if (/^videos\b/.test(key)) return "temel";
  if (/^(pools|bedroomLayout|bathroomLayout)\b/.test(key)) return "odalar";
  if (/^distances\b/.test(key)) return "ek";
  if (/^(latitude|longitude)\b/.test(key)) return "temel";
  if (/^noindex\b/.test(key)) return "diger";
  return "rezervasyon";
};

/**
 * Villa belgesi: tek kayıtta (tek transaction) kaydedilir; `expectedRevision` ile iki kişinin aynı anda
 * kaydetmesi engellenir. Komisyon ve mülk sahibi ayrı yetki ister (API alan bazlı 403 döner).
 */
export function VillaGeneralForm({
  villa,
  onSave,
  busy,
  fieldErrors,
  issues,
  step = "temel",
  onStep,
}: {
  villa: VillaDetail;
  onSave: (body: Record<string, unknown>) => void;
  busy: boolean;
  fieldErrors: Record<string, string>;
  /** Sunucunun alan hataları (alan adı ve diliyle); üstteki listede ve adım işaretlerinde kullanılır. */
  issues: ApiIssue[];
  step?: VfStep;
  onStep: (step: VfStep) => void;
}) {
  const can = useCan();
  const regions = useRegions(can("regions.view"));
  const owners = useOwners(can("owners.view"));
  const locales = useLocales();
  const [v, setV] = useState(() => ({
    ...villa,
    // Saat girilmemişse kutular hazır saatlerle dolu gelir; kaydedilince villaya yazılır.
    checkInTime: villa.checkInTime || DEFAULT_CHECK_IN_TIME,
    checkOutTime: villa.checkOutTime || DEFAULT_CHECK_OUT_TIME,
    cleaningFee: minorToAmount(villa.cleaningFeeMinor),
    deposit: minorToAmount(villa.depositMinor),
    poolHeatingFee: minorToAmount(villa.poolHeatingFeeMinor),
    prepaymentPercent: percentText(villa.prepaymentRateBp),
    commissionPercent: percentText(villa.commissionRateBp),
    distances: villa.distances.map((d): DistanceRow => ({
      placeId: d.placeId,
      value: String(d.value).replace(".", ","),
      unit: d.unit,
    })),
    // Villada tek video tutulur (eski kayıtta birden fazlaysa ilki gösterilir; kaydedince yalnız o kalır).
    videoUrl: villa.videos[0] ?? "",
    bedroomRows: bedroomRows(villa.bedroomLayout),
    bathroomRows: (villa.bathroomLayout ?? []).map((b): BathroomRow => ({
      type: b.bath,
      count: String(b.count),
    })),
  }));
  const [localError, setLocalErrorState] = useState<string | null>(null);
  // Yerel (gönderim öncesi) hatanın ait olduğu adım: menüde işaretlenir.
  const [localErrorStep, setLocalErrorStep] = useState<VfStep>("rezervasyon");
  const setLocalError = (msg: string | null, at: VfStep = "rezervasyon") => {
    setLocalErrorState(msg);
    setLocalErrorStep(at);
  };
  // Kaydedilmemiş değişiklik göstergesi (kayıttan sonra form yeni sürümle baştan kurulur).
  const start = useRef(v);
  const dirty = v !== start.current && JSON.stringify(v) !== JSON.stringify(start.current);
  // Adımlar arasında geçiş serbest; başka sekmeye veya sayfaya geçerken yazılanlar sessizce kaybolmasın.
  const leave = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      dirty &&
      !busy &&
      !(
        next.pathname === current.pathname &&
        ((next.search as { tab?: string }).tab ?? "genel") === "genel"
      ),
    enableBeforeUnload: () => dirty && !busy,
    withResolver: true,
  });
  const form = useRef<HTMLFormElement>(null);
  /** Adım değişince, form yukarı kaymışsa yeni adımın başına dönülür. */
  const go = (s: VfStep | undefined) => {
    if (!s) return;
    onStep(s);
    if ((form.current?.getBoundingClientRect().top ?? 120) < 120)
      form.current?.scrollIntoView?.({ block: "start" });
  };
  const up = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }));
  const tr = (locale: string) => v.translations.find((t) => t.locale === locale);
  const setTr = (locale: string, patch: Partial<Translation>) =>
    up({
      translations: tr(locale)
        ? v.translations.map((t) => (t.locale === locale ? { ...t, ...patch } : t))
        : [
            ...v.translations,
            {
              locale,
              title: "",
              slug: "",
              description: null,
              badge: null,
              seoTitle: null,
              seoDescription: null,
              ...patch,
            },
          ],
    });
  const enabledLocales = (locales.data?.items ?? []).filter((l) => l.isEnabled).map((l) => l.code);
  const canEdit = can("villas.update");
  /** Yazı, formda o an duran (kaydedilmemiş olabilir) bilgilerden kurulur. Eksik veya geçersiz alan gönderilmez. */
  const writerFacts = (): VillaTextFacts => {
    const count = (n: number | string | null) => (Number(n) >= 1 ? Math.trunc(Number(n)) : null);
    const metre = (n: number | string | null) => (Number(n) > 0 ? Number(n) : null);
    const main = locales.data?.defaultLocale ?? "tr";
    return {
      title: (tr(main)?.title || v.translations.find((t) => t.title.trim())?.title || "").trim(),
      regionId: v.regionId,
      maxGuests: count(v.maxGuests),
      bedrooms: count(v.bedrooms),
      bathrooms: count(v.bathrooms),
      bedroomLayout: bedroomsPayload(v.bedroomRows.filter(hasBed)),
      bathroomLayout: roomsPayload("bath", v.bathroomRows.filter(validCount)),
      checkInTime: v.checkInTime || null,
      checkOutTime: v.checkOutTime || null,
      typeIds: v.typeIds,
      featureIds: v.featureIds,
      ruleIds: v.ruleIds,
      inclusionIds: v.inclusionIds,
      pools: v.pools.map((p) => ({
        ...p,
        widthM: metre(p.widthM),
        lengthM: metre(p.lengthM),
        depthM: metre(p.depthM),
      })),
      distances: v.distances.flatMap((d) => {
        const value = parseDistanceValue(d.value);
        return d.placeId && value !== null ? [{ placeId: d.placeId, value, unit: d.unit }] : [];
      }),
    };
  };
  const oldTexts = Object.fromEntries(
    v.translations.flatMap((t) => (t.description ? [[t.locale, t.description]] : [])),
  );
  /** Yazılar kutulara konur, kaydedilmez. Başlığı boş dile villanın adı yazılır (başlıksız dil kaydedilmez). */
  const putTexts = (texts: VillaTextResult["texts"], seo: boolean) =>
    setV((x) => {
      const translations = [...x.translations];
      for (const t of texts) {
        const i = translations.findIndex((y) => y.locale === t.locale);
        const old = translations[i];
        const next = {
          locale: t.locale,
          title: old?.title.trim() ? old.title : t.title,
          slug: old?.slug ?? "",
          badge: old?.badge ?? null,
          description: t.html,
          seoTitle: seo ? t.seoTitle : (old?.seoTitle ?? null),
          seoDescription: seo ? t.seoDescription : (old?.seoDescription ?? null),
        };
        if (old) translations[i] = next;
        else translations.push(next);
      }
      return { ...x, translations };
    });
  /** Yalnız Google metinleri: başlığı olan dillerin SEO kutuları dolar, açıklamalara dokunulmaz. */
  const putSeo = (texts: VillaTextResult["texts"]) =>
    setV((x) => ({
      ...x,
      translations: x.translations.map((t) => {
        const w = t.title.trim() ? texts.find((y) => y.locale === t.locale) : undefined;
        return w ? { ...t, seoTitle: w.seoTitle, seoDescription: w.seoDescription } : t;
      }),
    }));
  const err = (k: string) => fieldErrors[k];
  const intOrNull = (s: string | number | null) => (s === "" || s === null ? null : Number(s));
  const defaultLocale = locales.data?.defaultLocale ?? "tr";
  // Kapasitedeki sayılar Odalar & Havuz bölümüyle tutmuyorsa uyarılır.
  const roomCount = v.bedroomRows.length;
  const bathCount = v.bathroomRows.reduce((n, b) => n + (Number(b.count) || 0), 0);
  const videoId = parseYoutubeVideoId(v.videoUrl);
  const titleError = err(`translations.${defaultLocale}.title`) ?? err("translations");
  const descError = err(`translations.${defaultLocale}.description`);
  const idx = Math.max(
    0,
    VF_STEPS.findIndex((x) => x.id === step),
  );
  const meta = VF_STEPS[idx] ?? VF_STEPS[0];
  const errorSteps = new Set<VfStep>(
    issues.map((i) => stepOfField(i.localePath ?? i.path, defaultLocale)),
  );
  // Sunucu hatası açık olmayan bir adımdaysa o adıma geçilir (hata görünmez kalmasın).
  const firstErrorStep = VF_STEPS.find((x) => errorSteps.has(x.id))?.id;
  useEffect(() => {
    if (issues.length && firstErrorStep && !errorSteps.has(step)) onStep(firstErrorStep);
    // Yalnız yeni bir hata geldiğinde; yönetici sonra adımlar arasında serbestçe gezer.
  }, [issues]);
  if (localError) errorSteps.add(localErrorStep);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const money = (s: string) => (s.trim() === "" ? null : parseAmount(s));
    const cleaning = money(v.cleaningFee);
    const deposit = money(v.deposit);
    const pool = money(v.poolHeatingFee);
    if (
      (v.cleaningFee.trim() && !cleaning) ||
      (v.deposit.trim() && !deposit) ||
      (v.poolHeatingFee.trim() && !pool)
    )
      return setLocalError("Ücret alanlarından biri geçersiz.");
    const noBed = v.bedroomRows.findIndex((r) => !hasBed(r));
    if (noBed >= 0)
      return setLocalError(`${noBed + 1}. yatak odasında en az bir yatak seçin.`, "odalar");
    if (!v.bathroomRows.every(validCount))
      return setLocalError("Banyo adedi 1 veya daha büyük bir sayı olmalı.", "odalar");
    if (v.distances.some((d) => !d.placeId))
      return setLocalError("Her mesafe için bir yer seçin.", "ek");
    if (v.distances.some((d) => parseDistanceValue(d.value) === null))
      return setLocalError(
        "Mesafe sıfırdan büyük bir sayı olmalı (en fazla 2 ondalık, ör. 500 veya 1,5).",
        "ek",
      );
    const prepayment = percentOf(v.prepaymentPercent);
    if (prepayment === undefined || prepayment === 0)
      return setLocalError("Ön ödeme oranı 0 ile 100 arasında bir sayı olmalı.");
    const commission = percentOf(v.commissionPercent);
    if (commission === undefined || commission === null)
      return setLocalError("Komisyon oranı 0 ile 100 arasında bir sayı olmalı.");
    onSave({
      expectedRevision: villa.revision,
      realTitle: v.realTitle?.trim() || null,
      regionId: v.regionId,
      ownerId: v.ownerId,
      maxGuests: intOrNull(v.maxGuests),
      bedrooms: intOrNull(v.bedrooms),
      bathrooms: intOrNull(v.bathrooms),
      cleaningFeeMinor: cleaning ? amountToMinor(cleaning) : null,
      cleaningCurrency: v.cleaningCurrency,
      cleaningWaivedFromNights: intOrNull(v.cleaningWaivedFromNights),
      depositMinor: deposit ? amountToMinor(deposit) : null,
      depositCurrency: v.depositCurrency,
      poolHeatingFeeMinor: pool ? amountToMinor(pool) : null,
      poolHeatingCurrency: v.poolHeatingCurrency,
      poolHeatingMonths: v.poolHeatingMonths?.length ? v.poolHeatingMonths : null,
      minimumStayNights: intOrNull(v.minimumStayNights),
      checkInTime: v.checkInTime || null,
      checkOutTime: v.checkOutTime || null,
      prepaymentRateBp: prepayment === null ? null : Math.round(prepayment * 100),
      commissionRateBp: Math.round(commission * 100),
      // API sayı bekler (bölgelerdeki gibi); form metin tutar.
      latitude: v.latitude === "" || v.latitude === null ? null : Number(v.latitude),
      longitude: v.longitude === "" || v.longitude === null ? null : Number(v.longitude),
      tourismDocumentNumber: v.tourismDocumentNumber || null,
      noindex: v.noindex,
      translations: v.translations
        .filter((t) => t.title.trim())
        .map((t) => ({
          locale: t.locale,
          title: t.title,
          ...(t.slug ? { slug: t.slug } : {}),
          description: t.description || null,
          badge: t.badge || null,
          seoTitle: t.seoTitle || null,
          seoDescription: t.seoDescription || null,
        })),
      typeIds: v.typeIds,
      featureIds: v.featureIds,
      ruleIds: v.ruleIds,
      inclusionIds: v.inclusionIds,
      pools: poolsBody(v.pools),
      distances: v.distances.map((d) => ({
        placeId: d.placeId,
        value: parseDistanceValue(d.value) ?? 0,
        unit: d.unit,
      })),
      videos: v.videoUrl.trim() ? [v.videoUrl.trim()] : [],
      bedroomLayout: bedroomsPayload(v.bedroomRows),
      bathroomLayout: roomsPayload("bath", v.bathroomRows),
    });
  };

  return (
    <form ref={form} className="rfw vfw" onSubmit={submit} noValidate aria-label="Villa bilgileri">
      <nav className="rfw-nav" aria-label="Form adımları">
        <div className="rfw-nav-head">
          <h2>Form adımları</h2>
          <p>Adımlar arasında geçiş yapabilirsiniz; Kaydet tüm adımları birlikte kaydeder.</p>
        </div>
        <ol className="rfw-steps">
          {VF_STEPS.map((s, i) => (
            <li key={s.id}>
              <button
                type="button"
                className={`rfw-step ${s.id === step ? "is-active" : ""} ${errorSteps.has(s.id) ? "has-error" : ""}`}
                aria-current={s.id === step ? "step" : undefined}
                onClick={() => go(s.id)}
              >
                <span className="rfw-step-icon" aria-hidden>
                  <VfStepIcon id={s.id} />
                </span>
                <span className="rfw-step-label">
                  <span className="rfw-step-n">{i + 1}. </span>
                  {s.label}
                </span>
                {errorSteps.has(s.id) ? (
                  <>
                    <span className="sr-only"> — hata var</span>
                    <span className="rfw-step-dot" aria-hidden />
                  </>
                ) : null}
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <div className="rfw-main">
        <header className="rfw-head">
          <h2>{meta.label}</h2>
          <p>{meta.desc}</p>
        </header>
        {localError || issues.length ? (
          <div className="rf-alerts">
            {localError ? (
              <div className="alert alert-error" role="alert">
                {localError}
              </div>
            ) : null}
            {issues.length ? (
              <div className="alert alert-error" role="alert">
                {issues.map((i) => (
                  <div key={`${i.path}:${i.message}`}>
                    {i.label ? `${i.label}: ` : ""}
                    {i.message}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {step === "temel" ? (
          <>
            <section className="rfw-sec" aria-labelledby="vf-kimlik">
              <h3 id="vf-kimlik">Ad ve sahibi</h3>
              <p className="rfw-sec-desc">Misafir yalnız başlığı ve bölgeyi görür.</p>
              <div className="rfw-grid rfw-grid-2">
                <TextField
                  label="Villanın gerçek ismi"
                  hint="Yalnız siz görürsünüz, boş kalabilir."
                  value={v.realTitle ?? ""}
                  error={err("realTitle")}
                  onChange={(e) => up({ realTitle: e.target.value })}
                />
                <TextField
                  label="Başlık"
                  hint="Sitede görünen ad."
                  required
                  value={tr(defaultLocale)?.title ?? ""}
                  error={titleError}
                  onChange={(e) => setTr(defaultLocale, { title: e.target.value })}
                />
                <SelectField
                  label="Bölge"
                  value={v.regionId ?? ""}
                  error={err("regionId")}
                  onChange={(e) => up({ regionId: e.target.value || null })}
                  options={[
                    { value: "", label: "Seçilmedi" },
                    ...flattenRegions(regions.data ?? []).map((r) => ({
                      value: r.id,
                      label: r.label,
                    })),
                  ]}
                />
                {can("owners.view") ? (
                  <SelectField
                    label="Mülk sahibi"
                    value={v.ownerId ?? ""}
                    error={err("ownerId")}
                    disabled={!can("owners.update")}
                    onChange={(e) => up({ ownerId: e.target.value || null })}
                    options={[
                      { value: "", label: "Seçilmedi" },
                      ...(owners.data ?? []).map((o) => ({
                        value: o.id,
                        label: `${o.firstName ?? ""} ${o.lastName ?? ""}`.trim(),
                      })),
                    ]}
                  />
                ) : null}
              </div>
            </section>
            <section className="rfw-sec" aria-labelledby="vf-kapasite">
              <h3 id="vf-kapasite">Kapasite</h3>
              <p className="rfw-sec-desc">Misafir aramada bu sayılara göre villa bulur.</p>
              <div className="cap">
                <div>
                  <h4>Kaç kişi kalabilir?</h4>
                  <Counter
                    label="Kapasite (kişi)"
                    unit="kişi"
                    value={v.maxGuests}
                    error={err("maxGuests")}
                    onChange={(n) => up({ maxGuests: n })}
                  />
                </div>
                <div>
                  <h4>Yatak odası</h4>
                  <Counter
                    label="Yatak odası"
                    unit="yatak odası"
                    min={0}
                    value={v.bedrooms}
                    error={err("bedrooms")}
                    onChange={(n) => up({ bedrooms: n })}
                  />
                  {roomCount && roomCount !== v.bedrooms ? (
                    <p>
                      Odalar &amp; Havuz bölümünde {roomCount} oda var.{" "}
                      <button type="button" onClick={() => up({ bedrooms: roomCount })}>
                        {roomCount} yap
                      </button>
                    </p>
                  ) : null}
                </div>
                <div>
                  <h4>Banyo</h4>
                  <Counter
                    label="Banyo"
                    unit="banyo"
                    min={0}
                    value={v.bathrooms}
                    error={err("bathrooms")}
                    onChange={(n) => up({ bathrooms: n })}
                  />
                  {bathCount && bathCount !== v.bathrooms ? (
                    <p>
                      Odalar &amp; Havuz bölümünde {bathCount} banyo var.{" "}
                      <button type="button" onClick={() => up({ bathrooms: bathCount })}>
                        {bathCount} yap
                      </button>
                    </p>
                  ) : null}
                </div>
              </div>
            </section>
            <section className="rfw-sec" aria-labelledby="vf-aciklama">
              <h3 id="vf-aciklama">Açıklama</h3>
              <p className="rfw-sec-desc">
                {formLocale(defaultLocale)} tanıtım yazısı. Diğer diller SEO &amp; Bağlantı
                bölümünde.
              </p>
              <TextWriter
                facts={writerFacts}
                locales={enabledLocales}
                old={oldTexts}
                onUse={putTexts}
              />
              <RichEditor
                label="Açıklama"
                value={tr(defaultLocale)?.description ?? ""}
                error={descError}
                onChange={(html) => setTr(defaultLocale, { description: html })}
              />
            </section>
            <section className="rfw-sec" aria-labelledby="vf-tip">
              <h3 id="vf-tip">Villa tipleri</h3>
              <p className="rfw-sec-desc">
                Villa sitede bu başlıklar altında listelenir. Birden fazla seçebilirsiniz.
              </p>
              <CatalogPicker
                path="villa-types"
                label="Villa tipleri"
                selected={v.typeIds}
                onChange={(ids) => up({ typeIds: ids })}
              />
            </section>
            <section className="rfw-sec" aria-labelledby="vf-ozellik">
              <h3 id="vf-ozellik">Özellikler</h3>
              <p className="rfw-sec-desc">Villada olanları seçin, villa sayfasında gösterilir.</p>
              <CatalogPicker
                path="features"
                label="Özellikler"
                selected={v.featureIds}
                onChange={(ids) => up({ featureIds: ids })}
              />
            </section>
            <section className="rfw-sec" aria-labelledby="vf-konum">
              <h3 id="vf-konum">Konum</h3>
              <p className="rfw-sec-desc">
                Haritada villanın yerine tıklayın ya da iğneyi sürükleyin. Mesafeler buna göre
                hesaplanır.
              </p>
              <LocationField
                latitude={v.latitude}
                longitude={v.longitude}
                error={err("latitude") ?? err("longitude")}
                onChange={(lat, lng) => up({ latitude: lat, longitude: lng })}
              />
            </section>
            <section className="rfw-sec" aria-labelledby="vf-video">
              <h3 id="vf-video">Video</h3>
              <p className="rfw-sec-desc">
                YouTube'daki tanıtım videosunun bağlantısı. Yoksa boş bırakın.
              </p>
              <TextField
                label="YouTube video bağlantısı"
                placeholder="https://www.youtube.com/watch?v=…"
                value={v.videoUrl}
                error={err("videos") ?? err("videos.0")}
                hint={
                  villa.videos.length > 1
                    ? `Bu villada ${villa.videos.length} video kayıtlı; kaydettiğinizde yalnız bu bağlantı kalır.`
                    : undefined
                }
                onChange={(e) => up({ videoUrl: e.target.value })}
              />
              {videoId ? (
                <a
                  className="vid"
                  href={`https://www.youtube.com/watch?v=${videoId}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <img src={`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`} alt="" />
                  <span>
                    Videoyu aç <Icon name="external" size={16} />
                  </span>
                </a>
              ) : null}
            </section>
          </>
        ) : step === "odalar" ? (
          <>
            <section className="rfw-sec" aria-labelledby="vf-odalar">
              <h3 id="vf-odalar">Yatak odaları</h3>
              <p className="rfw-sec-desc">Her kart bir oda. İçindeki yatakları listeden seçin.</p>
              <BedroomsEditor
                rows={v.bedroomRows}
                err={err}
                onChange={(rows) => up({ bedroomRows: rows })}
              />
            </section>
            <section className="rfw-sec" aria-labelledby="vf-banyo">
              <h3 id="vf-banyo">Banyolar</h3>
              <p className="rfw-sec-desc">Her türden kaç tane olduğunu seçin.</p>
              <BathroomsEditor
                rows={v.bathroomRows}
                err={err}
                onChange={(rows) => up({ bathroomRows: rows })}
              />
            </section>
            <section className="rfw-sec" aria-labelledby="vf-havuz">
              <h3 id="vf-havuz">Havuzlar</h3>
              <p className="rfw-sec-desc">En fazla üç havuz ekleyebilirsiniz.</p>
              <PoolsEditor pools={v.pools} err={err} onChange={(pools) => up({ pools })} />
            </section>
          </>
        ) : step === "kurallar" ? (
          <>
            <section className="rfw-sec" aria-labelledby="vf-saat">
              <h3 id="vf-saat">Giriş ve çıkış saati</h3>
              <p className="rfw-sec-desc">
                Misafir villaya kaçta girer, kaçta çıkar? Boş bırakırsanız sitede yazmaz.
              </p>
              <div className="rfw-grid rfw-grid-2 rs-times">
                <TimeField
                  label="Giriş saati"
                  value={v.checkInTime}
                  error={err("checkInTime")}
                  hint={
                    villa.checkInTime
                      ? undefined
                      : "Hazır saat geldi, Kaydet'e basınca sitede görünür."
                  }
                  onChange={(t) => up({ checkInTime: t ?? "" })}
                />
                <TimeField
                  label="Çıkış saati"
                  value={v.checkOutTime}
                  error={err("checkOutTime")}
                  hint={
                    villa.checkOutTime
                      ? undefined
                      : "Hazır saat geldi, Kaydet'e basınca sitede görünür."
                  }
                  onChange={(t) => up({ checkOutTime: t ?? "" })}
                />
              </div>
              <TurnoverNote checkIn={v.checkInTime} checkOut={v.checkOutTime} />
            </section>
            <section className="rfw-sec" aria-labelledby="vf-kural">
              <h3 id="vf-kural">Ev kuralları</h3>
              <p className="rfw-sec-desc">Villa sayfasında misafire gösterilir.</p>
              <CatalogPicker
                path="house-rules"
                label="Ev kuralları"
                selected={v.ruleIds}
                onChange={(ids) => up({ ruleIds: ids })}
              />
            </section>
            <section className="rfw-sec" aria-labelledby="vf-dahil">
              <h3 id="vf-dahil">Fiyata dahil</h3>
              <p className="rfw-sec-desc">Misafirin ayrıca ödemediği hizmetler.</p>
              <CatalogPicker
                path="price-inclusions"
                label="Fiyata dahil"
                selected={v.inclusionIds}
                onChange={(ids) => up({ inclusionIds: ids })}
              />
            </section>
          </>
        ) : step === "rezervasyon" ? (
          <>
            <ReservationStep value={v} onChange={up} err={err} />
            <p className="field-hint rs-foot">
              Temizlik ücreti, depozito ve havuz ısıtma ücretini Fiyatlar sekmesinden girersiniz.
            </p>
          </>
        ) : step === "icerik" ? (
          <section className="rfw-sec">
            <div className="stack">
              <TextWriter
                facts={writerFacts}
                locales={enabledLocales}
                old={oldTexts}
                onUse={putTexts}
                onSeo={putSeo}
              />
              {enabledLocales.map((locale) => (
                <fieldset key={locale} className="lang-box" data-lang={locale}>
                  <legend>
                    <strong>{formLocale(locale)}</strong>
                    {locale === locales.data?.defaultLocale ? <span>Ana dil, zorunlu</span> : null}
                  </legend>
                  <div className="grid grid-2">
                    <TextField
                      label="Başlık"
                      value={tr(locale)?.title ?? ""}
                      error={err(`translations.${locale}.title`)}
                      onChange={(e) => setTr(locale, { title: e.target.value })}
                    />
                    <TextField
                      label="Adres (slug)"
                      hint="Boş bırakılırsa başlıktan üretilir; değişirse eski adres yönlendirilir."
                      value={tr(locale)?.slug ?? ""}
                      error={err(`translations.${locale}.slug`)}
                      onChange={(e) => setTr(locale, { slug: e.target.value })}
                    />
                    <TextField
                      label="Rozet"
                      value={tr(locale)?.badge ?? ""}
                      error={err(`translations.${locale}.badge`)}
                      onChange={(e) => setTr(locale, { badge: e.target.value })}
                    />
                    <TextField
                      label="SEO başlığı"
                      hint={`Google'da mavi başlık. ${(tr(locale)?.seoTitle ?? "").length}/60 harf; boşsa villanın adı görünür.`}
                      value={tr(locale)?.seoTitle ?? ""}
                      error={err(`translations.${locale}.seoTitle`)}
                      onChange={(e) => setTr(locale, { seoTitle: e.target.value })}
                    />
                  </div>
                  {locale === defaultLocale ? (
                    <p className="field-hint">
                      Bu dilin açıklaması &quot;Temel bilgiler&quot; adımında.
                    </p>
                  ) : (
                    <RichEditor
                      label={`${formLocale(locale)} açıklama`}
                      value={tr(locale)?.description ?? ""}
                      error={err(`translations.${locale}.description`)}
                      onChange={(html) => setTr(locale, { description: html })}
                    />
                  )}
                  <TextAreaField
                    label="SEO açıklaması"
                    hint={`Google'da başlığın altındaki yazı. ${(tr(locale)?.seoDescription ?? "").length}/160 harf; boşsa açıklamanın başı görünür.`}
                    rows={2}
                    value={tr(locale)?.seoDescription ?? ""}
                    error={err(`translations.${locale}.seoDescription`)}
                    onChange={(e) => setTr(locale, { seoDescription: e.target.value })}
                  />
                </fieldset>
              ))}
            </div>
          </section>
        ) : step === "ek" ? (
          <DistancesEditor
            rows={v.distances}
            villaId={villa.id}
            at={pointOf(v.latitude, v.longitude)}
            moved={
              Number(v.latitude) !== Number(villa.latitude) ||
              Number(v.longitude) !== Number(villa.longitude)
            }
            err={err}
            onChange={(rows) => up({ distances: rows })}
          />
        ) : (
          <section className="rfw-sec gx">
            <Switch
              label="Google'da çıksın"
              text={
                v.noindex
                  ? "Villa Google'da çıkmaz. Sitede ve gönderdiğiniz bağlantıda görünmeye devam eder."
                  : "Google'da arayanlar bu villayı yaklaşık böyle görür."
              }
              checked={!v.noindex}
              onChange={(on) => up({ noindex: !on })}
            />
            {v.noindex ? null : (
              <>
                <SeoPreview
                  title={tr(defaultLocale)?.seoTitle || tr(defaultLocale)?.title || ""}
                  description={
                    tr(defaultLocale)?.seoDescription ||
                    plainText(tr(defaultLocale)?.description ?? "").slice(0, 160)
                  }
                  path={
                    tr(defaultLocale)?.slug
                      ? sitePath(defaultLocale, "villa", tr(defaultLocale)?.slug ?? "")
                      : null
                  }
                />
                <button type="button" className="gx-edit" onClick={() => go("icerik")}>
                  <Icon name="edit" size={17} /> Google yazısını düzenle
                </button>
              </>
            )}
          </section>
        )}

        <div className="rfw-actions">
          <span className={`rfw-dirty ${dirty ? "is-dirty" : ""}`} role="status">
            {!canEdit
              ? "Düzenleme yetkiniz yok."
              : dirty
                ? "Kaydedilmemiş değişiklik var"
                : "Tüm değişiklikler kayıtlı"}
          </span>
          <div className="rfw-actions-btns">
            <Button disabled={idx === 0} onClick={() => go(VF_STEPS[idx - 1]?.id)}>
              Geri
            </Button>
            <Button
              disabled={idx === VF_STEPS.length - 1}
              onClick={() => go(VF_STEPS[idx + 1]?.id)}
            >
              İleri
            </Button>
            <Button type="submit" variant="primary" busy={busy} disabled={!canEdit}>
              Kaydet
            </Button>
          </div>
        </div>
      </div>
      {leave.status === "blocked" ? (
        <Modal
          open
          title="Kaydedilmemiş değişiklikler var"
          onClose={() => leave.reset()}
          footer={
            <>
              <Button onClick={() => leave.reset()}>Formda kal</Button>
              <Button variant="danger" onClick={() => leave.proceed()}>
                Kaydetmeden geç
              </Button>
            </>
          }
        >
          <p>Şimdi geçerseniz bu villada yazdıklarınız kaybolur. Önce Kaydet&apos;e basın.</p>
        </Modal>
      ) : null}
    </form>
  );
}

const LocationMap = lazy(() => import("./location-map.tsx"));

/**
 * Konum: "enlem, boylam" metin kutusu (yapıştırılabilir; klavyeyle kullanım) + sürükle-bırak iğneli harita.
 * İkisi aynı değeri gösterir; kutudaki geçerli değer çıkışta/Enter'da haritaya uygulanır.
 */
function LocationField({
  latitude,
  longitude,
  error,
  onChange,
}: {
  latitude: string | null;
  longitude: string | null;
  error: string | undefined;
  onChange: (lat: string | null, lng: string | null) => void;
}) {
  const me = useMe();
  const point = pointOf(latitude, longitude);
  const show = (p: LatLng | null) => (p ? `${fmtCoord(p.lat)}, ${fmtCoord(p.lng)}` : "");
  const [text, setText] = useState(() => show(point));
  const [bad, setBad] = useState(false);
  useEffect(() => setText(show(pointOf(latitude, longitude))), [latitude, longitude]);
  const commit = () => {
    if (text.trim() === "") {
      setBad(false);
      return onChange(null, null);
    }
    const p = parseLatLng(text);
    if (!p) return setBad(true);
    setBad(false);
    onChange(fmtCoord(p.lat), fmtCoord(p.lng));
  };
  return (
    <div className="stack">
      <TextField
        label="Google Haritalar'dan kopyaladığınız konum"
        placeholder="36.267460, 29.400911"
        inputMode="decimal"
        value={text}
        error={bad ? "Enlem ve boylamı virgülle yazın (ör. 36.267460, 29.400911)." : error}
        hint="Google Haritalar'da yere sağ tıklayıp en üstteki sayılara basın, buraya yapıştırın."
        onChange={(e) => {
          setText(e.target.value);
          setBad(false);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
        }}
      />
      <Suspense fallback={<div className="loc-map loc-map-loading">Harita yükleniyor…</div>}>
        <LocationMap
          value={point}
          satelliteKey={me.data?.mapSatelliteKey ?? null}
          onChange={(p) => onChange(fmtCoord(p.lat), fmtCoord(p.lng))}
        />
      </Suspense>
    </div>
  );
}

function VfStepIcon({ id }: { id: VfStep }) {
  const p = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.7,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  return (
    <svg viewBox="0 0 20 20" width="18" height="18">
      {id === "temel" ? (
        <path d="M3.5 9 10 3.5 16.5 9v7a1 1 0 0 1-1 1h-3.5v-4.5h-4V17H4.5a1 1 0 0 1-1-1Z" {...p} />
      ) : id === "kurallar" ? (
        <>
          <rect x="4.5" y="3.5" width="11" height="14" rx="1.5" {...p} />
          <path d="M7.5 8h5M7.5 11h5M7.5 14h3" {...p} />
        </>
      ) : id === "rezervasyon" ? (
        <>
          <circle cx="10" cy="10" r="7.5" {...p} />
          <path
            d="M12.3 7.4c-.4-.8-1.3-1.2-2.3-1.2-1.3 0-2.3.7-2.3 1.8 0 2.4 4.7 1.3 4.7 3.9 0 1.1-1.1 1.9-2.4 1.9-1.1 0-2.1-.5-2.5-1.3M10 4.8v1.4M10 13.8v1.4"
            {...p}
          />
        </>
      ) : id === "icerik" ? (
        <path
          d="M5 3.5h7l3 3V16a.5.5 0 0 1-.5.5h-9.5A.5.5 0 0 1 4.5 16V4a.5.5 0 0 1 .5-.5ZM7.5 9h5M7.5 12h5"
          {...p}
        />
      ) : id === "odalar" ? (
        <path
          d="M2.5 15.5V5M2.5 12h15M17.5 15.5V10a2 2 0 0 0-2-2H9v4M5.8 10.2a1.4 1.4 0 1 0 0-.01"
          {...p}
        />
      ) : id === "ek" ? (
        <path
          d="M10 17s-5-4.6-5-8.5a5 5 0 0 1 10 0C15 12.4 10 17 10 17ZM10 10.2a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4Z"
          {...p}
        />
      ) : (
        <>
          <circle cx="10" cy="10" r="7.5" {...p} />
          <path d="M10 9v5M10 6.3v.1" {...p} />
        </>
      )}
    </svg>
  );
}

/** Biçimli metin → düz yazı (önizleme için). */
const plainText = (html: string) =>
  (
    new DOMParser().parseFromString(html.replace(/<\/(p|h\d|li)>/g, " $&"), "text/html").body
      .textContent ?? ""
  )
    .replace(/\s+/g, " ")
    .trim();

function CatalogPicker({
  path,
  label,
  selected,
  onChange,
}: {
  path: CatalogPath;
  label: string;
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const can = useCan();
  const q = useCatalog(path, can("catalog.view"));
  const [term, setTerm] = useState("");
  const items = q.data ?? [];
  const key = searchKey(term);
  const shown = items.filter((i) => i.translations.some((t) => searchKey(t.name).includes(key)));
  // Toplu seçim yalnız görünenleri etkiler: arama yazılıysa bulunanlar, değilse listenin tamamı.
  const visible = key ? shown : items;
  const allOn = visible.length > 0 && visible.every((i) => selected.includes(i.id));
  const toggleAll = () => {
    const ids = visible.map((i) => i.id);
    onChange(
      allOn ? selected.filter((x) => !ids.includes(x)) : [...new Set([...selected, ...ids])],
    );
  };
  return (
    <fieldset className="picker">
      <legend>{label}</legend>
      {q.isPending ? (
        <span className="muted">Yükleniyor…</span>
      ) : q.isError ? (
        <span className="muted">Liste alınamadı.</span>
      ) : (q.data ?? []).length === 0 ? (
        <span className="muted">Kayıt yok.</span>
      ) : (
        <>
          <div className="picker-all">
            {items.length > SEARCH_FROM ? (
              <input
                type="search"
                className="picker-search"
                aria-label={`${label} içinde ara`}
                placeholder="Yazarak arayın"
                value={term}
                onChange={(e) => (e.stopPropagation(), setTerm(e.target.value))}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.preventDefault(); // formu kaydetmesin
                }}
              />
            ) : null}
            <Button
              size="sm"
              disabled={visible.length === 0}
              aria-label={`${label}: ${allOn ? "Seçimi kaldır" : key ? "Bulunanları seç" : "Tümünü seç"}`}
              onClick={toggleAll}
            >
              {allOn ? "Seçimi kaldır" : key ? "Bulunanları seç" : "Tümünü seç"}
            </Button>
            <span className="muted" aria-live="polite">
              {items.filter((i) => selected.includes(i.id)).length} / {items.length} seçili
            </span>
          </div>
          <div className="picker-options">
            {visible.map((i) => (
              <Checkbox
                key={i.id}
                label={nameOf(i.translations)}
                checked={selected.includes(i.id)}
                onChange={(on) =>
                  onChange(on ? [...selected, i.id] : selected.filter((x) => x !== i.id))
                }
              />
            ))}
            {key && shown.length === 0 ? (
              <span className="muted">“{term.trim()}” bulunamadı.</span>
            ) : null}
          </div>
        </>
      )}
    </fieldset>
  );
}
