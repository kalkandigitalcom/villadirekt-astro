import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ConfirmDialog } from "../components/confirm.tsx";
import { Icon } from "../components/icon.tsx";
import { QueryView } from "../components/states.tsx";
import { useToast } from "../components/toast.tsx";
import { TextField } from "../components/ui.tsx";
import { del, get, post } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { useAction } from "../lib/mutation.ts";

/**
 * iCal DIŞA AKTARMA KARTI — villanın dolu günlerini Airbnb/Booking'e vermek için gizli bağlantı.
 * Paylaşılan: rezervasyonlar ve elle kapatılan günler ("Dolu"). Paylaşılmayan: iCal ile gelenler, misafir bilgisi.
 * Bağlantı yenilenince eskisi hemen çalışmaz; kanallarda güncellenmesi gerekir.
 */
interface ExportLink {
  url: string | null;
  path: string;
  createdAt: string;
}

export function IcalExportCard({ villaId }: { villaId: string }) {
  const can = useCan();
  const toast = useToast();
  const manage = can("availability.update");
  const [asking, setAsking] = useState<"renew" | "close" | null>(null);
  const key = ["calendar", "ical-export", villaId];
  const q = useQuery({
    queryKey: key,
    queryFn: async () =>
      (await get<{ link: ExportLink | null }>(`/villas/${villaId}/ical-export`)).link,
  });
  const create = useAction(() => post(`/villas/${villaId}/ical-export`), {
    success: q.data ? "Takvim adresi değişti, eskisi artık çalışmaz." : "Takvim adresi hazır.",
    invalidate: [key],
    onSuccess: () => setAsking(null),
  });
  const remove = useAction(() => del(`/villas/${villaId}/ical-export`), {
    success: "Takvim adresi kapatıldı.",
    invalidate: [key],
    onSuccess: () => setAsking(null),
  });
  const link = q.data;
  const value = link ? (link.url ?? link.path) : "";
  return (
    <section className="tv-ch-out" aria-labelledby="ical-out-h">
      <h3 id="ical-out-h">Sizde dolan tarihler onlara gitsin</h3>
      <QueryView query={q}>
        {() =>
          link ? (
            <>
              <TextField
                label="Bu villanın takvim adresi"
                value={value}
                readOnly
                onFocus={(e) => e.currentTarget.select()}
              />
              <div className="fq-actions">
                <button
                  type="button"
                  className="is-draft"
                  onClick={() =>
                    void navigator.clipboard
                      ?.writeText(value)
                      .then(() => toast("success", "Kopyalandı."))
                  }
                >
                  <Icon name="copy" size={17} /> Kopyala
                </button>
                {manage ? (
                  <>
                    <button type="button" className="is-edit" onClick={() => setAsking("renew")}>
                      <Icon name="swap" size={17} /> Adresi değiştir
                    </button>
                    <button type="button" className="is-del" onClick={() => setAsking("close")}>
                      Kapat
                    </button>
                  </>
                ) : null}
              </div>
              <p>
                {link.url
                  ? "Airbnb veya Booking’de ilanınızın takvim ayarlarındaki “takvimi içe aktar” alanına yapıştırın."
                  : "Bu bilgisayarda deneme adresi görünür, tam adres canlı panelde çıkar."}
              </p>
              <p>
                Rezervasyonlarınız, onay bekleyen talepler ve elle kapattığınız günler gider.
                Misafir bilgisi gitmez. Airbnb’den gelen tarihler Booking’e aktarılmaz, onları
                birbirine kendi hesaplarından bağlayın.
              </p>
            </>
          ) : (
            <>
              <p className="tv-none">
                Bu villa için takvim adresi oluşturun ve Airbnb, Booking hesabınıza ekleyin.
              </p>
              {manage ? (
                <div className="fq-actions">
                  <button
                    type="button"
                    className="is-draft"
                    disabled={create.isPending}
                    onClick={() => create.mutate(undefined)}
                  >
                    <Icon name="link" size={17} /> Adres oluştur
                  </button>
                </div>
              ) : null}
            </>
          )
        }
      </QueryView>
      {asking ? (
        <ConfirmDialog
          title={asking === "renew" ? "Takvim adresi değişsin mi?" : "Takvim adresi kapatılsın mı?"}
          action={asking === "renew" ? "Adresi değiştir" : "Adresi kapat"}
          danger={asking === "close"}
          busy={create.isPending || remove.isPending}
          onConfirm={() => (asking === "renew" ? create : remove).mutate(undefined)}
          onClose={() => setAsking(null)}
        >
          <p>
            {asking === "renew"
              ? "Eski adres hemen çalışmaz olur. Yenisini Airbnb ve Booking hesabınıza tekrar eklemeniz gerekir."
              : "Airbnb ve Booking artık bu villada dolan tarihleri göremez."}
          </p>
        </ConfirmDialog>
      ) : null}
    </section>
  );
}
