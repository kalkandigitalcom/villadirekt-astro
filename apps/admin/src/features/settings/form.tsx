import {
  DEFAULT_FEATURE_ICON_STYLE,
  FEATURE_ICONS,
  SOCIAL_KEYS,
  SOCIAL_PLATFORMS,
  type SocialPlatform,
} from "@villa/contracts";
import { sitePath } from "@villa/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Icon } from "../../components/icon.tsx";
import { QueryView } from "../../components/states.tsx";
import { Field, SelectField, TextAreaField, TextField } from "../../components/ui.tsx";
import { ApiError, get, patch, put } from "../../lib/api.ts";
import { useCan, useMe } from "../../lib/auth.ts";
import { formatDateTime } from "../../lib/format.ts";
import { useAction } from "../../lib/mutation.ts";
import { READY, readyOf, type Ready } from "../content/menu-dialog.tsx";
import { formLocale } from "../inquiries.tsx";
import { useLocales } from "../villas/hooks.ts";
import { useSiteImages } from "./images.tsx";
import { Box, Conflict, LeaveGuard, SaveBar, Switch } from "./shared.tsx";

/** Tek kayıtta tutulan ayarların ekrandaki bölümleri: aralarında gezerken yazılanlar durur, birlikte kaydedilir. */
export const FORM_PARTS = ["genel", "kurallar", "yazilar", "gorunum", "diller"] as const;
export type FormPart = (typeof FORM_PARTS)[number];
export const isFormPart = (t: string | undefined): t is FormPart =>
  (FORM_PARTS as readonly string[]).includes(t ?? "genel");

type Currency = "TRY" | "EUR" | "USD" | "GBP";
interface Settings {
  updatedAt: string;
  siteName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  contactAddress: string | null;
  instagramUsername: string | null;
  socialLinks?: Partial<Record<SocialPlatform, string | null>>;
  mailFromAddress: string | null;
  mailFromName: string | null;
  defaultLocale: string;
  defaultCurrency: Currency;
  multilingualEnabled: boolean;
  prepaymentPercent: number;
  maxStayNights: number;
  orphanGapRuleEnabled: boolean;
  heroEnabled: boolean;
  heroPrimaryCtaHref: string | null;
  heroSecondaryCtaHref: string | null;
  watermarkEnabled: boolean;
  watermarkOpacity: number | null;
  watermarkPosition: string | null;
  watermarkSizePercent: number | null;
  featureIconColor: string | null;
  featureIconSize: number | null;
  translations: Record<string, string | null>[];
  privacyPageId: string | null;
  termsPageId: string | null;
}

const TEXT_KEYS = [
  "heroTitle",
  "heroSubtitle",
  "heroBadgeText",
  "heroPrimaryCtaText",
  "heroSecondaryCtaText",
  "footerCopyright",
  "businessHours",
  "defaultMetaTitle",
  "defaultMetaDescription",
  "allVillasTitle",
  "allVillasIntro",
  "allVillasMetaTitle",
  "allVillasMetaDescription",
] as const;
type TextKey = (typeof TEXT_KEYS)[number];

/** Hatalı alan hangi bölümdeyse kayıttan sonra o bölüm açılır. */
const PART_OF: Record<string, FormPart> = {
  prepaymentPercent: "kurallar",
  maxStayNights: "kurallar",
  defaultCurrency: "kurallar",
  privacyPageId: "kurallar",
  termsPageId: "kurallar",
  heroPrimaryCtaHref: "yazilar",
  heroSecondaryCtaHref: "yazilar",
  translations: "yazilar",
  watermarkPosition: "gorunum",
  watermarkSizePercent: "gorunum",
  watermarkOpacity: "gorunum",
  featureIconColor: "gorunum",
  featureIconSize: "gorunum",
  defaultLocale: "diller",
};

interface PartProps {
  f: Form;
  up: (p: Partial<Form>) => void;
  ro: boolean;
  err: (k: string) => string | undefined;
}
type Form = Settings & { prepayment: string };

export function SettingsTab({ part, onPart }: { part: FormPart; onPart: (p: FormPart) => void }) {
  const q = useQuery({ queryKey: ["settings"], queryFn: () => get<Settings>("/settings") });
  return (
    <QueryView query={q}>
      {(s) => (
        <SettingsForm
          key={s.updatedAt}
          s={s}
          part={part}
          onPart={onPart}
          onReload={() => void q.refetch()}
        />
      )}
    </QueryView>
  );
}

