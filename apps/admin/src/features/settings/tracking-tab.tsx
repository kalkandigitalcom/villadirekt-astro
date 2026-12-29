import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  TRACKING_FIELDS,
  trackingCode,
  type TrackingCodes,
  type TrackingKey,
} from "@villa/contracts";
import { useState, type FormEvent } from "react";
import { Icon } from "../../components/icon.tsx";
import { QueryView } from "../../components/states.tsx";
import { SelectField, TextField } from "../../components/ui.tsx";
import { ApiError, get, put } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { useAction } from "../../lib/mutation.ts";
import { pageOption, useLegalPages } from "./form.tsx";
import { Box, Conflict, LeaveGuard, SaveBar } from "./shared.tsx";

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
  /** Ne işe yarar. */
  hint: string;
  /** Kod, aracın kendi sitesinde nerede. */
  where: string;
}
const ANALYTICS: FieldInfo[] = [
  {
    key: "ga4Id",
    label: "Google Analytics",
    placeholder: "G-XXXXXXXXXX",
    hint: "Kaç kişi geldi, nereden geldi, hangi villaya baktı.",
    where: "Yönetici › Veri akışları › Ölçüm kimliği.",
  },
  {
    key: "clarityId",
    label: "Microsoft Clarity",
    placeholder: "ör. abcd1234ef",
    hint: "Ziyaretçinin nereye bastığını kayıt olarak gösterir.",
    where: "Settings › Overview › Project ID.",
  },
];
const ADS: FieldInfo[] = [
  {
    key: "metaPixelId",
    label: "Meta Pixel (Facebook ve Instagram)",
    placeholder: "ör. 123456789012345",
    hint: "Reklamdan gelenleri ölçer.",
    where: "Etkinlik Yöneticisi › Veri kaynakları › Pixel numarası.",
  },
  {
    key: "tiktokPixelId",
    label: "TikTok Pixel",
    placeholder: "ör. C4ABCDEFGH1234567890",
    hint: "TikTok reklamlarını ölçer.",
    where: "TikTok Ads › Events Manager › Pixel ID.",
  },
  {
    key: "googleAdsId",
    label: "Google Ads",
    placeholder: "AW-XXXXXXXXX",
    hint: "Google reklamlarını ölçer.",
    where: "Google Ads › Hedefler › Dönüşümler › Etiket kurulumu.",
  },
  {
    key: "googleAdsLabel",
    label: "Google Ads dönüşüm etiketi",
    placeholder: "ör. AbC-D_efG-h12_34-567",
    hint: "Rezervasyon ve teklif taleplerini reklamda saydırır.",
    where: "Google Ads’te aynı ekranda, AW-…/ işaretinden sonraki kısım.",
  },
];
const VERIFY: FieldInfo[] = [
  {
    key: "googleVerification",
    label: "Google Search Console",
    placeholder: "Size verilen satırı yapıştırın",
    hint: "Sitenin Google'da hangi aramalarda çıktığını görmek için.",
    where: "Doğrulama yöntemi olarak “HTML etiketi”ni seçin, çıkan satırı kopyalayın.",
  },
  {
    key: "metaVerification",
    label: "Meta alan adı doğrulama",
    placeholder: "Size verilen satırı yapıştırın",
    hint: "Meta'ya sitenin size ait olduğunu gösterir.",
    where: "İşletme Ayarları › Alan adları › Meta etiketi.",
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
  const start = {
    codes: JSON.stringify(s.tracking ?? {}),
    gtm: s.gtmContainerId ?? "",
    page: s.cookiePageId,
  };
  const [saved, setSaved] = useState(false);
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
    {
      success: "Kaydedildi.",
      onSuccess: (r) => (setSaved(true), qc.setQueryData(["settings"], r)),
    },
  );
  const dirty =
    !ro &&
    !saved &&
    (JSON.stringify(codes) !== start.codes || gtm !== start.gtm || cookiePageId !== start.page);
  const undo = () => {
    save.reset();
    setCodes(s.tracking ?? {});
    setGtm(start.gtm);
    setCookiePageId(start.page);
  };
  const conflict = save.error instanceof ApiError && save.error.isConflict;
  const pages = useLegalPages();
  const field = ({ key, label, placeholder, hint, where }: FieldInfo) => {
    const raw = codes[key] ?? "";
    // Kod parçasının tamamı yapıştırılınca yalnız kod kalır.
    const change = (v: string) =>
      setCodes((x) => ({ ...x, [key]: (/[\s<>'"=(/]/.test(v) && trackingCode(key, v)) || v }));
    const bad = raw.trim() !== "" && trackingCode(key, raw) === undefined;
    return (
      <div key={key} className={`st-tool ${raw.trim() && !bad ? "is-on" : ""}`}>
        <span className="st-dot">{bad ? "Kod eksik" : raw.trim() ? "Girildi" : "Boş"}</span>
        <TextField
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
        <p className="st-where">
          <b>Kod nerede?</b> {where}
        </p>
      </div>
    );
  };
  const active = TOOLS.filter((k) => codes[k]?.trim());
  const on = active.length + (gtm.trim() ? 1 : 0);
  const labels = [...ANALYTICS, ...ADS];
  const names = active.map((k) => labels.find((x) => x.key === k)?.label).join(", ");
  return (
    <form
      className="st-form"
      noValidate
      onSubmit={(e: FormEvent) => (e.preventDefault(), save.mutate(undefined))}
    >
      <LeaveGuard dirty={dirty} />
      {conflict ? (
        <Conflict
          message={save.error?.message ?? ""}
          onReload={() => (setSaved(true), save.reset(), onReload())}
        />
      ) : null}
      <div className={`st-sum ${on ? "is-on" : ""}`}>
        <Icon name="chart" size={26} />
        <div>
          <h2>{on ? `${on} araç girili` : "Hiç araç girilmedi"}</h2>
          <p>
            {on
              ? "Araçlar yalnız ziyaretçi çerez bandında izin verirse çalışır. Yeni bir araç eklerseniz ziyaretçilere izin yeniden sorulur."
              : "Sitede ziyaretçi ölçümü ve çerez bandı yok. Aşağıya bir kod girince ikisi de açılır."}
          </p>
        </div>
      </div>
      <Box
        icon="chart"
        title="Ziyaretçi ölçümü"
        text="Yalnız kodu yazın ya da size verilen parçanın tamamını yapıştırın, içinden kodu biz ayırırız."
      >
        <div className="st-tools">{ANALYTICS.map(field)}</div>
      </Box>
      <Box
        icon="tag"
        title="Reklam ölçümü"
        text="Rezervasyon talebi, teklif isteği, mesaj, WhatsApp ve telefon tıklaması bildirilir. Misafirin adı, e-postası ve telefonu gönderilmez."
      >
        <div className="st-tools">{ADS.map(field)}</div>
        {codes.googleAdsId?.trim() && !codes.googleAdsLabel?.trim() ? (
          <p className="alert alert-warning" role="status">
            Dönüşüm etiketi boş: Google Ads siteye girenleri görür ama gelen talepleri saymaz.
          </p>
        ) : null}
      </Box>
      <Box
        icon="link"
        title="Google Tag Manager"
        text="Reklam ajansınız istemediyse boş bırakın, yukarıdaki kutular yeter."
      >
        <TextField
          label="Google Tag Manager kodu"
          placeholder="GTM-XXXXXXX"
          value={gtm}
          maxLength={20}
          spellCheck={false}
          autoComplete="off"
          disabled={ro}
          error={save.fieldErrors["gtmContainerId"]}
          onChange={(e) => setGtm(e.target.value.toUpperCase())}
        />
        {gtm.trim() && active.length ? (
          <p className="alert alert-warning" role="status">
            {names} yukarıda girili. Aynı aracı Tag Manager’ın içine de kurduysanız ziyaretler iki
            kez sayılır, birinden silin.
          </p>
        ) : null}
      </Box>
      <Box
        icon="check"
        title="Sitenin size ait olduğunu gösterme"
        text="Bunlar ziyaretçiyi izlemez, çerez izni gerekmez."
      >
        <div className="st-tools">{VERIFY.map(field)}</div>
      </Box>
      {can("content.view") ? (
        <Box
          icon="page"
          title="Çerez bandı"
          text="Banttaki “ayrıntılar” bağlantısı hangi sayfaya gitsin?"
        >
          <SelectField
            label="Çerez politikası sayfası"
            value={cookiePageId ?? ""}
            disabled={ro || pages.isPending}
            error={save.fieldErrors["cookiePageId"]}
            onChange={(e) => setCookiePageId(e.target.value || null)}
            options={[
              { value: "", label: "Gizlilik (KVKK) sayfası kullanılsın" },
              ...(pages.data?.items ?? []).map(pageOption),
            ]}
          />
        </Box>
      ) : null}
      <SaveBar dirty={dirty} busy={save.isPending} onUndo={undo} />
    </form>
  );
}
