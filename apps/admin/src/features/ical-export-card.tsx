import { useQuery } from "@tanstack/react-query";
import { EmptyState, QueryView } from "../components/states.tsx";
import { useToast } from "../components/toast.tsx";
import { Button, Card, TextField } from "../components/ui.tsx";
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
  const key = ["calendar", "ical-export", villaId];
  const q = useQuery({
    queryKey: key,
    queryFn: async () =>
      (await get<{ link: ExportLink | null }>(`/villas/${villaId}/ical-export`)).link,
  });
  const create = useAction(() => post(`/villas/${villaId}/ical-export`), {
    success: q.data ? "Yeni bağlantı oluşturuldu; eskisi artık çalışmaz." : "Bağlantı oluşturuldu.",
    invalidate: [key],
  });
  const remove = useAction(() => del(`/villas/${villaId}/ical-export`), {
    success: "Bağlantı kapatıldı.",
    invalidate: [key],
  });
  const manage = can("availability.update");
  return (
    <Card
      title="Takvimi dışa aktar (iCal)"
      className="cal-export"
      actions={
        manage && q.data ? (
          <>
            <Button
              size="sm"
              busy={create.isPending}
              onClick={() =>
                confirm(
                  "Yeni bağlantı oluşturulsun mu? Eski bağlantı hemen çalışmaz; Airbnb/Booking'deki adresi güncellemeniz gerekir.",
                ) && create.mutate(undefined)
              }
            >
              Yenile
            </Button>
            <Button
              size="sm"
              variant="ghost"
              busy={remove.isPending}
              onClick={() =>
                confirm("Bağlantı kapatılsın mı? Kanallar bu takvimi artık alamaz.") &&
                remove.mutate(undefined)
              }
            >
              Kapat
            </Button>
          </>
        ) : null
      }
    >
      <QueryView
        query={q}
        isEmpty={(d) => d === null}
        empty={
          <EmptyState title="Dışa aktarma bağlantısı yok">
            Bu villanın dolu günlerini Airbnb, Booking gibi kanallara aktarmak için bağlantı
            oluşturun.
            {manage ? (
              <div style={{ marginTop: 12 }}>
                <Button
                  variant="primary"
                  busy={create.isPending}
                  onClick={() => create.mutate(undefined)}
                >
                  Bağlantı oluştur
                </Button>
              </div>
            ) : null}
          </EmptyState>
        }
      >
        {(link) => {
          if (!link) return null;
          const value = link.url ?? link.path;
          return (
            <div className="stack">
              <div className="export-link">
                <TextField
                  label="Dışa aktarma bağlantısı"
                  value={value}
                  readOnly
                  onFocus={(e) => e.currentTarget.select()}
                />
                <Button
                  onClick={() =>
                    void navigator.clipboard
                      ?.writeText(value)
                      .then(() => toast("success", "Kopyalandı."))
                  }
                >
                  Kopyala
                </Button>
              </div>
              <p className="field-hint" style={{ margin: 0 }}>
                {link.url
                  ? "Airbnb/Booking'de “takvim içe aktar” alanına yapıştırın."
                  : "Lokal ortam: kanalların erişebileceği tam adres canlıda (API alan adıyla) oluşur."}
              </p>
              <p className="field-hint" style={{ margin: 0 }}>
                Paylaşılan: rezervasyonlar ve elle kapatılan günler (yalnız “Dolu”). Paylaşılmayan:
                iCal ile gelen günler ve misafir bilgileri.
              </p>
            </div>
          );
        }}
      </QueryView>
    </Card>
  );
}