function SettingsForm({
  s,
  part,
  onPart,
  onReload,
}: {
  s: Settings;
  part: FormPart;
  onPart: (p: FormPart) => void;
  onReload: () => void;
}) {
  const can = useCan();
  const qc = useQueryClient();
  const start = useMemo<Form>(() => ({ ...s, prepayment: String(s.prepaymentPercent) }), [s]);
  const [f, setF] = useState(start);
  const [saved, setSaved] = useState(false);
  const up = (p: Partial<Form>) => {
    setSaved(false);
    setF((x) => ({ ...x, ...p }));
  };
  const ro = !can("settings.update");
  const dirty = !ro && !saved && JSON.stringify(f) !== JSON.stringify(start);
  const save = useAction(
    () =>
      put<Settings>("/settings", {
        expectedUpdatedAt: s.updatedAt,
        siteName: f.siteName || null,
        contactEmail: f.contactEmail || null,
        contactPhone: f.contactPhone || null,
        contactAddress: f.contactAddress || null,
        instagramUsername: f.instagramUsername?.trim() || null,
        socialLinks: Object.fromEntries(SOCIAL_KEYS.map((k) => [k, f.socialLinks?.[k] || null])),
        mailFromAddress: f.mailFromAddress || null,
        mailFromName: f.mailFromName || null,
        defaultLocale: f.defaultLocale,
        defaultCurrency: f.defaultCurrency,
        multilingualEnabled: f.multilingualEnabled,
        prepaymentPercent: Number(f.prepayment.replace(",", ".")),
        maxStayNights: Number(f.maxStayNights),
        orphanGapRuleEnabled: f.orphanGapRuleEnabled,
        heroEnabled: f.heroEnabled,
        heroPrimaryCtaHref: f.heroPrimaryCtaHref || null,
        heroSecondaryCtaHref: f.heroSecondaryCtaHref || null,
        watermarkEnabled: f.watermarkEnabled,
        watermarkOpacity: f.watermarkOpacity,
        watermarkPosition: f.watermarkPosition,
        watermarkSizePercent: f.watermarkSizePercent,
        featureIconColor: f.featureIconColor || null,
        featureIconSize: f.featureIconSize,
        privacyPageId: f.privacyPageId || null,
        termsPageId: f.termsPageId || null,
        translations: f.translations
          .filter((t) => TEXT_KEYS.some((k) => t[k]))
          .map((t) => ({
            locale: t["locale"],
            ...Object.fromEntries(TEXT_KEYS.map((k) => [k, t[k]])),
          })),
      }),
    {
      success: "Ayarlar kaydedildi.",
      onSuccess: (r) => {
        setSaved(true);
        qc.setQueryData(["settings"], r);
        void qc.invalidateQueries({ queryKey: ["locales"] });
      },
    },
  );
  const conflict = save.error instanceof ApiError && save.error.isConflict;
  // İlk hatalı alan başka bölümdeyse orası açılır; alana kaydırmayı useAction yapar.
  useEffect(() => {
    const parts = save.issues.map((i) => PART_OF[i.path.split(".")[0] ?? ""] ?? "genel");
    const first = parts[0];
    if (first && !parts.includes(part)) onPart(first);
    // Yalnız yeni bir hata gelince; kullanıcı sonra istediği bölüme geçebilir.
  }, [save.error]);
  const p: PartProps = { f, up, ro, err: (k) => save.fieldErrors[k] };
  return (
    <form
      className="st-form"
      noValidate
      onSubmit={(e: FormEvent) => (e.preventDefault(), save.mutate(undefined))}
    >
      <LeaveGuard dirty={dirty} stays={isFormPart} />
      {conflict ? (
        <Conflict
          message={save.error?.message ?? ""}
          onReload={() => (setSaved(true), save.reset(), onReload())}
        />
      ) : null}
      {part === "genel" ? <ContactPart {...p} /> : null}
      {part === "kurallar" ? <RulesPart {...p} /> : null}
      {part === "yazilar" ? <TextsPart {...p} /> : null}
      {part === "gorunum" ? <LookPart {...p} /> : null}
      {part === "diller" ? <LanguagesPart {...p} /> : null}
      {dirty ? (
        <SaveBar dirty busy={save.isPending} onUndo={() => (save.reset(), setF(start))} />
      ) : (
        <p className="st-last">Son kayıt: {formatDateTime(s.updatedAt)}</p>
      )}
    </form>
  );
}

