import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { z } from "zod";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import {
  DEFAULT_FEATURE_ICON_STYLE,
  FEATURE_ICONS,
  SOCIAL_KEYS,
  SOCIAL_PLATFORMS,
  type PaidFeatures,
  type SocialPlatform,
} from "@villa/contracts";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Field,
  Modal,
  SelectField,
  TextAreaField,
  TextField,
} from "../components/ui.tsx";
import { methodLabel, usePaymentMethods } from "../features/reservations/hooks.ts";
import type { PaymentMethodOption } from "../features/reservations/types.ts";
import { AssetPicker, type AssetView } from "../features/content/asset-picker.tsx";
import { useEnabledLocales } from "../features/content/locale-editor.tsx";
import { useLocales } from "../features/villas/hooks.ts";
import { ApiError, del, get, patch, post, put } from "../lib/api.ts";
import { useCan, useMe } from "../lib/auth.ts";
import { formatDateTime, PAYMENT_METHOD } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";
import { BRANDING_KEY } from "../components/brand-mark.tsx";

type Tab = "genel" | "logo" | "gorseller" | "diller" | "odeme" | "hesaplar" | "kurlar" | "ucretli";
export const Route = createFileRoute("/_app/ayarlar")({
  validateSearch: z.object({
    tab: z
      .enum(["genel", "logo", "gorseller", "diller", "odeme", "hesaplar", "kurlar", "ucretli"])
      .optional(),
  }),
  component: guarded(["settings.view", "payments.view"], SettingsPage),
});

function SettingsPage() {
  const can = useCan();
  const superAdmin = useMe().data?.isSuperAdmin ?? false;
  const navigate = Route.useNavigate();
  const fallback: Tab = can("settings.view") ? "genel" : "odeme";
  const { tab = fallback } = Route.useSearch();
  return (
    <RequirePermission perms={["settings.view", "payments.view"]}>
      <PageHeader
        title="Ayarlar"
        subtitle="Site, dil, ödeme ve kur ayarları. API anahtarları burada değil, sunucu ortam değişkenlerindedir."
      />
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Ayar bölümleri">
          <div className="tabs settings-tabs" role="tablist" aria-orientation="vertical">
            {SECTIONS.filter((x) => x.visible(can, superAdmin)).map((x) => (
              <button
                key={x.value}
                type="button"
                role="tab"
                aria-selected={tab === x.value}
                className={tab === x.value ? "active" : ""}
                onClick={() => void navigate({ search: { tab: x.value } })}
              >
                <span className="st-label">{x.label}</span>
                <span className="st-desc">{x.desc}</span>
              </button>
            ))}
          </div>
        </nav>
        <div className="settings-main">
          {tab === "logo" ? (
            <RequirePermission perms={["settings.view"]}>
              <SiteImagesTab title="Site" slots={LOGO_SLOTS} />
              <SiteImagesTab title="Yönetim paneli" slots={ADMIN_BRAND_SLOTS} />
            </RequirePermission>
          ) : null}
          {tab === "gorseller" ? (
            <RequirePermission perms={["settings.view"]}>
              <SiteImagesTab title="Site görselleri" slots={IMAGE_SLOTS} />
            </RequirePermission>
          ) : null}
          {tab === "genel" ? (
            <RequirePermission perms={["settings.view"]}>
              <GeneralSettings />
            </RequirePermission>
          ) : null}
          {tab === "diller" ? (
            <RequirePermission perms={["settings.view"]}>
              <LocalesTab />
            </RequirePermission>
          ) : null}
          {tab === "odeme" ? (
            <RequirePermission perms={["payments.view"]}>
              <MethodsTab />
            </RequirePermission>
          ) : null}
          {tab === "hesaplar" ? (
            <RequirePermission perms={["payments.view"]}>
              <AccountsTab />
            </RequirePermission>
          ) : null}
          {tab === "kurlar" ? <RatesTab /> : null}
          {tab === "ucretli" && superAdmin ? <PaidFeaturesTab /> : null}
        </div>
      </div>
    </RequirePermission>
  );
}

const SECTIONS: {
  value: Tab;
  label: string;
  desc: string;
  visible: (can: ReturnType<typeof useCan>, superAdmin: boolean) => boolean;
}[] = [
  {
    value: "genel",
    label: "Genel",
    desc: "Site, iletişim, rezervasyon kuralları",
    visible: (c) => c("settings.view"),
  },
  {
    value: "logo",
    label: "Logo ve simgeler",
    desc: "Site ve panel logosu, sekme simgeleri",
    visible: (c) => c("settings.view"),
  },
  {
    value: "gorseller",
    label: "Görseller",
    desc: "Vitrin ve paylaşım görselleri",
    visible: (c) => c("settings.view"),
  },
  {
    value: "diller",
    label: "Diller",
    desc: "Sitede açık diller",
    visible: (c) => c("settings.view"),
  },
  {
    value: "odeme",
    label: "Ödeme yöntemleri",
    desc: "Misafire sunulan yöntemler",
    visible: (c) => c("payments.view"),
  },
  {
    value: "hesaplar",
    label: "Banka / WU hesapları",
    desc: "Havale ve Western Union bilgileri",
    visible: (c) => c("payments.view"),
  },
  {
    value: "kurlar",
    label: "Döviz kurları",
    desc: "TCMB ve elle girilen kurlar",
    visible: (c) => c("settings.view", "reservations.view"),
  },
  {
    value: "ucretli",
    label: "Ücretli özellikler",
    desc: "Yalnız Super Admin görür ve açar",
    visible: (_c, superAdmin) => superAdmin,
  },
];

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
  defaultCurrency: "TRY" | "EUR" | "USD" | "GBP";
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
  cookiePageId: string | null;
  gtmContainerId: string | null;
}

function GeneralSettings() {
  const q = useQuery({ queryKey: ["settings"], queryFn: () => get<Settings>("/settings") });
  return (
    <QueryView query={q}>
      {(s) => <SettingsForm key={s.updatedAt} s={s} onReload={() => void q.refetch()} />}
    </QueryView>
  );
}

