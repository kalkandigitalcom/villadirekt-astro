import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { z } from "zod";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { DataTable } from "../components/table.tsx";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Modal,
  SelectField,
  Tabs,
  TextField,
} from "../components/ui.tsx";
import { methodLabel, usePaymentMethods } from "../features/reservations/hooks.ts";
import type { PaymentMethodOption } from "../features/reservations/types.ts";
import { AssetPicker, type AssetView } from "../features/content/asset-picker.tsx";
import { useLocales } from "../features/villas/hooks.ts";
import { ApiError, del, get, patch, post, put } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDateTime, PAYMENT_METHOD } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";

type Tab = "genel" | "gorseller" | "diller" | "odeme" | "hesaplar" | "kurlar";
export const Route = createFileRoute("/_app/ayarlar")({
  validateSearch: z.object({
    tab: z.enum(["genel", "gorseller", "diller", "odeme", "hesaplar", "kurlar"]).optional(),
  }),
  component: guarded(["settings.view", "payments.view"], SettingsPage),
});

function SettingsPage() {
  const can = useCan();
  const navigate = Route.useNavigate();
  const fallback: Tab = can("settings.view") ? "genel" : "odeme";
  const { tab = fallback } = Route.useSearch();
  return (
    <RequirePermission perms={["settings.view", "payments.view"]}>
      <PageHeader title="Ayarlar" />
      <Tabs<Tab>
        value={tab}
        onChange={(t) => void navigate({ search: { tab: t } })}
        tabs={[
          { value: "genel", label: "Genel", hidden: !can("settings.view") },
          { value: "gorseller", label: "Görseller", hidden: !can("settings.view") },
          { value: "diller", label: "Diller", hidden: !can("settings.view") },
          { value: "odeme", label: "Ödeme yöntemleri", hidden: !can("payments.view") },
          { value: "hesaplar", label: "Banka / WU hesapları", hidden: !can("payments.view") },
          {
            value: "kurlar",
            label: "Döviz kurları",
            hidden: !can("settings.view", "reservations.view"),
          },
        ]}
      />
      {tab === "gorseller" ? (
        <RequirePermission perms={["settings.view"]}>
          <SiteImagesTab />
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
    </RequirePermission>
  );
}

interface Settings {
  updatedAt: string;
  siteName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  contactAddress: string | null;
  mailFromAddress: string | null;
  mailFromName: string | null;
  defaultLocale: string;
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
  translations: Record<string, string | null>[];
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
        mailFromAddress: f.mailFromAddress || null,
        mailFromName: f.mailFromName || null,
        defaultLocale: f.defaultLocale,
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
            onChange={(e) => up({ contactPhone: e.target.value })}
          />
          <TextField
            label="Adres"
            value={f.contactAddress ?? ""}
            disabled={ro}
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
            onChange={(e) => up({ mailFromName: e.target.value })}
          />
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
      <Card title="Anasayfa ve filigran">
        <div className="grid grid-3">
          <TextField
            label="Birincil buton bağlantısı"
            value={f.heroPrimaryCtaHref ?? ""}
            disabled={ro}
            onChange={(e) => up({ heroPrimaryCtaHref: e.target.value })}
          />
          <TextField
            label="İkincil buton bağlantısı"
            value={f.heroSecondaryCtaHref ?? ""}
            disabled={ro}
            onChange={(e) => up({ heroSecondaryCtaHref: e.target.value })}
          />
          <SelectField
            label="Filigran konumu"
            value={f.watermarkPosition ?? ""}
            disabled={ro}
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
            onChange={(e) =>
              up({ watermarkSizePercent: e.target.value === "" ? null : Number(e.target.value) })
            }
          />
          <TextField
            label="Filigran opaklığı (0,05–1)"
            inputMode="decimal"
            value={f.watermarkOpacity ?? ""}
            disabled={ro}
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
      <Card title="Dil bazlı metinler">
        {enabled.map((l) => (
          <fieldset
            key={l.code}
            style={{
              border: "1px solid var(--border)",
              borderRadius: 6,
              padding: 12,
              marginBottom: 12,
            }}
          >
            <legend>{l.code.toUpperCase()}</legend>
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
                  onChange={(e) => setTr(l.code, k as string, e.target.value)}
                />
              ))}
            </div>
          </fieldset>
        ))}
      </Card>
      <p className="muted">
        Son kayıt: {formatDateTime(s.updatedAt)}. API anahtarları burada değil, sunucu ortam
        değişkenlerindedir.
      </p>
      {!ro ? (
        <div className="form-actions">
          <Button type="submit" variant="primary" busy={save.isPending}>
            Kaydet
          </Button>
        </div>
      ) : null}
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

function MethodDialog({
  method,
  onClose,
}: {
  method: PaymentMethodOption | null;
  onClose: () => void;
}) {
  const [f, setF] = useState({
    type: method?.type ?? "bank_transfer",
    isActive: method?.isActive ?? true,
    tr: method?.translations.find((t) => t.locale === "tr")?.name ?? "",
    en: method?.translations.find((t) => t.locale === "en")?.name ?? "",
  });
  const body = () => ({
    type: f.type,
    isActive: f.isActive,
    translations: [{ locale: "tr", name: f.tr }, ...(f.en ? [{ locale: "en", name: f.en }] : [])],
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
          <Button variant="primary" busy={m.isPending} onClick={() => m.mutate(undefined)}>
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
        <TextField
          label="Ad (TR)"
          value={f.tr}
          error={m.fieldErrors["translations.0.name"] ?? m.fieldErrors["translations"]}
          onChange={(e) => setF({ ...f, tr: e.target.value })}
        />
        <TextField
          label="Ad (EN)"
          value={f.en}
          onChange={(e) => setF({ ...f, en: e.target.value })}
        />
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
  | "watermarkLogo";
const IMAGE_SLOTS: { key: ImageKey; label: string; purpose: string; hint: string }[] = [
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
  {
    key: "watermarkLogo",
    label: "Filigran logosu",
    purpose: "watermark_logo",
    hint: "Villa görsellerine eklenir (Genel sekmesinde açılır).",
  },
];

/** Site görselleri: her biri medya varlığı (ADR 0016). Kaydedince eski görsel silinir; site önbelleği yenilenir. */
function SiteImagesTab() {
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
      onSuccess: (r) => qc.setQueryData(["settings", "images"], r),
    },
  );
  return (
    <QueryView query={q}>
      {(d) => (
        <Card title="Site görselleri">
          <div className="card-body grid grid-2">
            {IMAGE_SLOTS.map((slot) => (
              <AssetPicker
                key={slot.key}
                label={slot.label}
                purpose={slot.purpose}
                hint={slot.hint}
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