/* ───────── Site bilgileri ───────── */

function ContactPart({ f, up, ro, err }: PartProps) {
  const from = f.mailFromAddress?.trim();
  return (
    <>
      <Box
        icon="phone"
        title="İletişim bilgileri"
        text="Sitenin altında, iletişim sayfasında ve misafire giden e-postalarda görünür."
      >
        <div className="st-fields">
          <TextField
            label="Site adı"
            value={f.siteName ?? ""}
            disabled={ro}
            error={err("siteName")}
            onChange={(e) => up({ siteName: e.target.value })}
          />
          <TextField
            label="Telefon"
            type="tel"
            placeholder="+90 …"
            value={f.contactPhone ?? ""}
            disabled={ro}
            error={err("contactPhone")}
            onChange={(e) => up({ contactPhone: e.target.value })}
          />
          <TextField
            label="E-posta"
            type="email"
            value={f.contactEmail ?? ""}
            disabled={ro}
            error={err("contactEmail")}
            onChange={(e) => up({ contactEmail: e.target.value })}
          />
          <TextField
            label="Adres"
            value={f.contactAddress ?? ""}
            disabled={ro}
            error={err("contactAddress")}
            onChange={(e) => up({ contactAddress: e.target.value })}
          />
        </div>
      </Box>
      <Box
        icon="link"
        title="Sosyal medya"
        text="Kullanıcı adını ya da profil bağlantısını yazın. Boş bıraktıklarınız sitede görünmez."
      >
        <div className="st-fields">
          <TextField
            label="Instagram"
            hint="Ana sayfadaki takip kutusunda da çıkar."
            placeholder="ör. villadirekt"
            autoCapitalize="none"
            value={f.instagramUsername ?? ""}
            disabled={ro}
            error={err("instagramUsername")}
            onChange={(e) => up({ instagramUsername: e.target.value })}
          />
          {SOCIAL_KEYS.map((k) => (
            <TextField
              key={k}
              label={k === "x" ? "X (Twitter)" : SOCIAL_PLATFORMS[k].name}
              placeholder={SOCIAL_PLATFORMS[k].base.replace("https://", "") + "…"}
              autoCapitalize="none"
              value={f.socialLinks?.[k] ?? ""}
              disabled={ro}
              error={err(`socialLinks.${k}`)}
              onChange={(e) => up({ socialLinks: { ...f.socialLinks, [k]: e.target.value } })}
            />
          ))}
        </div>
      </Box>
      <Box
        icon="mail"
        title="Misafire giden e-postalar"
        text="Rezervasyon ve ödeme e-postaları misafire bu adla gider."
      >
        <div className="st-fields">
          <TextField
            label="Gönderen adı"
            placeholder={f.siteName ?? ""}
            value={f.mailFromName ?? ""}
            disabled={ro}
            error={err("mailFromName")}
            onChange={(e) => up({ mailFromName: e.target.value })}
          />
          <TextField
            label="Gönderen e-posta"
            type="email"
            hint="Sitenizin adıyla biten bir adres olmalı. Gmail veya Hotmail adresi çalışmaz."
            value={f.mailFromAddress ?? ""}
            disabled={ro}
            error={err("mailFromAddress")}
            onChange={(e) => up({ mailFromAddress: e.target.value })}
          />
        </div>
        {from ? (
          <p className="st-mail">
            <span aria-hidden>{(f.mailFromName || f.siteName || from).slice(0, 1)}</span>
            <span>
              <b>{f.mailFromName || f.siteName || from}</b>
              <small>{from}</small>
            </span>
            <em>Misafirin gelen kutusunda böyle görünür</em>
          </p>
        ) : null}
      </Box>
    </>
  );
}

/* ───────── Rezervasyon kuralları ───────── */

const CURRENCIES: [Currency, string, string][] = [
  ["EUR", "€", "Euro"],
  ["TRY", "₺", "Türk lirası"],
  ["USD", "$", "Dolar"],
  ["GBP", "£", "Sterlin"],
];