function SettingsForm({ s, onReload }: { s: Settings; onReload: () => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const locales = useLocales();
  const [f, setF] = useState({ ...s, prepayment: String(s.prepaymentPercent) });
  const up = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const trOf = (l: string) => f.translations.find((t) => t["locale"] === l) ?? { locale: l };
  const setTr = (l: string, key: string, value: string) =>
    up({
      translations: [
        ...f.translations.filter((t) => t["locale"] !== l),
        { ...trOf(l), [key]: value || null },
      ],
    });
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
        cookiePageId: f.cookiePageId || null,
        gtmContainerId: f.gtmContainerId?.trim() || null,
        translations: f.translations
          .filter((t) => Object.entries(t).some(([k, v]) => k !== "locale" && v))
          .map(
            ({
              locale,
              heroTitle,
              heroSubtitle,
              heroBadgeText,
              heroPrimaryCtaText,
              heroSecondaryCtaText,
              footerCopyright,
              businessHours,
              defaultMetaTitle,
              defaultMetaDescription,
              allVillasTitle,
              allVillasIntro,
              allVillasMetaTitle,
              allVillasMetaDescription,
            }) => ({
              locale,
              heroTitle,
              heroSubtitle,
              heroBadgeText,
              heroPrimaryCtaText,
              heroSecondaryCtaText,
              footerCopyright,
              businessHours,
              defaultMetaTitle,
              defaultMetaDescription,
              allVillasTitle,
              allVillasIntro,
              allVillasMetaTitle,
              allVillasMetaDescription,
            }),
          ),
      }),
    { success: "Ayarlar kaydedildi.", onSuccess: (r) => qc.setQueryData(["settings"], r) },
  );
  const conflict = save.error instanceof ApiError && save.error.isConflict;
  const err = (k: string) => save.fieldErrors[k];
  const enabled = (locales.data?.items ?? []).filter((l) => l.isEnabled);
  const submit = (e: FormEvent) => (e.preventDefault(), save.mutate(undefined));
  const ro = !can("settings.update");
  return (
    <form className="stack" onSubmit={submit} noValidate>
      {conflict ? (
        <div className="alert alert-warning row" role="alert">
          {save.error?.message}
          <Button size="sm" onClick={() => (save.reset(), onReload())}>
            Güncel ayarları yükle
          </Button>
        </div>
      ) : null}
      <Card title="Site ve iletişim">
        <div className="grid grid-3">
          <TextField
            label="Site adı"
            value={f.siteName ?? ""}
            disabled={ro}
            error={err("siteName")}
            onChange={(e) => up({ siteName: e.target.value })}
          />
          <TextField
            label="İletişim e-postası"
            type="email"
            value={f.contactEmail ?? ""}
            disabled={ro}
            error={err("contactEmail")}
            onChange={(e) => up({ contactEmail: e.target.value })}
          />
          <TextField
            label="İletişim telefonu"
            value={f.contactPhone ?? ""}
            disabled={ro}
            error={err("contactPhone")}
            onChange={(e) => up({ contactPhone: e.target.value })}
          />
          <TextField
            label="Adres"
            value={f.contactAddress ?? ""}
            disabled={ro}
            error={err("contactAddress")}
            onChange={(e) => up({ contactAddress: e.target.value })}
          />
          <TextField
            label="Gönderen e-posta"
            type="email"
            hint="Resend'de doğrulanmış alan adında olmalı"
            value={f.mailFromAddress ?? ""}
            disabled={ro}
            error={err("mailFromAddress")}
            onChange={(e) => up({ mailFromAddress: e.target.value })}
          />
          <TextField
            label="Gönderen adı"
            value={f.mailFromName ?? ""}
            disabled={ro}
            error={err("mailFromName")}
            onChange={(e) => up({ mailFromName: e.target.value })}
          />
        </div>
      </Card>
      <Card title="Sosyal medya">
        <p className="muted small">
          Kullanıcı adını ya da profil bağlantısını yazın. Doldurduklarınız sitenin alt bilgisinde
          çıkar, boş bıraktıklarınız görünmez.
        </p>
        <div className="grid grid-3">
          <TextField
            label="Instagram"
            hint="Ana sayfadaki sarı takip kutusunda da çıkar"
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
      </Card>
      <Card title="Rezervasyon kuralları">
        <div className="grid grid-3">
          <TextField
            label="Ön ödeme oranı (%)"
            inputMode="decimal"
            value={f.prepayment}
            disabled={ro}
            error={err("prepaymentPercent")}
            onChange={(e) => up({ prepayment: e.target.value })}
          />
          <TextField
            label="Azami gece"
            type="number"
            min={1}
            max={365}
            value={f.maxStayNights}
            disabled={ro}
            error={err("maxStayNights")}
            onChange={(e) => up({ maxStayNights: Number(e.target.value) })}
          />
          <SelectField
            label="Varsayılan dil"
            value={f.defaultLocale}
            disabled={ro}
            error={err("defaultLocale")}
            onChange={(e) => up({ defaultLocale: e.target.value })}
            options={enabled.map((l) => ({ value: l.code, label: l.code.toUpperCase() }))}
          />
          <SelectField
            label="Ana para birimi"
            value={f.defaultCurrency}
            disabled={ro}
            error={err("defaultCurrency")}
            hint="Public site fiyatları bu birimde gösterir (Döviz kurları'nda kuru olmalı). Fiyat ve ödeme kayıtları TL kalır."
            onChange={(e) => up({ defaultCurrency: e.target.value as Settings["defaultCurrency"] })}
            options={[
              { value: "EUR", label: "€ Euro (EUR)" },
              { value: "TRY", label: "₺ Türk lirası (TRY)" },
              { value: "USD", label: "$ ABD doları (USD)" },
              { value: "GBP", label: "£ İngiliz sterlini (GBP)" },
            ]}
          />
        </div>
        <div className="row" style={{ marginTop: 8 }}>
          <Checkbox
            label="Boş gün (orphan gap) kuralı"
            checked={f.orphanGapRuleEnabled}
            disabled={ro}
            onChange={(v) => up({ orphanGapRuleEnabled: v })}
          />
          <Checkbox
            label="Çok dilli site"
            checked={f.multilingualEnabled}
            disabled={ro}
            onChange={(v) => up({ multilingualEnabled: v })}
          />
        </div>
      </Card>
      <Card title="Yasal metinler">
        <LegalPageFields
          privacyPageId={f.privacyPageId}
          termsPageId={f.termsPageId}
          disabled={ro}
          errors={{ privacy: err("privacyPageId"), terms: err("termsPageId") }}
          onChange={up}
        />
      </Card>
      <Card title="Çerezler ve analiz (Google Tag Manager)">
        <CookieAnalyticsFields
          gtmContainerId={f.gtmContainerId}
          cookiePageId={f.cookiePageId}
          disabled={ro}
          errors={{ gtm: err("gtmContainerId"), cookie: err("cookiePageId") }}
          onChange={up}
        />
      </Card>
      <Card title="Anasayfa ve filigran">
        <div className="grid grid-3">
          <TextField
            label="Birincil buton bağlantısı"
            hint="Ör. /kiralik-villalar; her dilde o dilin sayfasına gider."
            value={f.heroPrimaryCtaHref ?? ""}
            disabled={ro}
            error={err("heroPrimaryCtaHref")}
            onChange={(e) => up({ heroPrimaryCtaHref: e.target.value })}
          />
          <TextField
            label="İkincil buton bağlantısı"
            value={f.heroSecondaryCtaHref ?? ""}
            disabled={ro}
            error={err("heroSecondaryCtaHref")}
            onChange={(e) => up({ heroSecondaryCtaHref: e.target.value })}
          />
          <SelectField
            label="Filigran konumu"
            value={f.watermarkPosition ?? ""}
            disabled={ro}
            error={err("watermarkPosition")}
            onChange={(e) => up({ watermarkPosition: e.target.value || null })}
            options={[
              { value: "", label: "—" },
              ...["top-left", "top-right", "bottom-left", "bottom-right", "center"].map((p) => ({
                value: p,
                label: p,
              })),
            ]}
          />
          <TextField
            label="Filigran boyutu (%)"
            type="number"
            min={5}
            max={50}
            value={f.watermarkSizePercent ?? ""}
            disabled={ro}
            error={err("watermarkSizePercent")}
            onChange={(e) =>
              up({ watermarkSizePercent: e.target.value === "" ? null : Number(e.target.value) })
            }
          />
          <TextField
            label="Filigran opaklığı (0,05–1)"
            inputMode="decimal"
            value={f.watermarkOpacity ?? ""}
            disabled={ro}
            error={err("watermarkOpacity")}
            onChange={(e) =>
              up({
                watermarkOpacity:
                  e.target.value === "" ? null : Number(e.target.value.replace(",", ".")),
              })
            }
          />
        </div>
        <div className="row" style={{ marginTop: 8 }}>
          <Checkbox
            label="Anasayfa vitrini"
            checked={f.heroEnabled}
            disabled={ro}
            onChange={(v) => up({ heroEnabled: v })}
          />
          <Checkbox
            label="Görsellere filigran ekle"
            checked={f.watermarkEnabled}
            disabled={ro}
            onChange={(v) => up({ watermarkEnabled: v })}
          />
        </div>
        <p className="muted">
          Logo ve vitrin görseli yükleme public site (Faz 8) ile birlikte eklenecek.
        </p>
      </Card>
      <Card title="Villa sayfası ikonları (özellikler, fiyata dahil, kurallar, mesafeler)">
        <FeatureIconStyleFields
          color={f.featureIconColor}
          size={f.featureIconSize}
          disabled={ro}
          errors={{ color: err("featureIconColor"), size: err("featureIconSize") }}
          onChange={up}
        />
      </Card>
      <Card title="Dil bazlı metinler">
        {enabled.map((l) => (
          <fieldset key={l.code} className="locale-fieldset">
            <legend>
              <span className="locale-chip">{l.code.toUpperCase()}</span>
            </legend>
            <div className="grid grid-2">
              {[
                ["heroTitle", "Vitrin başlığı"],
                ["heroSubtitle", "Vitrin alt başlığı"],
                ["heroPrimaryCtaText", "Birincil buton metni"],
                ["footerCopyright", "Alt bilgi"],
                ["businessHours", "Çalışma saatleri"],
                ["defaultMetaTitle", "Varsayılan SEO başlığı"],
                ["defaultMetaDescription", "Varsayılan SEO açıklaması"],
              ].map(([k, label]) => (
                <TextField
                  key={k}
                  label={label as string}
                  value={(trOf(l.code)[k as string] as string | null) ?? ""}
                  disabled={ro}
                  error={err(`translations.${l.code}.${k as string}`)}
                  onChange={(e) => setTr(l.code, k as string, e.target.value)}
                />
              ))}
            </div>
            <h3 className="rd-subhead">Kiralık villalar sayfası (tüm villalar listesi)</h3>
            <p className="muted">
              Boş bırakılırsa sitenin varsayılan başlığı kullanılır. Giriş metni villa listesinin
              altında gösterilir (paragraflar boş satırla ayrılır).
            </p>
            <div className="grid grid-2">
              {[
                ["allVillasTitle", "Sayfa başlığı"],
                ["allVillasMetaTitle", "SEO başlığı"],
                ["allVillasMetaDescription", "SEO açıklaması"],
              ].map(([k, label]) => (
                <TextField
                  key={k}
                  label={label as string}
                  value={(trOf(l.code)[k as string] as string | null) ?? ""}
                  disabled={ro}
                  error={err(`translations.${l.code}.${k as string}`)}
                  onChange={(e) => setTr(l.code, k as string, e.target.value)}
                />
              ))}
            </div>
            <TextAreaField
              label="Sayfa metni"
              rows={5}
              value={(trOf(l.code)["allVillasIntro"] as string | null) ?? ""}
              disabled={ro}
              error={err(`translations.${l.code}.allVillasIntro`)}
              onChange={(e) => setTr(l.code, "allVillasIntro", e.target.value)}
            />
          </fieldset>
        ))}
      </Card>
      <div className="save-bar">
        <p className="muted">
          Son kayıt: {formatDateTime(s.updatedAt)}. API anahtarları burada değil, sunucu ortam
          değişkenlerindedir.
        </p>
        {!ro ? (
          <Button type="submit" variant="primary" className="btn-cta" busy={save.isPending}>
            Kaydet
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function LocalesTab() {
  const can = useCan();
  const q = useLocales();
  const m = useAction(
    ({ code, isEnabled }: { code: string; isEnabled: boolean }) =>
      patch(`/settings/locales/${code}`, { isEnabled }),
    { success: "Dil güncellendi.", invalidate: [["locales"]] },
  );
  return (
    <QueryView query={q}>
      {(d) => (
        <DataTable
          rows={d.items}
          rowKey={(l) => l.code}
          columns={[
            {
              key: "code",
              header: "Dil",
              render: (l) => (
                <span>
                  {l.code.toUpperCase()}{" "}
                  {l.code === d.defaultLocale ? <Badge tone="info">Varsayılan</Badge> : null}
                </span>
              ),
            },
            {
              key: "on",
              header: "Durum",
              render: (l) => (
                <Checkbox
                  label={l.isEnabled ? "Açık" : "Kapalı"}
                  checked={l.isEnabled}
                  disabled={!can("settings.update") || l.code === d.defaultLocale}
                  onChange={(v) => m.mutate({ code: l.code, isEnabled: v })}
                />
              ),
            },
          ]}
        />
      )}
    </QueryView>
  );
}

function MethodsTab() {
  const can = useCan();
  const q = usePaymentMethods();
  const [edit, setEdit] = useState<PaymentMethodOption | "new" | null>(null);
  const remove = useAction((id: string) => del(`/payments/methods/${id}`), {
    success: "Ödeme yöntemi silindi.",
    invalidate: [["payments"]],
  });
  return (
    <Card
      title="Ödeme yöntemleri"
      actions={
        can("payments.create") ? (
          <Button size="sm" variant="primary" onClick={() => setEdit("new")}>
            Yeni yöntem
          </Button>
        ) : null
      }
    >
      <QueryView
        query={q}
        isEmpty={(d) => d.length === 0}
        empty={<EmptyState title="Ödeme yöntemi yok" />}
      >
        {(rows) => (
          <DataTable
            rows={rows}
            rowKey={(m) => m.id}
            columns={[
              { key: "name", header: "Ad", render: (m) => methodLabel(m) },
              { key: "type", header: "Tür", render: (m) => PAYMENT_METHOD[m.type] ?? m.type },
              {
                key: "on",
                header: "Durum",
                render: (m) =>
                  m.isActive ? <Badge tone="success">Aktif</Badge> : <Badge>Pasif</Badge>,
              },
              {
                key: "act",
                header: "İşlem",
                render: (m) => (
                  <span className="row">
                    {can("payments.update") ? (
                      <Button size="sm" variant="ghost" onClick={() => setEdit(m)}>
                        Düzenle
                      </Button>
                    ) : null}
                    {can("payments.delete") ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          confirm("Silinsin mi? Kullanılmışsa silinemez; pasife alın.") &&
                          remove.mutate(m.id)
                        }
                      >
                        Sil
                      </Button>
                    ) : null}
                  </span>
                ),
              },
            ]}
          />
        )}
      </QueryView>
      {edit ? (
        <MethodDialog method={edit === "new" ? null : edit} onClose={() => setEdit(null)} />
      ) : null}
    </Card>
  );
}

/** Türün sitedeki dillerde hazır adı (elle yazılmadıysa bu kaydedilir). */
const METHOD_NAMES: Record<string, Record<string, string>> = {
  credit_card: { tr: "Kredi kartı", en: "Credit card", de: "Kreditkarte" },
  bank_transfer: { tr: "Havale / EFT", en: "Bank transfer", de: "Überweisung" },
  western_union: { tr: "Western Union", en: "Western Union", de: "Western Union" },
  paypal: { tr: "PayPal", en: "PayPal", de: "PayPal" },
  cash: { tr: "Nakit", en: "Cash", de: "Barzahlung" },
};

function MethodDialog({
  method,
  onClose,
}: {
  method: PaymentMethodOption | null;
  onClose: () => void;
}) {
  const { locales, defaultLocale, ready } = useEnabledLocales();
  const [f, setF] = useState({
    type: method?.type ?? "bank_transfer",
    isActive: method?.isActive ?? true,
    paypalEmail: method?.paypalEmail ?? "",
    names: Object.fromEntries((method?.translations ?? []).map((t) => [t.locale, t.name])),
  });
  // Yazılmayan ad, türün o dildeki adıdır: hiçbir dili elle doldurmak gerekmez.
  const nameIn = (l: string) => f.names[l] ?? METHOD_NAMES[f.type]?.[l] ?? "";
  const body = () => ({
    type: f.type,
    isActive: f.isActive,
    paypalEmail: f.type === "paypal" ? f.paypalEmail.trim() || null : null,
    translations: locales
      .map((locale) => ({ locale, name: nameIn(locale).trim() }))
      .filter((t) => t.name),
  });
  const m = useAction(
    () =>
      method ? patch(`/payments/methods/${method.id}`, body()) : post("/payments/methods", body()),
    { success: "Kaydedildi.", invalidate: [["payments"]], onSuccess: onClose },
  );
  return (
    <Modal
      open
      title={method ? "Ödeme yöntemini düzenle" : "Yeni ödeme yöntemi"}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button
            variant="primary"
            disabled={!ready}
            busy={m.isPending}
            onClick={() => m.mutate(undefined)}
          >
            Kaydet
          </Button>
        </>
      }
    >
      <div className="stack">
        <SelectField
          label="Tür"
          value={f.type}
          onChange={(e) => setF({ ...f, type: e.target.value })}
          options={Object.entries(PAYMENT_METHOD).map(([value, label]) => ({ value, label }))}
        />
        {f.type === "paypal" ? (
          <TextField
            label="PayPal e-posta adresi"
            type="email"
            value={f.paypalEmail}
            error={m.fieldErrors["paypalEmail"]}
            hint="Paranın geleceği PayPal hesabı. Rezervasyonda “Ödeme talebi gönder”e basınca bu adres, Euro tutarı ve rezervasyon kodu misafire e-postayla gider."
            onChange={(e) => setF({ ...f, paypalEmail: e.target.value })}
          />
        ) : null}
        {locales.map((l) => (
          <TextField
            key={l}
            label={`Ad (${l.toUpperCase()})${l === defaultLocale ? " *" : ""}`}
            value={nameIn(l)}
            error={
              l === defaultLocale
                ? (m.fieldErrors["translations.0.name"] ?? m.fieldErrors["translations"])
                : undefined
            }
            onChange={(e) => setF({ ...f, names: { ...f.names, [l]: e.target.value } })}
          />
        ))}
        <Checkbox
          label="Aktif (sitede ve panelde seçilebilir)"
          checked={f.isActive}
          onChange={(v) => setF({ ...f, isActive: v })}
        />
      </div>
    </Modal>
  );
}

