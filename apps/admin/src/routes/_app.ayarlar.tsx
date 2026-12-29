import { createFileRoute } from "@tanstack/react-router";
import { Fragment, useEffect, useRef } from "react";
import { z } from "zod";
import { Icon, type IconName } from "../components/icon.tsx";
import { PageHeader, RequirePermission, guarded } from "../components/layout.tsx";
import { SettingsTab, isFormPart } from "../features/settings/form.tsx";
import { LogosTab, PhotosTab } from "../features/settings/images.tsx";
import { PaidFeaturesTab } from "../features/settings/paid.tsx";
import { AccountsTab, MethodsTab } from "../features/settings/payments.tsx";
import { RatesTab } from "../features/settings/rates.tsx";
import { TrackingTab } from "../features/settings/tracking-tab.tsx";
import { useCan, useMe } from "../lib/auth.ts";

const TABS = [
  "genel",
  "kurallar",
  "yazilar",
  "logo",
  "gorseller",
  "gorunum",
  "diller",
  "analiz",
  "odeme",
  "hesaplar",
  "kurlar",
  "ucretli",
] as const;
type Tab = (typeof TABS)[number];
export const Route = createFileRoute("/_app/ayarlar")({
  validateSearch: z.object({ tab: z.enum(TABS).optional() }),
  component: guarded(["settings.view", "payments.view"], SettingsPage),
});

type Seen = (can: ReturnType<typeof useCan>, superAdmin: boolean) => boolean;
const site: Seen = (c) => c("settings.view");
const money: Seen = (c) => c("payments.view");
/** Bölümler: iş sırasına göre gruplu. */
const GROUPS: {
  title: string;
  items: { value: Tab; label: string; desc: string; icon: IconName; visible: Seen }[];
}[] = [
  {
    title: "Site",
    items: [
      {
        value: "genel",
        label: "Site bilgileri",
        desc: "İletişim, sosyal medya, e-posta",
        icon: "phone",
        visible: site,
      },
      {
        value: "kurallar",
        label: "Rezervasyon kuralları",
        desc: "Ön ödeme, süre, para birimi",
        icon: "calendar",
        visible: site,
      },
      {
        value: "yazilar",
        label: "Site yazıları",
        desc: "Ana sayfa, çalışma saatleri, Google",
        icon: "heading",
        visible: site,
      },
      {
        value: "diller",
        label: "Diller",
        desc: "Ana dil ve açık diller",
        icon: "globe",
        visible: site,
      },
    ],
  },
  {
    title: "Görünüm",
    items: [
      {
        value: "logo",
        label: "Logo ve simgeler",
        desc: "Site ve panel logosu",
        icon: "star",
        visible: site,
      },
      {
        value: "gorseller",
        label: "Görseller",
        desc: "Ana sayfa ve paylaşım fotoğrafı",
        icon: "image",
        visible: site,
      },
      {
        value: "gorunum",
        label: "Filigran ve simge rengi",
        desc: "Villa fotoğrafı ve sayfası",
        icon: "sparkle",
        visible: site,
      },
    ],
  },
  {
    title: "Para",
    items: [
      {
        value: "odeme",
        label: "Ödeme yöntemleri",
        desc: "Kart, havale, PayPal, nakit",
        icon: "card",
        visible: money,
      },
      {
        value: "hesaplar",
        label: "Hesaplar",
        desc: "Banka ve Western Union",
        icon: "bank",
        visible: money,
      },
      {
        value: "kurlar",
        label: "Döviz kurları",
        desc: "Euro, dolar, sterlin",
        icon: "swap",
        visible: (c) => c("settings.view", "reservations.view"),
      },
    ],
  },
  {
    title: "Diğer",
    items: [
      {
        value: "analiz",
        label: "Analiz ve reklam",
        desc: "Google, Meta, TikTok",
        icon: "chart",
        visible: site,
      },
      {
        value: "ucretli",
        label: "Ücretli özellikler",
        desc: "Yalnız siz görürsünüz",
        icon: "lock",
        visible: (_c, superAdmin) => superAdmin,
      },
    ],
  },
];

function SettingsPage() {
  const can = useCan();
  const superAdmin = useMe().data?.isSuperAdmin ?? false;
  const navigate = Route.useNavigate();
  const { tab = can("settings.view") ? "genel" : "odeme" } = Route.useSearch();
  const go = (t: Tab) => void navigate({ search: { tab: t } });
  const nav = useRef<HTMLDivElement>(null);
  // Telefonda bölümler yana kayar: açık olan görünür kalsın.
  useEffect(() => {
    const el = nav.current?.querySelector<HTMLElement>("[aria-selected='true']");
    const box = nav.current;
    if (el && box) box.scrollLeft = el.offsetLeft - box.clientWidth / 2 + el.clientWidth / 2;
  }, [tab]);
  return (
    <RequirePermission perms={["settings.view", "payments.view"]}>
      <PageHeader title="Ayarlar" subtitle="Sitenin bilgileri, görünümü ve ödeme ayarları." />
      <div className="st">
        <nav aria-label="Ayar bölümleri">
          <div className="st-nav" role="tablist" aria-orientation="vertical" ref={nav}>
            {GROUPS.map((g) => {
              const items = g.items.filter((x) => x.visible(can, superAdmin));
              return items.length ? (
                <Fragment key={g.title}>
                  <span className="st-group" role="presentation">
                    {g.title}
                  </span>
                  {items.map((x) => (
                    <button
                      key={x.value}
                      type="button"
                      role="tab"
                      aria-selected={tab === x.value}
                      onClick={() => go(x.value)}
                    >
                      <Icon name={x.icon} size={19} />
                      <span>
                        <b>{x.label}</b>
                        <small>{x.desc}</small>
                      </span>
                    </button>
                  ))}
                </Fragment>
              ) : null;
            })}
          </div>
        </nav>
        <div className="st-main">
          {isFormPart(tab) ? (
            <RequirePermission perms={["settings.view"]}>
              <SettingsTab part={tab} onPart={go} />
            </RequirePermission>
          ) : null}
          {tab === "logo" || tab === "gorseller" || tab === "analiz" ? (
            <RequirePermission perms={["settings.view"]}>
              {tab === "logo" ? (
                <LogosTab />
              ) : tab === "gorseller" ? (
                <PhotosTab />
              ) : (
                <TrackingTab />
              )}
            </RequirePermission>
          ) : null}
          {tab === "odeme" || tab === "hesaplar" ? (
            <RequirePermission perms={["payments.view"]}>
              {tab === "odeme" ? <MethodsTab /> : <AccountsTab />}
            </RequirePermission>
          ) : null}
          {tab === "kurlar" ? <RatesTab /> : null}
          {tab === "ucretli" && superAdmin ? <PaidFeaturesTab /> : null}
        </div>
      </div>
    </RequirePermission>
  );
}
