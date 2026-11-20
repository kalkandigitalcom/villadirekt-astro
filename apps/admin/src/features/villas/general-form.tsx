import { useState, type FormEvent } from "react";
import {
  Button,
  Card,
  Checkbox,
  SelectField,
  TextAreaField,
  TextField,
} from "../../components/ui.tsx";
import { useCan } from "../../lib/auth.ts";
import { minorToAmount, parseAmount, amountToMinor } from "../../lib/format.ts";
import {
  CATALOG_KINDS,
  flattenRegions,
  nameOf,
  useCatalog,
  useLocales,
  useOwners,
  useRegions,
  type CatalogPath,
} from "./hooks.ts";
import type { VillaDetail } from "./types.ts";

const CURRENCIES = ["TRY", "EUR", "USD", "GBP"].map((c) => ({ value: c, label: c }));
const MONTHS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const IDS: Record<CatalogPath, "typeIds" | "featureIds" | "ruleIds" | "inclusionIds"> = {
  "villa-types": "typeIds",
  features: "featureIds",
  "house-rules": "ruleIds",
  "price-inclusions": "inclusionIds",
};

type Translation = VillaDetail["translations"][number];

/**
 * Villa belgesi: tek kayıtta (tek transaction) kaydedilir; `expectedRevision` ile iki kişinin aynı anda
 * kaydetmesi engellenir. Komisyon ve mülk sahibi ayrı yetki ister (API alan bazlı 403 döner).
 */