interface BankAccount {
  id: string;
  bankName: string;
  accountHolder: string;
  iban: string;
  currency: string;
  isActive: boolean;
  paymentMethodId: string | null;
  notes: string | null;
}

function AccountsTab() {
  const can = useCan();
  const banks = useQuery({
    queryKey: ["payments", "banks"],
    queryFn: async () => (await get<{ items: BankAccount[] }>("/payments/bank-accounts")).items,
  });
  const wu = useQuery({
    queryKey: ["payments", "wu"],
    queryFn: async () =>
      (
        await get<{
          items: {
            id: string;
            recipientName: string;
            country: string | null;
            city: string | null;
            isActive: boolean;
          }[];
        }>("/payments/western-union")
      ).items,
  });
  const [bank, setBank] = useState<BankAccount | "new" | null>(null);
  const removeBank = useAction((id: string) => del(`/payments/bank-accounts/${id}`), {
    success: "Hesap silindi.",
    invalidate: [["payments"]],
  });
  const removeWu = useAction((id: string) => del(`/payments/western-union/${id}`), {
    success: "Hesap silindi.",
    invalidate: [["payments"]],
  });
  const [wuNew, setWuNew] = useState(false);
  return (
    <div className="stack">
      <Card
        title="Banka hesapları"
        actions={
          can("payments.create") ? (
            <Button size="sm" variant="primary" onClick={() => setBank("new")}>
              Hesap ekle
            </Button>
          ) : null
        }
      >
        <QueryView
          query={banks}
          isEmpty={(d) => d.length === 0}
          empty={<EmptyState title="Banka hesabı yok" />}
        >
          {(rows) => (
            <DataTable
              rows={rows}
              rowKey={(b) => b.id}
              columns={[
                { key: "bank", header: "Banka", render: (b) => b.bankName },
                { key: "holder", header: "Hesap sahibi", render: (b) => b.accountHolder },
                {
                  key: "iban",
                  header: "IBAN",
                  render: (b) => <span className="code">{b.iban}</span>,
                },
                {
                  key: "cur",
                  header: "Para birimi",
                  render: (b) => b.currency,
                  hideOnMobile: true,
                },
                {
                  key: "on",
                  header: "Durum",
                  render: (b) =>
                    b.isActive ? <Badge tone="success">Aktif</Badge> : <Badge>Pasif</Badge>,
                },
                {
                  key: "act",
                  header: "",
                  render: (b) => (
                    <span className="row">
                      {can("payments.update") ? (
                        <Button size="sm" variant="ghost" onClick={() => setBank(b)}>
                          Düzenle
                        </Button>
                      ) : null}
                      {can("payments.delete") ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => confirm("Silinsin mi?") && removeBank.mutate(b.id)}
                        >
                          Sil
                        </Button>
                      ) : null}
                    </span>
                  ),
                },
              ]}
            />
          )}
        </QueryView>
      </Card>
      <Card
        title="Western Union"
        actions={
          can("payments.create") ? (
            <Button size="sm" onClick={() => setWuNew(true)}>
              Alıcı ekle
            </Button>
          ) : null
        }
      >
        <QueryView
          query={wu}
          isEmpty={(d) => d.length === 0}
          empty={<EmptyState title="Alıcı yok" />}
        >
          {(rows) => (
            <DataTable
              rows={rows}
              rowKey={(w) => w.id}
              columns={[
                { key: "n", header: "Alıcı", render: (w) => w.recipientName },
                {
                  key: "loc",
                  header: "Yer",
                  render: (w) => [w.city, w.country].filter(Boolean).join(", ") || "—",
                },
                {
                  key: "on",
                  header: "Durum",
                  render: (w) =>
                    w.isActive ? <Badge tone="success">Aktif</Badge> : <Badge>Pasif</Badge>,
                },
                {
                  key: "act",
                  header: "",
                  render: (w) =>
                    can("payments.delete") ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => confirm("Silinsin mi?") && removeWu.mutate(w.id)}
                      >
                        Sil
                      </Button>
                    ) : null,
                },
              ]}
            />
          )}
        </QueryView>
      </Card>
      {bank ? (
        <BankDialog account={bank === "new" ? null : bank} onClose={() => setBank(null)} />
      ) : null}
      {wuNew ? <WuDialog onClose={() => setWuNew(false)} /> : null}
    </div>
  );
}

