import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { guarded, PageHeader } from "../components/layout.tsx";
import { EmptyState, QueryView } from "../components/states.tsx";
import { ConfirmDialog } from "../components/confirm.tsx";
import { del, get, post } from "../lib/api.ts";
import { useCan } from "../lib/auth.ts";
import { formatDateTime, waited } from "../lib/format.ts";
import { useAction } from "../lib/mutation.ts";
import { Icon } from "../components/icon.tsx";
import "../content.css";
import "../trash.css";

/**
 * Villa çöp kutusu. Silinen villa sitede görünmez ama kayıtları durur: "Geri al" taslak olarak geri getirir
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

const nameOf = (r: TrashRow) => r.realTitle ?? r.title ?? "Adsız villa";

function TrashPage() {
  const can = useCan();
  const q = useQuery({
    queryKey: ["villas", "trash"],
    queryFn: () => get<{ items: TrashRow[] }>("/villas/trash"),
  });
  const [purging, setPurging] = useState<TrashRow | null>(null);
  const inv = { invalidate: [["villas"]] };
  const restore = useAction((r: TrashRow) => post(`/villas/${r.id}/restore`), {
    success: "Villa geri geldi. Villalar listesinde taslak olarak duruyor.",
    ...inv,
  });
  const purge = useAction((r: TrashRow) => del(`/villas/${r.id}/permanent`), {
    success: "Villa kalıcı olarak silindi.",
    onSuccess: () => setPurging(null),
    ...inv,
  });
  return (
    <>
      <PageHeader
        title="Çöp kutusu"
        subtitle="Sildiğiniz villalar sitede görünmez ama burada bekler, istediğinizde geri alırsınız."
        back={{ to: "/villalar", label: "Villalar" }}
      />
      <QueryView
        query={q}
        isEmpty={(d) => d.items.length === 0}
        empty={
          <EmptyState title="Çöp kutusu boş">
            Bir villayı silerseniz burada bekler, buradan geri alabilirsiniz.
          </EmptyState>
        }
      >
        {({ items }) => (
          <ul className="tr-list" aria-label="Silinen villalar">
            {items.map((r) => (
              <li key={r.id}>
                <span className="tr-photo" aria-hidden>
                  {r.coverUrl ? (
                    <img src={r.coverUrl} alt="" loading="lazy" />
                  ) : (
                    <Icon name="home" size={26} />
                  )}
                </span>
                <div className="tr-body">
                  <h2>{nameOf(r)}</h2>
                  <p>
                    {[r.regionName, r.imageCount ? `${r.imageCount} fotoğraf` : "fotoğraf yok"]
                      .filter(Boolean)
                      .join(", ")}
                  </p>
                  <p className="tr-when" title={formatDateTime(r.deletedAt)}>
                    {waited(r.deletedAt)} önce {r.deletedBy ? `${r.deletedBy} sildi` : "silindi"}
                  </p>
                  {!r.canPurge ? (
                    <p className="tr-keep">
                      <Icon name="lock" size={17} />
                      <span>
                        {can("reservations.view") ? (
                          <Link to="/rezervasyonlar" search={{ villaId: r.id }}>
                            {r.reservationCount} rezervasyonu
                          </Link>
                        ) : (
                          `${r.reservationCount} rezervasyonu`
                        )}{" "}
                        olduğu için kalıcı silinemez, burada kalabilir.
                      </span>
                    </p>
                  ) : null}
                </div>
                {can("villas.delete") ? (
                  <div className="fq-actions">
                    <button
                      type="button"
                      className="is-live"
                      aria-label={`${nameOf(r)}: geri al`}
                      disabled={restore.isPending}
                      onClick={() => restore.mutate(r)}
                    >
                      <Icon name="check" size={17} />
                      {restore.isPending && restore.variables?.id === r.id
                        ? "Geri alınıyor…"
                        : "Geri al"}
                    </button>
                    {r.canPurge ? (
                      <button
                        type="button"
                        className="is-del"
                        aria-label={`${nameOf(r)}: kalıcı sil`}
                        onClick={() => setPurging(r)}
                      >
                        <Icon name="trash" size={17} /> Kalıcı sil
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </QueryView>
      {purging ? (
        <ConfirmDialog
          title={`${nameOf(purging)} kalıcı silinsin mi?`}
          action="Kalıcı sil"
          danger
          busy={purge.isPending}
          onConfirm={() => purge.mutate(purging)}
          onClose={() => setPurging(null)}
        >
          <p>
            Fotoğrafları, fiyatları, yazıları ve takvimi de silinir.{" "}
            <strong>Bu işlem geri alınamaz.</strong>
          </p>
          <p>Emin değilseniz vazgeçin, villa çöp kutusunda durmaya devam eder.</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}
