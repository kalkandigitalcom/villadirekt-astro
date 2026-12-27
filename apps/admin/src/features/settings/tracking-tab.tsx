import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  TRACKING_FIELDS,
  trackingCode,
  type TrackingCodes,
  type TrackingKey,
} from "@villa/contracts";
import { useState, type FormEvent } from "react";
import { QueryView } from "../../components/states.tsx";
import { Badge, Button, Card, SelectField, TextField } from "../../components/ui.tsx";
import { ApiError, get, put } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { useAction } from "../../lib/mutation.ts";

interface TrackingSettings {
  updatedAt: string;
  gtmContainerId: string | null;
  cookiePageId: string | null;
  tracking?: TrackingCodes;
}

interface FieldInfo {
  key: TrackingKey;
  label: string;
  placeholder: string;
  /** Ne işe yarar + kod nerede. */
  hint: string;
}
const ANALYTICS: FieldInfo[] = [
  {
    key: "ga4Id",
    label: "Google Analytics",
    placeholder: "G-XXXXXXXXXX",
    hint: "Kaç kişi geldi, nereden geldi, hangi villaya baktı. Kod: Yönetici › Veri akışları › Ölçüm kimliği.",
  },
  {
    key: "clarityId",
    label: "Microsoft Clarity",
    placeholder: "ör. abcd1234ef",
    hint: "Ziyaretçinin nereye bastığını kayıt olarak gösterir. Kod: Settings › Overview › Project ID.",
  },
];
const ADS: FieldInfo[] = [
  {
    key: "metaPixelId",
    label: "Meta Pixel (Facebook ve Instagram)",
    placeholder: "ör. 123456789012345",
    hint: "Reklamdan gelenleri ölçer. Kod: Etkinlik Yöneticisi › Veri kaynakları › Pixel numarası.",
  },
  {
    key: "tiktokPixelId",
    label: "TikTok Pixel",
    placeholder: "ör. C4ABCDEFGH1234567890",
    hint: "TikTok reklamlarını ölçer. Kod: TikTok Ads › Events Manager › Pixel ID.",
  },
  {
    key: "googleAdsId",
    label: "Google Ads",
    placeholder: "AW-XXXXXXXXX",
    hint: "Google reklamlarını ölçer. Kod: Google Ads › Hedefler › Dönüşümler › Etiket kurulumu.",
  },
  {
    key: "googleAdsLabel",
    label: "Google Ads dönüşüm etiketi",
    placeholder: "ör. AbC-D_efG-h12_34-567",
    hint: "Rezervasyon ve teklif taleplerini reklamda saydırır. Aynı ekrandaki AW-…/ işaretinden sonraki kısım.",
  },
];
const VERIFY: FieldInfo[] = [
  {
    key: "googleVerification",
    label: "Google Search Console",
    placeholder: "Meta etiketini yapıştırın",
    hint: "Sitenin Google'da hangi aramalarda çıktığını görmek için. Doğrulama yöntemi: HTML etiketi.",
  },
  {
    key: "metaVerification",
    label: "Meta alan adı doğrulama",
    placeholder: "Meta etiketini yapıştırın",
    hint: "Meta'ya sitenin size ait olduğunu gösterir. İşletme Ayarları › Alan adları › Meta etiketi.",
  },
];
/** GTM içinden de kurulabilen araçlar: ikisi birden girilirse çift sayım uyarısı çıkar. */
const TOOLS: TrackingKey[] = ["ga4Id", "clarityId", "metaPixelId", "tiktokPixelId", "googleAdsId"];

export function TrackingTab() {
  const q = useQuery({
    queryKey: ["settings"],
    queryFn: () => get<TrackingSettings>("/settings"),
  });
  return (
    <QueryView query={q}>
      {(s) => <TrackingForm key={s.updatedAt} s={s} onReload={() => void q.refetch()} />}
    </QueryView>
  );
}