function BankDialog({ account, onClose }: { account: BankAccount | null; onClose: () => void }) {
  const methods = usePaymentMethods();
  const [f, setF] = useState({
    bankName: account?.bankName ?? "",
    accountHolder: account?.accountHolder ?? "",
    iban: account?.iban ?? "",
    currency: account?.currency ?? "TRY",
    paymentMethodId: account?.paymentMethodId ?? "",
    isActive: account?.isActive ?? true,
  });
  const body = () => ({ ...f, paymentMethodId: f.paymentMethodId || null });
  const m = useAction(
    () =>
      account
        ? patch(`/payments/bank-accounts/${account.id}`, body())
        : post("/payments/bank-accounts", body()),
    { success: "Hesap kaydedildi.", invalidate: [["payments"]], onSuccess: onClose },
  );
  return (
    <Modal
      open
      title={account ? "Banka hesabını düzenle" : "Banka hesabı ekle"}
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
      <div className="grid grid-2">
        <TextField
          label="Banka"
          value={f.bankName}
          error={m.fieldErrors["bankName"]}
          onChange={(e) => setF({ ...f, bankName: e.target.value })}
        />
        <TextField
          label="Hesap sahibi"
          value={f.accountHolder}
          error={m.fieldErrors["accountHolder"]}
          onChange={(e) => setF({ ...f, accountHolder: e.target.value })}
        />
        <TextField
          label="IBAN"
          value={f.iban}
          error={m.fieldErrors["iban"]}
          onChange={(e) => setF({ ...f, iban: e.target.value })}
        />
        <SelectField
          label="Para birimi"
          value={f.currency}
          onChange={(e) => setF({ ...f, currency: e.target.value })}
          options={["TRY", "EUR", "USD", "GBP"].map((c) => ({ value: c, label: c }))}
        />
        <SelectField
          label="Ödeme yöntemi"
          value={f.paymentMethodId}
          onChange={(e) => setF({ ...f, paymentMethodId: e.target.value })}
          options={[
            { value: "", label: "—" },
            ...(methods.data ?? []).map((x) => ({ value: x.id, label: methodLabel(x) })),
          ]}
        />
        <Checkbox
          label="Aktif"
          checked={f.isActive}
          onChange={(v) => setF({ ...f, isActive: v })}
        />
      </div>
    </Modal>
  );
}