function RulesPart({ f, up, ro, err }: PartProps) {
  const pct = Number(f.prepayment.replace(",", "."));
  const ok = pct > 0 && pct <= 100;
  const now = Math.round(10 * pct);
  const money = (n: number) => `${n.toLocaleString("tr-TR")} €`;
  return (
    <>
      <Box icon="card" title="Ön ödeme" text="Misafir rezervasyonu onaylamak için ne kadar öder?">
        <div className="st-pay">
          <TextField
            label="Ön ödeme oranı (%)"
            inputMode="decimal"
            value={f.prepayment}
            disabled={ro}
            error={err("prepaymentPercent")}
            onChange={(e) => up({ prepayment: e.target.value })}
          />
          {ok ? (
            <div className="st-split" aria-label="Örnek hesap">
              <div style={{ flexGrow: Math.max(pct, 24) }}>
                <b>{money(now)}</b>
                <small>şimdi</small>
              </div>
              {pct < 100 ? (
                <div style={{ flexGrow: Math.max(100 - pct, 24) }}>
                  <b>{money(1000 - now)}</b>
                  <small>sonra</small>
                </div>
              ) : null}
              <p>1.000 € tutan bir rezervasyonda</p>
            </div>
          ) : null}
        </div>
      </Box>
      <Box icon="calendar" title="Konaklama süresi">
        <div className="st-fields">
          <TextField
            label="En uzun konaklama (gece)"
            type="number"
            min={1}
            max={365}
            value={f.maxStayNights}
            disabled={ro}
            error={err("maxStayNights")}
            hint="Misafir bundan uzun tarih seçemez."
            onChange={(e) => up({ maxStayNights: Number(e.target.value) })}
          />
        </div>
        <Switch
          label="Arada satılamayan kısa boşluk bırakma"
          text="En az 5 gece kiralanan bir villada iki rezervasyon arasında 2 gece boş kalacaksa o tarihler seçilemez."
          checked={f.orphanGapRuleEnabled}
          disabled={ro}
          onChange={(v) => up({ orphanGapRuleEnabled: v })}
        />
      </Box>
      <Box
        icon="tag"
        title="Sitede görünen para birimi"
        text="Fiyatlar panelde TL kayıtlıdır; sitede seçtiğiniz birime güncel kurla çevrilir."
      >
        <div className="st-pick" role="group" aria-label="Sitede görünen para birimi">
          {CURRENCIES.map(([c, sign, name]) => (
            <button
              key={c}
              type="button"
              aria-pressed={f.defaultCurrency === c}
              disabled={ro}
              onClick={() => up({ defaultCurrency: c })}
            >
              <b aria-hidden>{sign}</b>
              {name}
            </button>
          ))}
        </div>
        {err("defaultCurrency") ? (
          <p className="field-msg" role="alert">
            {err("defaultCurrency")}
          </p>
        ) : null}
      </Box>
      <Box
        icon="page"
        title="Misafirin onayladığı metinler"
        text="Rezervasyon formu bu iki sayfaya bağlantı verir, misafir onaylamadan talep gönderemez."
      >
        <LegalFields f={f} up={up} ro={ro} err={err} />
      </Box>
    </>
  );
}

interface PageOption {
  id: string;
  title: string | null;
  titleTr?: string | null;
  isActive: boolean;
}
export const useLegalPages = () =>
  useQuery({
    queryKey: ["pages", "legal-options"],
    queryFn: () => get<{ items: PageOption[] }>("/pages?limit=100&sort=title_asc"),
    enabled: useCan()("content.view"),
  });
export const pageOption = (p: PageOption) => ({
  value: p.id,
  label: `${p.titleTr ?? p.title ?? "(başlıksız)"}${p.isActive ? "" : " (taslak, yayında değil)"}`,
});

function LegalFields({ f, up, ro, err }: PartProps) {
  const can = useCan();
  const pages = useLegalPages();
  if (!can("content.view"))
    return <p className="muted">Sayfa seçimi için içerik görüntüleme izni gerekir.</p>;
  const items = pages.data?.items ?? [];
  const live = (id: string | null) => items.some((p) => p.id === id && p.isActive);
  const options = [{ value: "", label: "Seçilmedi" }, ...items.map(pageOption)];
  const closed = pages.isSuccess && !(live(f.privacyPageId) && live(f.termsPageId));
  return (
    <>
      {closed ? (
        <p className="alert alert-warning" role="status">
          <b>Sitede rezervasyon talebi alınmıyor.</b> İki sayfa da seçili ve yayında olunca form
          kendiliğinden açılır.
        </p>
      ) : null}
      <div className="st-fields">
        <SelectField
          label="Gizlilik (KVKK) sayfası"
          value={f.privacyPageId ?? ""}
          disabled={ro || pages.isPending}
          error={err("privacyPageId")}
          onChange={(e) => up({ privacyPageId: e.target.value || null })}
          options={options}
        />
        <SelectField
          label="Kiralama koşulları sayfası"
          value={f.termsPageId ?? ""}
          disabled={ro || pages.isPending}
          error={err("termsPageId")}
          onChange={(e) => up({ termsPageId: e.target.value || null })}
          options={options}
        />
      </div>
      <p className="st-note">
        Metinleri <Link to="/icerik/sayfalar">Sayfalar</Link> bölümünde yazıp yayınlayın.
      </p>
    </>
  );
}