export function VillaGeneralForm({
  villa,
  onSave,
  busy,
  fieldErrors,
}: {
  villa: VillaDetail;
  onSave: (body: Record<string, unknown>) => void;
  busy: boolean;
  fieldErrors: Record<string, string>;
}) {
  const can = useCan();
  const regions = useRegions(can("regions.view"));
  const owners = useOwners(can("owners.view"));
  const locales = useLocales();
  const [v, setV] = useState(() => ({
    ...villa,
    cleaningFee: minorToAmount(villa.cleaningFeeMinor),
    deposit: minorToAmount(villa.depositMinor),
    poolHeatingFee: minorToAmount(villa.poolHeatingFeeMinor),
    prepaymentPercent: villa.prepaymentRateBp === null ? "" : String(villa.prepaymentRateBp / 100),
    commissionPercent: String(villa.commissionRateBp / 100),
    videosText: villa.videos.join("\n"),
  }));
  const [localError, setLocalError] = useState<string | null>(null);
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
  const err = (k: string) => fieldErrors[k];
  const intOrNull = (s: string | number | null) => (s === "" || s === null ? null : Number(s));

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
    onSave({
      expectedRevision: villa.revision,
      realTitle: v.realTitle ?? "",
      regionId: v.regionId,
      ownerId: v.ownerId,
      maxGuests: intOrNull(v.maxGuests),
      bedrooms: intOrNull(v.bedrooms),
      bathrooms: intOrNull(v.bathrooms),
      bedroomLayout: v.bedroomLayout,
      bathroomLayout: v.bathroomLayout,
      pricingCurrency: v.pricingCurrency,
      cleaningFeeMinor: cleaning ? amountToMinor(cleaning) : null,
      cleaningCurrency: v.cleaningCurrency,
      cleaningWaivedFromNights: intOrNull(v.cleaningWaivedFromNights),
      depositMinor: deposit ? amountToMinor(deposit) : null,
      depositCurrency: v.depositCurrency,
      poolHeatingFeeMinor: pool ? amountToMinor(pool) : null,
      poolHeatingCurrency: v.poolHeatingCurrency,
      poolHeatingMonths: v.poolHeatingMonths?.length ? v.poolHeatingMonths : null,
      minimumStayNights: intOrNull(v.minimumStayNights),
      prepaymentRateBp:
        v.prepaymentPercent === "" ? null : Math.round(Number(v.prepaymentPercent) * 100),
      commissionRateBp: Math.round(Number(v.commissionPercent) * 100),
      latitude: v.latitude === "" ? null : v.latitude,
      longitude: v.longitude === "" ? null : v.longitude,
      tourismDocumentNumber: v.tourismDocumentNumber || null,
      noindex: v.noindex,
      sortOrder: Number(v.sortOrder) || 0,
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
      pools: v.pools,
      distances: v.distances.filter((d) => d.title.trim() && d.distance.trim()),
      videos: v.videosText
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean),
    });
  };

  return (
    <form className="stack" onSubmit={submit} noValidate>
      {localError ? (
        <div className="alert alert-error" role="alert">
          {localError}
        </div>
      ) : null}
      {Object.keys(fieldErrors).length ? (
        <div className="alert alert-error" role="alert">
          {Object.entries(fieldErrors).map(([k, m]) => (
            <div key={k}>
              {k}: {m}
            </div>
          ))}
        </div>
      ) : null}
      <Card title="Temel bilgiler">
        <div className="grid grid-3">
          <TextField
            label="İç ad"
            value={v.realTitle ?? ""}
            error={err("realTitle")}
            onChange={(e) => up({ realTitle: e.target.value })}
          />
          <SelectField
            label="Bölge"
            value={v.regionId ?? ""}
            onChange={(e) => up({ regionId: e.target.value || null })}
            options={[
              { value: "", label: "Seçilmedi" },
              ...flattenRegions(regions.data ?? []).map((r) => ({ value: r.id, label: r.label })),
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
          <TextField
            label="Kapasite (kişi)"
            type="number"
            min={1}
            value={v.maxGuests ?? ""}
            onChange={(e) =>
              up({ maxGuests: e.target.value === "" ? null : Number(e.target.value) })
            }
          />
          <TextField
            label="Yatak odası"
            type="number"
            min={0}
            value={v.bedrooms ?? ""}
            onChange={(e) =>
              up({ bedrooms: e.target.value === "" ? null : Number(e.target.value) })
            }
          />
          <TextField
            label="Banyo"
            type="number"
            min={0}
            value={v.bathrooms ?? ""}
            onChange={(e) =>
              up({ bathrooms: e.target.value === "" ? null : Number(e.target.value) })
            }
          />
          <TextField
            label="KTB belge no"
            placeholder="07-1234"
            value={v.tourismDocumentNumber ?? ""}
            onChange={(e) => up({ tourismDocumentNumber: e.target.value })}
          />
          <TextField
            label="Enlem"
            value={v.latitude ?? ""}
            onChange={(e) => up({ latitude: e.target.value })}
          />
          <TextField
            label="Boylam"
            value={v.longitude ?? ""}
            onChange={(e) => up({ longitude: e.target.value })}
          />
          <TextField
            label="Sıra"
            type="number"
            min={0}
            value={v.sortOrder}
            onChange={(e) => up({ sortOrder: Number(e.target.value) })}
          />
        </div>
        <div style={{ marginTop: 8 }}>
          <Checkbox
            label="Arama motorlarından gizle (noindex)"
            checked={v.noindex}
            onChange={(x) => up({ noindex: x })}
          />
        </div>
      </Card>

      <Card title="Fiyatlama ve kurallar">
        <div className="grid grid-4">
          <SelectField
            label="Fiyat para birimi"
            value={v.pricingCurrency}
            onChange={(e) => up({ pricingCurrency: e.target.value })}
            options={CURRENCIES}
          />
          <TextField
            label="Minimum gece"
            type="number"
            min={1}
            value={v.minimumStayNights ?? ""}
            onChange={(e) =>
              up({ minimumStayNights: e.target.value === "" ? null : Number(e.target.value) })
            }
          />
          <TextField
            label="Ön ödeme % (boş = site ayarı)"
            inputMode="decimal"
            value={v.prepaymentPercent}
            onChange={(e) => up({ prepaymentPercent: e.target.value })}
          />
          <TextField
            label="Komisyon %"
            inputMode="decimal"
            value={v.commissionPercent}
            error={err("commissionRateBp")}
            disabled={!can("owners.update")}
            hint={can("owners.update") ? undefined : "Değiştirme yetkiniz yok"}
            onChange={(e) => up({ commissionPercent: e.target.value })}
          />
          <TextField
            label="Temizlik ücreti"
            inputMode="decimal"
            value={v.cleaningFee}
            onChange={(e) => up({ cleaningFee: e.target.value })}
          />
          <SelectField
            label="Temizlik para birimi"
            value={v.cleaningCurrency}
            onChange={(e) => up({ cleaningCurrency: e.target.value })}
            options={CURRENCIES}
          />
          <TextField
            label="Şu geceden itibaren temizlik ücretsiz"
            type="number"
            min={1}
            value={v.cleaningWaivedFromNights ?? ""}
            onChange={(e) =>
              up({
                cleaningWaivedFromNights: e.target.value === "" ? null : Number(e.target.value),
              })
            }
          />
          <TextField
            label="Hasar depozitosu"
            inputMode="decimal"
            value={v.deposit}
            onChange={(e) => up({ deposit: e.target.value })}
          />
          <SelectField
            label="Depozito para birimi"
            value={v.depositCurrency}
            onChange={(e) => up({ depositCurrency: e.target.value })}
            options={CURRENCIES}
          />
          <TextField
            label="Havuz ısıtma (gecelik)"
            inputMode="decimal"
            value={v.poolHeatingFee}
            onChange={(e) => up({ poolHeatingFee: e.target.value })}
          />
          <SelectField
            label="Havuz ısıtma para birimi"
            value={v.poolHeatingCurrency}
            onChange={(e) => up({ poolHeatingCurrency: e.target.value })}
            options={CURRENCIES}
          />
        </div>
        <fieldset style={{ border: 0, padding: 0, marginTop: 12 }}>
          <legend className="muted">Havuz ısıtma ayları</legend>
          <div className="row">
            {MONTHS.map((m, i) => (
              <Checkbox
                key={m}
                label={m}
                checked={(v.poolHeatingMonths ?? []).includes(i + 1)}
                onChange={(on) =>
                  up({
                    poolHeatingMonths: on
                      ? [...(v.poolHeatingMonths ?? []), i + 1].sort((a, b) => a - b)
                      : (v.poolHeatingMonths ?? []).filter((x) => x !== i + 1),
                  })
                }
              />
            ))}
          </div>
        </fieldset>
      </Card>

      <Card title="İçerik (dillere göre)">
        <div className="stack">
          {enabledLocales.map((locale) => (
            <fieldset
              key={locale}
              style={{ border: "1px solid var(--border)", borderRadius: 6, padding: 12 }}
            >
              <legend>
                <strong>{locale.toUpperCase()}</strong>
                {locale === locales.data?.defaultLocale ? " (varsayılan, zorunlu)" : ""}
              </legend>
              <div className="grid grid-2">
                <TextField
                  label="Başlık"
                  value={tr(locale)?.title ?? ""}
                  onChange={(e) => setTr(locale, { title: e.target.value })}
                />
                <TextField
                  label="Adres (slug)"
                  hint="Boş bırakılırsa başlıktan üretilir; değişirse eski adres yönlendirilir."
                  value={tr(locale)?.slug ?? ""}
                  onChange={(e) => setTr(locale, { slug: e.target.value })}
                />
                <TextField
                  label="Rozet"
                  value={tr(locale)?.badge ?? ""}
                  onChange={(e) => setTr(locale, { badge: e.target.value })}
                />
                <TextField
                  label="SEO başlığı"
                  value={tr(locale)?.seoTitle ?? ""}
                  onChange={(e) => setTr(locale, { seoTitle: e.target.value })}
                />
              </div>
              <TextAreaField
                label="Açıklama"
                rows={5}
                value={tr(locale)?.description ?? ""}
                onChange={(e) => setTr(locale, { description: e.target.value })}
              />
              <TextAreaField
                label="SEO açıklaması"
                rows={2}
                value={tr(locale)?.seoDescription ?? ""}
                onChange={(e) => setTr(locale, { seoDescription: e.target.value })}
              />
            </fieldset>
          ))}
        </div>
      </Card>

      <Card title="Sınıflandırma">
        <div className="grid grid-2">
          {CATALOG_KINDS.map((k) => (
            <CatalogPicker
              key={k.path}
              path={k.path}
              label={k.label}
              selected={v[IDS[k.path]]}
              onChange={(ids) => up({ [IDS[k.path]]: ids } as Partial<typeof v>)}
            />
          ))}
        </div>
      </Card>

      <Card title="Havuzlar, mesafeler, videolar">
        <div className="stack">
          {v.pools.map((p, i) => (
            <div key={i} className="grid grid-4">
              <SelectField
                label="Havuz"
                value={p.kind}
                onChange={(e) =>
                  up({
                    pools: v.pools.map((x, j) =>
                      j === i ? { ...x, kind: e.target.value as typeof p.kind } : x,
                    ),
                  })
                }
                options={[
                  { value: "main", label: "Ana havuz" },
                  { value: "indoor", label: "Kapalı havuz" },
                  { value: "child", label: "Çocuk havuzu" },
                ]}
              />
              <TextField
                label="En (m)"
                inputMode="decimal"
                value={p.widthM ?? ""}
                onChange={(e) =>
                  up({
                    pools: v.pools.map((x, j) =>
                      j === i
                        ? { ...x, widthM: e.target.value === "" ? null : Number(e.target.value) }
                        : x,
                    ),
                  })
                }
              />
              <TextField
                label="Boy (m)"
                inputMode="decimal"
                value={p.lengthM ?? ""}
                onChange={(e) =>
                  up({
                    pools: v.pools.map((x, j) =>
                      j === i
                        ? { ...x, lengthM: e.target.value === "" ? null : Number(e.target.value) }
                        : x,
                    ),
                  })
                }
              />
              <div className="row" style={{ alignItems: "flex-end" }}>
                <Checkbox
                  label="Korunaklı"
                  checked={p.sheltered}
                  onChange={(on) =>
                    up({ pools: v.pools.map((x, j) => (j === i ? { ...x, sheltered: on } : x)) })
                  }
                />
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => up({ pools: v.pools.filter((_, j) => j !== i) })}
                >
                  Kaldır
                </Button>
              </div>
            </div>
          ))}
          {v.pools.length < 3 ? (
            <Button
              size="sm"
              onClick={() =>
                up({
                  pools: [
                    ...v.pools,
                    {
                      kind: "main",
                      poolType: null,
                      widthM: null,
                      lengthM: null,
                      depthM: null,
                      sheltered: false,
                    },
                  ],
                })
              }
            >
              Havuz ekle
            </Button>
          ) : null}
          {v.distances.map((d, i) => (
            <div key={`d${i}`} className="grid grid-3">
              <TextField
                label="Yer"
                value={d.title}
                onChange={(e) =>
                  up({
                    distances: v.distances.map((x, j) =>
                      j === i ? { ...x, title: e.target.value } : x,
                    ),
                  })
                }
              />
              <TextField
                label="Mesafe"
                value={d.distance}
                onChange={(e) =>
                  up({
                    distances: v.distances.map((x, j) =>
                      j === i ? { ...x, distance: e.target.value } : x,
                    ),
                  })
                }
              />
              <div className="row" style={{ alignItems: "flex-end" }}>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => up({ distances: v.distances.filter((_, j) => j !== i) })}
                >
                  Kaldır
                </Button>
              </div>
            </div>
          ))}
          <Button
            size="sm"
            onClick={() => up({ distances: [...v.distances, { title: "", distance: "" }] })}
          >
            Mesafe ekle
          </Button>
          <TextAreaField
            label="YouTube videoları (her satıra bir bağlantı)"
            rows={3}
            value={v.videosText}
            onChange={(e) => up({ videosText: e.target.value })}
          />
        </div>
      </Card>

      <div className="form-actions">
        <Button type="submit" variant="primary" busy={busy} disabled={!canEdit}>
          Kaydet
        </Button>
      </div>
    </form>
  );
}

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
  return (
    <fieldset style={{ border: "1px solid var(--border)", borderRadius: 6, padding: 12 }}>
      <legend>{label}</legend>
      {q.isPending ? (
        <span className="muted">Yükleniyor…</span>
      ) : q.isError ? (
        <span className="muted">Liste alınamadı.</span>
      ) : (q.data ?? []).length === 0 ? (
        <span className="muted">Kayıt yok.</span>
      ) : (
        <div className="row">
          {(q.data ?? []).map((i) => (
            <Checkbox
              key={i.id}
              label={nameOf(i.translations)}
              checked={selected.includes(i.id)}
              onChange={(on) =>
                onChange(on ? [...selected, i.id] : selected.filter((x) => x !== i.id))
              }
            />
          ))}
        </div>
      )}
    </fieldset>
  );
}