function WuDialog({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ recipientName: "", country: "", city: "", phone: "" });
  const m = useAction(
    () =>
      post("/payments/western-union", {
        recipientName: f.recipientName,
        country: f.country || null,
        city: f.city || null,
        phone: f.phone || null,
      }),
    { success: "Alıcı eklendi.", invalidate: [["payments"]], onSuccess: onClose },
  );
  return (
    <Modal
      open
      title="Western Union alıcısı"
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
      <div className="grid grid-2">
        <TextField
          label="Alıcı adı"
          value={f.recipientName}
          error={m.fieldErrors["recipientName"]}
          onChange={(e) => setF({ ...f, recipientName: e.target.value })}
        />
        <TextField
          label="Ülke"
          value={f.country}
          onChange={(e) => setF({ ...f, country: e.target.value })}
        />
        <TextField
          label="Şehir"
          value={f.city}
          onChange={(e) => setF({ ...f, city: e.target.value })}
        />
        <TextField
          label="Telefon"
          value={f.phone}
          onChange={(e) => setF({ ...f, phone: e.target.value })}
        />
      </div>
    </Modal>
  );
}

interface Rate {
  currency: string;
  rate: string;
  source: "manual" | "tcmb";
  fetchedAt: string;
  tcmbRate: string | null;
  tcmbFetchedAt: string | null;
  manual: boolean;
}

