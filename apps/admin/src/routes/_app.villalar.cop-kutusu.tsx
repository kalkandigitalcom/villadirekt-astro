import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { Badge, Button } from "../components/ui.tsx";
import { del, get, post } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDateTime } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";
import { Icon } from "../components/icon.tsx";

/**
 * Villa çöp kutusu. Silinen villa sitede görünmez ama kayıtları durur: "Geri yükle" taslak olarak geri getirir
 * (yeniden yayına almak ayrı karardır). "Kalıcı sil" villayı görselleri, fiyatları ve takvimiyle birlikte siler;
 * geri alınamaz. Rezervasyon kaydı olan villa kalıcı silinemez (muhasebe ve misafir geçmişi korunur).
 */
export const Route = createFileRoute("/_app/villalar/cop-kutusu")({
  component: guarded(["villas.view"], TrashPage),
});

interface TrashRow {
  id: string;
  realTitle: string | null;
  title: string | null;
  regionName: string | null;
  deletedAt: string;
  deletedBy: string | null;
  imageCount: number;
  reservationCount: number;
  canPurge: boolean;
  coverUrl: string | null;
}

function TrashPage() {
  const can = useCan();
  const q = useQuery({
    queryKey: ["villas", "trash"],
    queryFn: () => get<{ items: TrashRow[] }>("/villas/trash"),
  });
  const inv = { invalidate: [["villas"]] };
  const restore = useAction((id: string) => post(`/villas/${id}/restore`), {
    success: "Villa geri yüklendi; taslak olarak Villalar listesinde.",
    ...inv,
  });
  const purge = useAction((id: string) => del(`/villas/${id}/permanent`), {
    success: "Villa kalıcı olarak silindi.",
    ...inv,
  });
  const name = (r: TrashRow) => r.realTitle ?? r.title ?? "(adsız villa)";
  return (
    <>
      <PageHeader
        title="Çöp kutusu"
        subtitle="Silinen villalar burada durur; sitede görünmezler. Geri yükleyebilir veya kalıcı silebilirsiniz."
        actions={
          <Link to="/villalar" className="btn btn-secondary btn-md">
            <Icon name="arrow-left" size={15} /> Villalar
          </Link>
        }
      />
      <QueryView
        query={q}
        isEmpty={(d) => d.items.length === 0}
        empty={
          <EmptyState title="Çöp kutusu boş">
            Bir villayı sildiğinizde burada görünür ve geri yüklenebilir.
          </EmptyState>
        }
      >
        {({ items }) => (
          <ul className="trash-list">
            {items.map((r) => (
              <li key={r.id} className="trash-card">
                <div className="trash-cover" aria-hidden="true">
                  {r.coverUrl ? <img src={r.coverUrl} alt="" loading="lazy" /> : <span>—</span>}
                </div>
                <div className="trash-body">
                  <strong>{name(r)}</strong>
                  <span className="muted">
                    {[r.title && r.title !== r.realTitle ? r.title : null, r.regionName]
                      .filter(Boolean)
                      .join(" · ") || "—"}
                  </span>
                  <span className="muted trash-meta">
                    {formatDateTime(r.deletedAt)} tarihinde
                    {r.deletedBy ? ` ${r.deletedBy} tarafından` : ""} silindi · {r.imageCount}{" "}
                    görsel
                    {r.reservationCount > 0 ? ` · ${r.reservationCount} rezervasyon` : ""}
                  </span>
                  {!r.canPurge ? (
                    <Badge tone="info">Rezervasyon kaydı var — kalıcı silinemez</Badge>
                  ) : null}
                </div>
                {can("villas.delete") ? (
                  <div className="trash-actions">
                    <Button
                      variant="primary"
                      size="sm"
                      busy={restore.isPending && restore.variables === r.id}
                      onClick={() => restore.mutate(r.id)}
                    >
                      Geri yükle
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={!r.canPurge || purge.isPending}
                      title={
                        r.canPurge
                          ? undefined
                          : "Rezervasyon kaydı olan villa kalıcı silinemez; çöp kutusunda kalabilir."
                      }
                      onClick={() =>
                        confirm(
                          `"${name(r)}" kalıcı olarak silinsin mi?\n\nGörselleri, fiyatları, takvimi ve tüm bilgileri silinir. Bu işlem GERİ ALINAMAZ.`,
                        ) && purge.mutate(r.id)
                      }
                    >
                      Kalıcı sil
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </QueryView>
    </>
  );
}