function TrackingForm({ s, onReload }: { s: TrackingSettings; onReload: () => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const ro = !can("settings.update");
  const [codes, setCodes] = useState<TrackingCodes>(s.tracking ?? {});
  const [gtm, setGtm] = useState(s.gtmContainerId ?? "");
  const [cookiePageId, setCookiePageId] = useState(s.cookiePageId);
  const save = useAction(
    () =>
      put<TrackingSettings>("/settings/tracking", {
        expectedUpdatedAt: s.updatedAt,
        gtmContainerId: gtm.trim() || null,
        cookiePageId: cookiePageId || null,
        tracking: Object.fromEntries(
          (Object.keys(TRACKING_FIELDS) as TrackingKey[]).map((k) => [k, codes[k]?.trim() || null]),
        ),
      }),
    { success: "Kaydedildi.", onSuccess: (r) => qc.setQueryData(["settings"], r) },
  );
  const conflict = save.error instanceof ApiError && save.error.isConflict;
  const pages = useQuery({
    queryKey: ["pages", "legal-options"],
    queryFn: () =>
      get<{ items: { id: string; title: string | null; isActive: boolean }[] }>(
        "/pages?limit=100&sort=title_asc",
      ),
    enabled: can("content.view"),
  });
  const field = ({ key, label, placeholder, hint }: FieldInfo) => {
    const raw = codes[key] ?? "";
    // Kod parçasının tamamı yapıştırılınca yalnız kod kalır.
    const change = (v: string) =>
      setCodes((x) => ({ ...x, [key]: (/[\s<>'"=(/]/.test(v) && trackingCode(key, v)) || v }));
    const bad = raw.trim() !== "" && trackingCode(key, raw) === undefined;
    return (
      <TextField
        key={key}
        label={label}
        placeholder={placeholder}
        hint={hint}
        value={raw}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="none"
        disabled={ro}
        error={
          save.fieldErrors[`tracking.${key}`] ??
          (bad && raw.trim().length > 8 ? TRACKING_FIELDS[key].error : undefined)
        }
        onChange={(e) => change(e.target.value)}
      />
    );
  };
  const active = TOOLS.filter((k) => codes[k]?.trim());
  const on = active.length + (gtm.trim() ? 1 : 0);
  const labels = [...ANALYTICS, ...ADS];
  return (
    <form
      className="stack"
      noValidate
      onSubmit={(e: FormEvent) => (e.preventDefault(), save.mutate(undefined))}
    >
      {conflict ? (
        <div className="alert alert-warning row" role="alert">
          {save.error?.message}
          <Button size="sm" onClick={() => (save.reset(), onReload())}>
            Güncel ayarları yükle
          </Button>
        </div>
      ) : null}
      <div className="alert alert-info">
        {on > 0 ? (
          <>
            <Badge tone="success">{on} araç girili</Badge> Araçlar yalnız ziyaretçi çerez bandında
            izin verirse çalışır. Yeni bir araç eklerseniz ziyaretçilere izin yeniden sorulur.
          </>
        ) : (
          "Hiç araç girilmedi: sitede izleme kodu ve çerez bandı yoktur."
        )}
      </div>
      <Card title="Ziyaretçi ölçümü">
        <p className="muted small">
          Yalnız kodu yazabilir ya da size verilen kod parçasının tamamını yapıştırabilirsiniz. Boş
          bıraktığınız araç sitede çalışmaz.
        </p>
        <div className="grid grid-2">{ANALYTICS.map(field)}</div>
      </Card>
      <Card title="Reklam ölçümü">
        <div className="grid grid-2">{ADS.map(field)}</div>
        {codes.googleAdsId?.trim() && !codes.googleAdsLabel?.trim() ? (
          <p className="alert alert-warning" role="status">
            Dönüşüm etiketi boş: Google Ads siteye girenleri görür ama gelen talepleri saymaz.
          </p>
        ) : null}
      </Card>
      <Card title="Google Tag Manager">
        <div className="grid grid-2">
          <TextField
            label="GTM kapsayıcı kimliği"
            placeholder="GTM-XXXXXXX"
            value={gtm}
            maxLength={20}
            spellCheck={false}
            autoComplete="off"
            disabled={ro}
            error={save.fieldErrors["gtmContainerId"]}
            hint="Reklam ajansınız istemediyse boş bırakabilirsiniz; yukarıdaki kutular yeterlidir."
            onChange={(e) => setGtm(e.target.value.toUpperCase())}
          />
        </div>
        {gtm.trim() && active.length ? (
          <p className="alert alert-warning" role="status">
            {active.map((k) => labels.find((x) => x.key === k)?.label).join(", ")} yukarıda girili.
            Aynı aracı Tag Manager'ın içine de kurduysanız ziyaretler iki kez sayılır; birinden
            silin.
          </p>
        ) : null}
      </Card>
      <Card title="Site doğrulama">
        <p className="muted small">Bunlar ziyaretçiyi izlemez, çerez izni gerekmez.</p>
        <div className="grid grid-2">{VERIFY.map(field)}</div>
      </Card>
      {can("content.view") ? (
        <Card title="Çerez bandı">
          <div className="grid grid-2">
            <SelectField
              label="Çerez politikası sayfası"
              value={cookiePageId ?? ""}
              disabled={ro || pages.isPending}
              error={save.fieldErrors["cookiePageId"]}
              onChange={(e) => setCookiePageId(e.target.value || null)}
              hint="Çerez bandındaki bağlantı. Seçilmezse KVKK aydınlatma metni kullanılır."
              options={[
                { value: "", label: "— KVKK aydınlatma metni kullanılsın —" },
                ...(pages.data?.items ?? []).map((p) => ({
                  value: p.id,
                  label: `${p.title ?? "(başlıksız)"}${p.isActive ? "" : " (taslak — yayında değil)"}`,
                })),
              ]}
            />
          </div>
        </Card>
      ) : null}
      <Card title="Araçlara kendiliğinden bildirilenler">
        <p className="muted">
          Rezervasyon talebi, teklif isteği, iletişim mesajı, WhatsApp tıklaması ve telefon
          tıklaması. Google Ads'e yalnız rezervasyon ve teklif talepleri gider. Misafirin adı,
          e-postası ve telefonu gönderilmez.
        </p>
      </Card>
      {!ro ? (
        <div className="form-actions row">
          <Button type="submit" variant="primary" className="btn-cta" busy={save.isPending}>
            Kaydet
          </Button>
        </div>
      ) : null}
    </form>
  );
}