const PAID_FEATURES = [
  {
    key: "priceImport",
    title: "Mesajdan ve fotoğraftan fiyat girişi",
    where: "Villa → Fiyatlar",
  },
  {
    key: "driveImport",
    title: "Drive linkinden ve ZIP’ten fotoğraf aktarma",
    where: "Villa → Görseller",
  },
] as const;

/** Ücretli özelliklerin kilitleri. Sunucu da yalnız Super Admin'e izin verir. */
function PaidFeaturesTab() {
  const q = useQuery({
    queryKey: ["settings", "paid-features"],
    queryFn: () => get<PaidFeatures>("/settings/paid-features"),
  });
  return (
    <QueryView query={q}>{(d) => <PaidFeaturesForm key={JSON.stringify(d)} data={d} />}</QueryView>
  );
}

function PaidFeaturesForm({ data }: { data: PaidFeatures }) {
  const driveReady = useMe().data?.driveImport?.ready ?? false;
  const [on, setOn] = useState({
    priceImport: data.priceImport,
    driveImport: data.driveImport,
  });
  const [whatsapp, setWhatsapp] = useState(data.whatsapp ? `+${data.whatsapp}` : "");
  const save = useAction(() => put<PaidFeatures>("/settings/paid-features", { ...on, whatsapp }), {
    success: "Kaydedildi.",
    invalidate: [["settings", "paid-features"], ["me"]],
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(undefined);
  };
  return (
    <form onSubmit={submit}>
      <Card title="Ücretli özellikler">
        <div className="stack">
          <p>
            Kilitliyken diğer kullanıcılar tanıtımı görür, düğmeye basınca özelliğin ücretli olduğu
            yazar. Super Admin hesapları kilitliyken de kullanabilir.
          </p>
          {PAID_FEATURES.map((f) => (
            <div key={f.key} className="paid-row">
              <div>
                <strong>{f.title}</strong>{" "}
                <Badge tone={data[f.key] ? "success" : "warning"}>
                  {data[f.key] ? "Açık" : "Kilitli"}
                </Badge>
                <small>{f.where}</small>
                {f.key === "driveImport" && !driveReady ? (
                  <small className="paid-warn">
                    Google anahtarı henüz girilmedi (GOOGLE_DRIVE_API_KEY). Girilene kadar çalışmaz.
                  </small>
                ) : null}
              </div>
              <Checkbox
                label={
                  <>
                    Kullanıcılara aç<span className="sr-only">: {f.title}</span>
                  </>
                }
                checked={on[f.key]}
                onChange={(v) => setOn((x) => ({ ...x, [f.key]: v }))}
              />
            </div>
          ))}
          <TextField
            label="Kilit ekranında görünecek WhatsApp numarası"
            value={whatsapp}
            onChange={(e) => setWhatsapp(e.target.value)}
            inputMode="tel"
            placeholder="+90 532 123 45 67"
            error={save.fieldErrors["whatsapp"]}
            hint="Boş bırakırsanız “yazılımcınıza iletin” yazar."
          />
          <div>
            <Button type="submit" variant="primary" busy={save.isPending}>
              Kaydet
            </Button>
          </div>
        </div>
      </Card>
    </form>
  );
}

/** Kurlar: manuel kur aktifken TCMB görevi etkin kuru değiştirmez; manuel kaldırılınca son TCMB kuruna dönülür. */
function RatesTab() {
  const can = useCan();
  const q = useQuery({
    queryKey: ["exchange-rates"],
    queryFn: () =>
      get<{
        current: Rate[];
        history: {
          id: string;
          currency: string;
          rate: string;
          source: string;
          fetchedAt: string;
        }[];
      }>("/exchange-rates"),
  });
  const [edit, setEdit] = useState<string | null>(null);
  const clear = useAction((c: string) => del(`/exchange-rates/${c}/manual`), {
    success: "Manuel kur kaldırıldı; TCMB kuru kullanılıyor.",
    invalidate: [["exchange-rates"]],
  });
  const currencies = ["EUR", "USD", "GBP"];
  return (
    <QueryView query={q}>
      {(d) => (
        <div className="stack">
          <Card title="Etkin kurlar (1 birim = ? TL)">
            <DataTable
              rows={currencies.map(
                (c) => d.current.find((r) => r.currency === c) ?? ({ currency: c } as Rate),
              )}
              rowKey={(r) => r.currency}
              columns={[
                { key: "c", header: "Para birimi", render: (r) => r.currency },
                {
                  key: "r",
                  header: "Etkin kur",
                  align: "right",
                  render: (r) =>
                    r.rate ?? <Badge tone="danger">Tanımsız — fiyat hesaplanmaz</Badge>,
                },
                {
                  key: "s",
                  header: "Kaynak",
                  render: (r) =>
                    !r.rate ? (
                      "—"
                    ) : r.manual ? (
                      <Badge tone="warning">Manuel</Badge>
                    ) : (
                      <Badge tone="info">TCMB</Badge>
                    ),
                },
                {
                  key: "t",
                  header: "Son TCMB kuru",
                  align: "right",
                  render: (r) =>
                    r.tcmbRate ? `${r.tcmbRate} (${formatDateTime(r.tcmbFetchedAt)})` : "—",
                  hideOnMobile: true,
                },
                {
                  key: "a",
                  header: "İşlem",
                  render: (r) =>
                    can("settings.update") ? (
                      <span className="row">
                        <Button size="sm" variant="ghost" onClick={() => setEdit(r.currency)}>
                          Manuel kur gir
                        </Button>
                        {r.manual ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            busy={clear.isPending}
                            disabled={!r.tcmbRate}
                            title={r.tcmbRate ? undefined : "Henüz TCMB kuru yok"}
                            onClick={() => clear.mutate(r.currency)}
                          >
                            TCMB'ye dön
                          </Button>
                        ) : null}
                      </span>
                    ) : null,
                },
              ]}
            />
          </Card>
          <Card title="Kur geçmişi (son 60)">
            {d.history.length === 0 ? (
              <EmptyState title="Geçmiş yok" />
            ) : (
              <DataTable
                rows={d.history}
                rowKey={(h) => h.id}
                columns={[
                  { key: "t", header: "Zaman", render: (h) => formatDateTime(h.fetchedAt) },
                  { key: "c", header: "Para birimi", render: (h) => h.currency },
                  { key: "r", header: "Kur", align: "right", render: (h) => h.rate },
                  {
                    key: "s",
                    header: "Kaynak",
                    render: (h) => (h.source === "manual" ? "Manuel" : "TCMB"),
                  },
                ]}
              />
            )}
          </Card>
          {edit ? <RateDialog currency={edit} onClose={() => setEdit(null)} /> : null}
        </div>
      )}
    </QueryView>
  );
}

