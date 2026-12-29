import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { BRANDING_KEY } from "../../components/brand-mark.tsx";
import type { IconName } from "../../components/icon.tsx";
import { QueryView } from "../../components/states.tsx";
import { get, put } from "../../lib/api.ts";
import { useCan } from "../../lib/auth.ts";
import { useAction } from "../../lib/mutation.ts";
import { AssetPicker, type AssetView } from "../content/asset-picker.tsx";
import { Box, DeleteDialog } from "./shared.tsx";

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
interface ImageSlot {
  key: ImageKey;
  label: string;
  purpose: string;
  hint: string;
  darkPreview?: boolean;
}

const SITE_LOGOS: ImageSlot[] = [
  {
    key: "siteLogo",
    label: "Site logosu",
    purpose: "site_logo",
    hint: "Sitenin üstünde görünür. Arka planı saydam PNG yükleyin.",
  },
  {
    key: "footerLogo",
    label: "Sitenin altındaki logo",
    purpose: "footer_logo",
    hint: "Koyu zeminde durur, açık renkli logo yükleyin.",
    darkPreview: true,
  },
  {
    key: "favicon",
    label: "Tarayıcı sekmesindeki simge",
    purpose: "favicon",
    hint: "Kare görsel, 512 × 512 olursa en iyisi. Telefonun ana ekranına eklenince de bu görünür.",
  },
  {
    key: "watermarkLogo",
    label: "Filigran logosu",
    purpose: "watermark_logo",
    hint: "Villa fotoğraflarının üstüne işlenir. “Filigran ve simge rengi” bölümünden açılır.",
  },
];
const PANEL_LOGOS: ImageSlot[] = [
  {
    key: "adminLogoLight",
    label: "Panel logosu, açık tema",
    purpose: "admin_logo",
    hint: "Koyu renkli logo. Arka planı saydam PNG yükleyin.",
  },
  {
    key: "adminLogo",
    label: "Panel logosu, koyu tema",
    purpose: "admin_logo",
    hint: "Beyaz logo. Arka planı saydam PNG yükleyin.",
    darkPreview: true,
  },
  {
    key: "adminIcon",
    label: "Panelin sekme simgesi",
    purpose: "admin_icon",
    hint: "Kare görsel, en az 32 × 32.",
  },
];
const PHOTOS: ImageSlot[] = [
  {
    key: "heroBackground",
    label: "Ana sayfanın büyük fotoğrafı",
    purpose: "hero_background",
    hint: "Siteyi açınca ilk görülen fotoğraf. Geniş ve yatay olsun, en az 1920 piksel.",
  },
  {
    key: "pageHeroBackground",
    label: "Diğer sayfaların üst fotoğrafı",
    purpose: "page_hero_background",
    hint: "Başlık bu fotoğrafın üstüne yazılır.",
  },
  {
    key: "defaultOgImage",
    label: "WhatsApp ve Facebook paylaşım fotoğrafı",
    purpose: "og_image",
    hint: "Site bağlantısı paylaşılınca görünür. 1200 × 630 olursa en iyisi.",
  },
];

type Images = Record<ImageKey, AssetView | null>;
export const useSiteImages = () =>
  useQuery({
    queryKey: ["settings", "images"],
    queryFn: () => get<Images>("/settings/images"),
  });

export function LogosTab() {
  return (
    <>
      <Slots
        icon="star"
        title="Site"
        text="Misafirin gördüğü logo ve simgeler."
        slots={SITE_LOGOS}
      />
      <Slots
        icon="home"
        title="Yönetim paneli"
        text="Menüde ve giriş ekranında görünür. Boşsa yazı çıkar."
        slots={PANEL_LOGOS}
      />
    </>
  );
}
export function PhotosTab() {
  return (
    <Slots
      photos
      icon="image"
      title="Site fotoğrafları"
      text="Yüklediğiniz fotoğraf hemen siteye geçer."
      slots={PHOTOS}
    />
  );
}

/** Her görsel seçilince hemen kaydolur; eskisi silinir ve site yenilenir. */
function Slots({
  icon,
  title,
  text,
  slots,
  photos = false,
}: {
  icon: IconName;
  title: string;
  text: string;
  slots: ImageSlot[];
  photos?: boolean;
}) {
  const can = useCan();
  const qc = useQueryClient();
  const q = useSiteImages();
  const [gone, setGone] = useState<ImageSlot | null>(null);
  const save = useAction(
    (body: Record<string, string | null>) => put<Images>("/settings/images", body),
    {
      success: "Görsel kaydedildi.",
      onSuccess: (r) => {
        setGone(null);
        qc.setQueryData(["settings", "images"], r);
        void qc.invalidateQueries({ queryKey: BRANDING_KEY });
      },
    },
  );
  return (
    <Box icon={icon} title={title} text={text}>
      <QueryView query={q}>
        {(d) => (
          <div className={`st-slots ${photos ? "is-photos" : ""}`}>
            {slots.map((slot) => (
              <div key={slot.key} className={d[slot.key] ? "" : "is-empty"}>
                <AssetPicker
                  noAlt={!photos}
                  label={slot.label}
                  purpose={slot.purpose}
                  hint={slot.hint}
                  darkPreview={slot.darkPreview}
                  value={d[slot.key]}
                  disabled={!can("settings.update") || save.isPending}
                  onChange={(a) =>
                    a ? save.mutate({ [`${slot.key}AssetId`]: a.id }) : setGone(slot)
                  }
                />
              </div>
            ))}
          </div>
        )}
      </QueryView>
      {gone ? (
        <DeleteDialog
          title={`${gone.label} kaldırılsın mı?`}
          confirm="Kaldır"
          busy={save.isPending}
          onClose={() => setGone(null)}
          onConfirm={() => save.mutate({ [`${gone.key}AssetId`]: null })}
        >
          Görsel hemen kalkar ve silinir. Geri koymak için yeniden yüklemeniz gerekir.
        </DeleteDialog>
      ) : null}
    </Box>
  );
}