/* ───────── Site yazıları ───────── */

function useSiteLocales() {
  const q = useLocales();
  const items = q.data?.items ?? [];
  const def = q.data?.defaultLocale;
  return items
    .filter((l) => l.isEnabled)
    .map((l) => l.code)
    .sort((a, b) => Number(b === def) - Number(a === def));
}

function TextsPart({ f, up, ro, err }: PartProps) {
  const locales = useSiteLocales();
  const images = useSiteImages();
  const host =
    useMe()
      .data?.siteUrl?.replace(/^https?:\/\//, "")
      .replace(/\/$/, "") ?? "";
  const [picked, setPicked] = useState<string | null>(null);
  const bad = (l: string) => TEXT_KEYS.some((k) => err(`translations.${l}.${k}`));
  // Hatalı dil kendiliğinden açılır; kullanıcı dil seçince onun seçimi geçerlidir.
  const broken = locales.find(bad);
  const [seen, setSeen] = useState<string | undefined>();
  if (broken !== seen) {
    setSeen(broken);
    if (broken) setPicked(broken);
  }
  const l = picked && locales.includes(picked) ? picked : locales[0];
  if (!l) return null;
  const tr = f.translations.find((t) => t["locale"] === l) ?? { locale: l };
  const v = (k: TextKey) => tr[k] ?? "";
  const set = (k: TextKey, value: string) =>
    up({
      translations: [
        ...f.translations.filter((t) => t["locale"] !== l),
        { ...tr, [k]: value || null },
      ],
    });
  const text = (k: TextKey, label: string, more: { hint?: string; max?: number } = {}) => (
    <div className="counted" key={`${l}-${k}`}>
      <TextField
        label={label}
        value={v(k)}
        hint={more.hint}
        disabled={ro}
        error={err(`translations.${l}.${k}`)}
        onChange={(e) => set(k, e.target.value)}
      />
      {more.max ? (
        <span className={`char-count ${v(k).length > more.max ? "is-over" : ""}`} aria-hidden>
          {v(k).length}/{more.max}
        </span>
      ) : null}
    </div>
  );
  const hero = images.data?.heroBackground?.url;
  return (
    <>
      {locales.length > 1 ? (
        <div className="lt" role="tablist" aria-label="Dil">
          {locales.map((c) => (
            <button
              key={c}
              type="button"
              role="tab"
              aria-selected={c === l}
              onClick={() => setPicked(c)}
            >
              <b>{c.toUpperCase()}</b> {formLocale(c)}
              {bad(c) ? (
                <Icon name="alert" size={15} className="icon-warn" label="hata var" />
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
      <Box
        icon="home"
        title="Ana sayfanın girişi"
        text="Siteyi açan misafirin ilk gördüğü büyük fotoğraf ve yazılar."
      >
        <Switch
          label="Ana sayfada göster"
          checked={f.heroEnabled}
          disabled={ro}
          onChange={(x) => up({ heroEnabled: x })}
        />
        <div
          className={`st-hero ${hero ? "has-photo" : ""} ${f.heroEnabled ? "" : "is-off"}`}
          aria-label="Önizleme"
          role="img"
        >
          {hero ? <img src={hero} alt="" /> : null}
          <div>
            {v("heroBadgeText") ? <small>{v("heroBadgeText")}</small> : null}
            <strong>{v("heroTitle") || f.siteName || "Başlık"}</strong>
            {v("heroSubtitle") ? <p>{v("heroSubtitle")}</p> : null}
            <span>
              {v("heroPrimaryCtaText") && f.heroPrimaryCtaHref ? (
                <b>{v("heroPrimaryCtaText")}</b>
              ) : null}
              {v("heroSecondaryCtaText") && f.heroSecondaryCtaHref ? (
                <i>{v("heroSecondaryCtaText")}</i>
              ) : null}
            </span>
          </div>
        </div>
        <p className="st-note">
          Fotoğrafı{" "}
          <Link to="/ayarlar" search={{ tab: "gorseller" }}>
            Görseller
          </Link>{" "}
          bölümünden değiştirirsiniz.
        </p>
        <div className="st-fields">
          {text("heroTitle", "Büyük başlık")}
          {text("heroBadgeText", "Başlığın üstündeki küçük yazı")}
        </div>
        {text("heroSubtitle", "Başlığın altındaki yazı")}
        <div className="st-fields">
          {text("heroPrimaryCtaText", "1. düğmenin yazısı")}
          <TargetField
            n={1}
            value={f.heroPrimaryCtaHref}
            disabled={ro}
            error={err("heroPrimaryCtaHref")}
            onChange={(x) => up({ heroPrimaryCtaHref: x })}
          />
          {text("heroSecondaryCtaText", "2. düğmenin yazısı")}
          <TargetField
            n={2}
            value={f.heroSecondaryCtaHref}
            disabled={ro}
            error={err("heroSecondaryCtaHref")}
            onChange={(x) => up({ heroSecondaryCtaHref: x })}
          />
        </div>
        <p className="st-note">Yazısı veya gideceği yer boş olan düğme sitede görünmez.</p>
      </Box>
      <Box icon="heading" title="Sitenin altı ve çalışma saatleri">
        <div className="st-fields">
          {text("businessHours", "Çalışma saatleri", {
            hint: "İletişim sayfasında ve sitenin altında görünür.",
          })}
          {text("footerCopyright", "Sitenin en altındaki yazı", {
            hint: "Boş bırakırsanız yıl ve site adı kendiliğinden yazılır.",
          })}
        </div>
      </Box>
      <Box
        icon="globe"
        title="Google’da görünüm"
        text="Google’da çıkan başlık ve açıklama. Kendi yazısı olmayan sayfalarda da bunlar kullanılır."
      >
        <Google
          url={host}
          title={v("defaultMetaTitle") || f.siteName || ""}
          text={v("defaultMetaDescription")}
        />
        {text("defaultMetaTitle", "Google başlığı", { max: 70 })}
        {text("defaultMetaDescription", "Google açıklaması", { max: 170 })}
      </Box>
      <Box
        icon="image"
        title="Bütün villalar sayfası"
        text="Boş bırakırsanız sitenin hazır başlığı kullanılır."
      >
        {text("allVillasTitle", "Sayfa başlığı")}
        <TextAreaField
          key={l}
          label="Villa listesinin altındaki yazı"
          rows={6}
          hint="Yeni paragraf için bir satır boş bırakın."
          value={v("allVillasIntro")}
          disabled={ro}
          error={err(`translations.${l}.allVillasIntro`)}
          onChange={(e) => set("allVillasIntro", e.target.value)}
        />
        <Google
          url={`${host}${sitePath(l, "all_villas")}`}
          title={v("allVillasMetaTitle") || v("allVillasTitle")}
          text={v("allVillasMetaDescription")}
        />
        {text("allVillasMetaTitle", "Bu sayfanın Google başlığı", { max: 70 })}
        {text("allVillasMetaDescription", "Bu sayfanın Google açıklaması", { max: 170 })}
      </Box>
    </>
  );
}

function Google({ url, title, text }: { url: string; title: string; text: string }) {
  return (
    <div className="seo-preview" role="img" aria-label="Arama sonucu önizlemesi">
      <span className="seo-url">{url}</span>
      <span className="seo-title">{title || "Hazır başlık kullanılır"}</span>
      <span className="seo-desc">{text || "Açıklama yazılmadı, Google sayfadan kendi seçer."}</span>
    </div>
  );
}

const readyPath = (k: Ready) => sitePath("tr", k).replace(/^\/tr/, "") || "/";

/** Düğmenin gideceği yer: hazır ekranlardan seçilir ya da adres yazılır. */
function TargetField({
  n,
  value,
  disabled,
  error,
  onChange,
}: {
  n: number;
  value: string | null;
  disabled: boolean;
  error: string | undefined;
  onChange: (v: string | null) => void;
}) {
  const ready = readyOf({ sourceType: "custom", href: value });
  const [custom, setCustom] = useState(Boolean(value) && !ready);
  const other = custom || (Boolean(value) && !ready);
  return (
    <div className="st-target">
      <SelectField
        label={`${n}. düğme nereye gitsin?`}
        value={other ? "other" : (ready ?? "")}
        disabled={disabled}
        error={other ? undefined : error}
        onChange={(e) => {
          const x = e.target.value;
          setCustom(x === "other");
          if (x === "other") onChange(ready ? null : value);
          else onChange(x ? readyPath(x as Ready) : null);
        }}
        options={[
          { value: "", label: "Düğme yok" },
          ...READY.map(([k, names]) => ({ value: k, label: names.tr })),
          { value: "other", label: "Başka bir adres" },
        ]}
      />
      {other ? (
        <TextField
          label={`${n}. düğmenin adresi`}
          placeholder="https://…"
          value={value ?? ""}
          disabled={disabled}
          error={error}
          onChange={(e) => onChange(e.target.value || null)}
        />
      ) : null}
    </div>
  );
}

/* ───────── Görünüm ───────── */

const CORNERS = [
  ["top-left", "Sol üst"],
  ["top-right", "Sağ üst"],
  ["center", "Orta"],
  ["bottom-left", "Sol alt"],
  ["bottom-right", "Sağ alt"],
] as const;

function LookPart({ f, up, ro, err }: PartProps) {
  const images = useSiteImages();
  const logo = images.data?.watermarkLogo?.url;
  const photo = images.data?.heroBackground?.url;
  // Boş değerler sunucudaki hazır değerlerle aynı gösterilir.
  const at = f.watermarkPosition ?? "bottom-right";
  const size = f.watermarkSizePercent ?? 15;
  const strength = Math.round((f.watermarkOpacity ?? 0.5) * 100);
  const color = f.featureIconColor ?? DEFAULT_FEATURE_ICON_STYLE.color;
  const px = f.featureIconSize ?? DEFAULT_FEATURE_ICON_STYLE.size;
  return (
    <>
      <Box
        icon="image"
        title="Fotoğraflara logo (filigran)"
        text="Villa fotoğraflarının üstüne logonuz işlenir, başka siteler kopyalayınca belli olur."
      >
        <Switch
          label="Yeni fotoğraflara logo ekle"
          text="Yalnız bundan sonra yüklenen fotoğraflara işlenir, eskiler değişmez."
          checked={f.watermarkEnabled}
          disabled={ro}
          onChange={(v) => up({ watermarkEnabled: v })}
        />
        {f.watermarkEnabled && images.isSuccess && !logo ? (
          <p className="alert alert-warning" role="status">
            Filigran logosu yüklenmemiş, bu yüzden villaya yeni fotoğraf eklenemez.{" "}
            <Link to="/ayarlar" search={{ tab: "logo" }}>
              Logoyu yükleyin
            </Link>{" "}
            ya da bunu kapatın.
          </p>
        ) : null}
        <div className={`st-wm ${f.watermarkEnabled ? "" : "is-off"}`}>
          <div className="st-photo" role="img" aria-label="Önizleme">
            {photo ? <img src={photo} alt="" className="is-photo" /> : null}
            {logo ? (
              <img
                src={logo}
                alt=""
                className={`is-mark at-${at}`}
                style={{ width: `${size}%`, opacity: strength / 100 }}
              />
            ) : (
              <span
                className={`is-mark at-${at}`}
                style={{ width: `${size}%`, opacity: strength / 100 }}
              >
                LOGO
              </span>
            )}
          </div>
          <div className="st-wm-set">
            <div>
              <span className="field-label">Yeri</span>
              <div className="st-corners" role="group" aria-label="Filigranın yeri">
                {CORNERS.map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    className={`at-${k}`}
                    aria-label={label}
                    title={label}
                    aria-pressed={at === k}
                    disabled={ro}
                    onClick={() => up({ watermarkPosition: k })}
                  />
                ))}
              </div>
            </div>
            <Slider
              label="Boyutu"
              min={5}
              max={50}
              value={size}
              show={`%${size}`}
              disabled={ro}
              error={err("watermarkSizePercent")}
              onChange={(v) => up({ watermarkSizePercent: v })}
            />
            <Slider
              label="Belirginliği"
              min={5}
              max={100}
              step={5}
              value={strength}
              show={`%${strength}`}
              disabled={ro}
              error={err("watermarkOpacity")}
              onChange={(v) => up({ watermarkOpacity: v / 100 })}
            />
          </div>
        </div>
      </Box>
      <Box
        icon="star"
        title="Villa sayfasındaki simgeler"
        text="Özellikler, fiyata dahil olanlar, kurallar ve mesafelerin yanındaki simgeler."
      >
        <div className="icon-style-preview" aria-label="Önizleme" role="img">
          {(["waves-ladder", "waves-horizontal", "flame", "wifi", "air-vent"] as const).map((k) => (
            <span key={k}>
              <svg
                width={px}
                height={px}
                viewBox="0 0 24 24"
                fill="none"
                stroke={/^#[0-9a-f]{6}$/i.test(color) ? color : DEFAULT_FEATURE_ICON_STYLE.color}
                strokeWidth={1.75}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
                dangerouslySetInnerHTML={{ __html: FEATURE_ICONS[k].svg }}
              />
              {FEATURE_ICONS[k].label}
            </span>
          ))}
        </div>
        <div className="st-fields">
          <Field label="Rengi" error={err("featureIconColor")}>
            {(p) => (
              <span className="color-input">
                <input
                  {...p}
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.test(color) ? color : DEFAULT_FEATURE_ICON_STYLE.color}
                  disabled={ro}
                  onChange={(e) => up({ featureIconColor: e.target.value })}
                />
                {f.featureIconColor && !ro ? (
                  <button
                    type="button"
                    className="st-reset"
                    onClick={() => up({ featureIconColor: null })}
                  >
                    Hazır renge dön
                  </button>
                ) : null}
              </span>
            )}
          </Field>
          <Slider
            label="Büyüklüğü"
            min={16}
            max={48}
            value={px}
            show={`${px}`}
            disabled={ro}
            error={err("featureIconSize")}
            onChange={(v) => up({ featureIconSize: v })}
          />
        </div>
      </Box>
    </>
  );
}

function Slider({
  label,
  show,
  error,
  onChange,
  ...range
}: {
  label: string;
  show: string;
  error: string | undefined;
  min: number;
  max: number;
  step?: number;
  value: number;
  disabled: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <Field label={label} error={error}>
      {(p) => (
        <span className="st-range">
          <input
            {...p}
            {...range}
            type="range"
            style={
              {
                "--at": `${((range.value - range.min) / (range.max - range.min)) * 100}%`,
              } as React.CSSProperties
            }
            onChange={(e) => onChange(Number(e.target.value))}
          />
          <output>{show}</output>
        </span>
      )}
    </Field>
  );
}

/* ───────── Diller ───────── */

function LanguagesPart({ f, up, ro, err }: PartProps) {
  const q = useLocales();
  const m = useAction(
    ({ code, isEnabled }: { code: string; isEnabled: boolean }) =>
      patch(`/settings/locales/${code}`, { isEnabled }),
    {
      success: (r) =>
        (r as { isEnabled?: boolean } | null)?.isEnabled === false
          ? "Dil kapatıldı."
          : "Dil güncellendi.",
      invalidate: [["locales"]],
    },
  );
  return (
    <>
      <Box
        icon="globe"
        title="Sitenin dilleri"
        text="Kapattığınız dilin sayfaları sitede görünmez, yazdıklarınız silinmez."
      >
        <QueryView query={q}>
          {(d) => (
            <ul className="st-langs">
              {d.items.map((l) => {
                const main = l.code === f.defaultLocale;
                return (
                  <li key={l.code} className={l.isEnabled ? "is-on" : ""}>
                    <b className="st-code">{l.code.toUpperCase()}</b>
                    <div>
                      <strong>{formLocale(l.code)}</strong>
                      {main ? (
                        <small>Ana dil: site bu dilde açılır</small>
                      ) : l.isEnabled && !ro ? (
                        <button type="button" onClick={() => up({ defaultLocale: l.code })}>
                          Ana dil yap
                        </button>
                      ) : (
                        <small>{l.isEnabled ? "Açık" : "Kapalı"}</small>
                      )}
                    </div>
                    <div className="ce-live">
                      <label className="checkbox">
                        <input
                          type="checkbox"
                          aria-label={`${formLocale(l.code)} açık`}
                          checked={l.isEnabled}
                          disabled={ro || main || l.code === d.defaultLocale || m.isPending}
                          onChange={(e) => m.mutate({ code: l.code, isEnabled: e.target.checked })}
                        />
                      </label>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </QueryView>
        {err("defaultLocale") ? (
          <p className="field-msg" role="alert">
            {err("defaultLocale")}
          </p>
        ) : null}
        <Switch
          label="Site birden çok dilde yayında"
          text="Kapatırsanız site yalnız ana dilde görünür."
          checked={f.multilingualEnabled}
          disabled={ro}
          onChange={(v) => up({ multilingualEnabled: v })}
        />
      </Box>
    </>
  );
}