function RateDialog({ currency, onClose }: { currency: string; onClose: () => void }) {
  const [rate, setRate] = useState("");
  const [note, setNote] = useState("");
  const m = useAction(
    () => put(`/exchange-rates/${currency}`, { rate: rate.replace(",", "."), note: note || null }),
    {
      success: "Manuel kur kaydedildi; TCMB görevi bu kuru değiştirmez.",
      invalidate: [["exchange-rates"]],
      onSuccess: onClose,
    },
  );
  return (
    <Modal
      open
      title={`${currency} manuel kur`}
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
        <TextField
          label={`1 ${currency} = ? TL`}
          inputMode="decimal"
          value={rate}
          error={m.fieldErrors["rate"]}
          onChange={(e) => setRate(e.target.value)}
        />
        <TextField
          label="Not (denetim kaydına yazılır)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <p className="muted">
          Mevcut rezervasyonlar kayıt anındaki kuru saklar; bu değişiklik yalnız yeni hesaplamaları
          etkiler.
        </p>
      </div>
    </Modal>
  );
}

type ImageKey =
  | "siteLogo"
  | "footerLogo"
  | "defaultOgImage"
  | "heroBackground"
  | "pageHeroBackground"
  | "watermarkLogo"
  | "favicon"
  | "adminLogo"
  | "adminLogoLight"
  | "adminIcon";
type ImageSlot = {
  key: ImageKey;
  label: string;
  purpose: string;
  hint: string;
  darkPreview?: boolean;
};
const LOGO_SLOTS: ImageSlot[] = [
  {
    key: "siteLogo",
    label: "Site logosu",
    purpose: "site_logo",
    hint: "Saydam PNG önerilir; en az 32 px.",
  },
  {
    key: "footerLogo",
    label: "Alt bilgi logosu",
    purpose: "footer_logo",
    hint: "Koyu zemin için açık renkli logo.",
  },
  {
    key: "favicon",
    label: "Sitenin sekme simgesi (favicon)",
    purpose: "favicon",
    hint: "Kare görsel, en az 48 px (512 px önerilir). Telefon ana ekranı simgesi de bundan üretilir.",
  },
  {
    key: "watermarkLogo",
    label: "Filigran logosu",
    purpose: "watermark_logo",
    hint: "Villa görsellerine eklenir (Genel sekmesinde açılır).",
  },
];
const ADMIN_BRAND_SLOTS: ImageSlot[] = [
  {
    key: "adminLogoLight",
    label: "Panel logosu – siyah (açık tema)",
    purpose: "admin_logo",
    hint: "Açık temada menüde ve giriş ekranında görünür. Saydam PNG önerilir. Boşsa yazı görünür.",
  },
  {
    key: "adminLogo",
    label: "Panel logosu – beyaz (koyu tema)",
    purpose: "admin_logo",
    hint: "Koyu temada menüde ve giriş ekranında görünür. Saydam PNG önerilir. Boşsa yazı görünür.",
    darkPreview: true,
  },
  {
    key: "adminIcon",
    label: "Panel sekme simgesi",
    purpose: "admin_icon",
    hint: "Kare görsel, en az 32 px. Panelin tarayıcı sekmesinde görünür.",
  },
];
const IMAGE_SLOTS: ImageSlot[] = [
  {
    key: "defaultOgImage",
    label: "Varsayılan paylaşım görseli",
    purpose: "og_image",
    hint: "1200×630 önerilir; görseli olmayan sayfalarda kullanılır.",
  },
  {
    key: "heroBackground",
    label: "Anasayfa vitrin görseli",
    purpose: "hero_background",
    hint: "En az 800 px; geniş yatay görsel.",
  },
  {
    key: "pageHeroBackground",
    label: "Sayfa başlığı arka planı",
    purpose: "page_hero_background",
    hint: "İç sayfaların üst bölümü.",
  },
];

/** Site görselleri: her biri medya varlığı (ADR 0016). Kaydedince eski görsel silinir; site önbelleği yenilenir. */
function SiteImagesTab({ title, slots }: { title: string; slots: ImageSlot[] }) {
  const can = useCan();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["settings", "images"],
    queryFn: () => get<Record<ImageKey, AssetView | null>>("/settings/images"),
  });
  const save = useAction(
    (body: Record<string, string | null>) =>
      put<Record<ImageKey, AssetView | null>>("/settings/images", body),
    {
      success: "Görsel kaydedildi.",
      onSuccess: (r) => {
        qc.setQueryData(["settings", "images"], r);
        void qc.invalidateQueries({ queryKey: BRANDING_KEY });
      },
    },
  );
  return (
    <QueryView query={q}>
      {(d) => (
        <Card title={title}>
          <div className="card-body grid grid-2">
            {slots.map((slot) => (
              <AssetPicker
                key={slot.key}
                label={slot.label}
                purpose={slot.purpose}
                hint={slot.hint}
                darkPreview={slot.darkPreview}
                value={d[slot.key]}
                disabled={!can("settings.update") || save.isPending}
                onChange={(a) => save.mutate({ [`${slot.key}AssetId`]: a?.id ?? null })}
              />
            ))}
          </div>
        </Card>
      )}
    </QueryView>
  );
}

/**
 * KVKK aydınlatma metni ve kiralama koşulları sayfası (Faz 8.4). Metinler CMS sayfasıdır; ikisi seçili ve yayında
 * değilse public rezervasyon talebi alınmaz (sitede form kapalı, API reddeder).
 */
function LegalPageFields(props: {
  privacyPageId: string | null;
  termsPageId: string | null;
  disabled: boolean;
  errors: { privacy: string | undefined; terms: string | undefined };
  onChange: (p: { privacyPageId?: string | null; termsPageId?: string | null }) => void;
}) {
  const can = useCan();
  const pages = useQuery({
    queryKey: ["pages", "legal-options"],
    queryFn: () =>
      get<{ items: { id: string; title: string | null; isActive: boolean }[] }>(
        "/pages?limit=100&sort=title_asc",
      ),
    enabled: can("content.view"),
  });
  if (!can("content.view"))
    return <p className="muted">Sayfa seçimi için içerik görüntüleme izni gerekir.</p>;
  const options = [
    { value: "", label: "— Seçilmedi (public talep alınmaz) —" },
    ...(pages.data?.items ?? []).map((p) => ({
      value: p.id,
      label: `${p.title ?? "(başlıksız)"}${p.isActive ? "" : " (taslak — yayında değil)"}`,
    })),
  ];
  return (
    <div className="stack">
      <div className="grid grid-2">
        <SelectField
          label="KVKK aydınlatma metni sayfası"
          value={props.privacyPageId ?? ""}
          disabled={props.disabled || pages.isPending}
          error={props.errors.privacy}
          onChange={(e) => props.onChange({ privacyPageId: e.target.value || null })}
          options={options}
        />
        <SelectField
          label="Kiralama koşulları sayfası"
          value={props.termsPageId ?? ""}
          disabled={props.disabled || pages.isPending}
          error={props.errors.terms}
          onChange={(e) => props.onChange({ termsPageId: e.target.value || null })}
          options={options}
        />
      </div>
      <p className="muted">
        Rezervasyon talep formu bu sayfalara bağlantı verir ve misafirden onay alır. Metin içeriği
        hukuki sorumluluk gerektirir; sayfaları İçerik &gt; Sayfalar bölümünden yazıp yayınlayın.
      </p>
    </div>
  );
}

/**
 * Google Tag Manager ve çerez bandı. GTM kimliği girilince sitede çerez bandı çıkar; GTM yalnız ziyaretçi analiz
 * veya pazarlama çerezine izin verince yüklenir (Google Consent Mode v2: izin durumu GTM'ye iletilir). Kimlik
 * boşsa izleme kodu ve bant yoktur (site izin gerektiren çerez kullanmaz).
 */
function CookieAnalyticsFields(props: {
  gtmContainerId: string | null;
  cookiePageId: string | null;
  disabled: boolean;
  errors: { gtm: string | undefined; cookie: string | undefined };
  onChange: (p: { gtmContainerId?: string | null; cookiePageId?: string | null }) => void;
}) {
  const can = useCan();
  const pages = useQuery({
    queryKey: ["pages", "legal-options"],
    queryFn: () =>
      get<{ items: { id: string; title: string | null; isActive: boolean }[] }>(
        "/pages?limit=100&sort=title_asc",
      ),
    enabled: can("content.view"),
  });
  const gtm = props.gtmContainerId ?? "";
  return (
    <div className="stack">
      <div className="grid grid-2">
        <TextField
          label="GTM kapsayıcı kimliği"
          placeholder="GTM-XXXXXXX"
          value={gtm}
          maxLength={20}
          spellCheck={false}
          autoComplete="off"
          disabled={props.disabled}
          error={props.errors.gtm}
          hint="Tag Manager > Yönetici > Kapsayıcı kimliği. Boş bırakırsanız izleme kapalı olur."
          onChange={(e) => props.onChange({ gtmContainerId: e.target.value.toUpperCase() })}
        />
        {can("content.view") ? (
          <SelectField
            label="Çerez politikası sayfası"
            value={props.cookiePageId ?? ""}
            disabled={props.disabled || pages.isPending}
            error={props.errors.cookie}
            onChange={(e) => props.onChange({ cookiePageId: e.target.value || null })}
            hint="Çerez bandındaki bağlantı. Seçilmezse KVKK aydınlatma metni kullanılır."
            options={[
              { value: "", label: "— KVKK aydınlatma metni kullanılsın —" },
              ...(pages.data?.items ?? []).map((p) => ({
                value: p.id,
                label: `${p.title ?? "(başlıksız)"}${p.isActive ? "" : " (taslak — yayında değil)"}`,
              })),
            ]}
          />
        ) : null}
      </div>
      <p className="muted">
        {gtm
          ? "Sitede çerez bandı gösterilir: ziyaretçi Kabul et, Reddet veya Tercihler (analiz / pazarlama) seçer. GTM yalnız izin verildiğinde yüklenir ve izin durumu Consent Mode v2 ile GTM'ye iletilir; etiketlerinizi (GA4, Google Ads, Meta Pixel) GTM içinden yönetin."
          : "GTM kimliği girilmediği sürece sitede izleme kodu ve çerez bandı yoktur (site yalnız zorunlu tercih kayıtlarını kullanır)."}
      </p>
    </div>
  );
}

/** Villa sayfasındaki özellik ikonlarının rengi ve boyutu; önizleme sitedeki görünümle aynı. */
function FeatureIconStyleFields({
  color,
  size,
  disabled,
  errors,
  onChange,
}: {
  color: string | null;
  size: number | null;
  disabled: boolean;
  errors: { color?: string | undefined; size?: string | undefined };
  onChange: (p: { featureIconColor?: string | null; featureIconSize?: number | null }) => void;
}) {
  const c = color ?? DEFAULT_FEATURE_ICON_STYLE.color;
  const px = size ?? DEFAULT_FEATURE_ICON_STYLE.size;
  return (
    <div className="icon-style">
      <div className="grid grid-3">
        <Field label="İkon rengi" error={errors.color} hint="Boş bırakılırsa varsayılan gri.">
          {(p) => (
            <span className="color-input">
              <input
                type="color"
                aria-label="Renk seç"
                value={c}
                disabled={disabled}
                onChange={(e) => onChange({ featureIconColor: e.target.value })}
              />
              <input
                {...p}
                value={color ?? ""}
                placeholder={DEFAULT_FEATURE_ICON_STYLE.color}
                maxLength={7}
                disabled={disabled}
                onChange={(e) => onChange({ featureIconColor: e.target.value.trim() || null })}
              />
            </span>
          )}
        </Field>
        <TextField
          label="İkon boyutu (px, 16–48)"
          type="number"
          min={16}
          max={48}
          value={size ?? ""}
          placeholder={String(DEFAULT_FEATURE_ICON_STYLE.size)}
          error={errors.size}
          disabled={disabled}
          onChange={(e) =>
            onChange({ featureIconSize: e.target.value === "" ? null : Number(e.target.value) })
          }
        />
      </div>
      <div className="icon-style-preview" aria-label="Önizleme" role="img">
        {(["waves-ladder", "waves-horizontal", "flame", "wifi", "air-vent"] as const).map((k) => (
          <span key={k}>
            <svg
              width={px}
              height={px}
              viewBox="0 0 24 24"
              fill="none"
              stroke={/^#[0-9a-f]{6}$/i.test(c) ? c : DEFAULT_FEATURE_ICON_STYLE.color}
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
    </div>
  );
}
