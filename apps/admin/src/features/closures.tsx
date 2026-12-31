import { Button, Modal } from "../components/ui.tsx";
import { useAction } from "../lib/mutation.ts";

/* Takvim kapatma listesi ve iCal kayıtlarının ortak parçaları. */

const DAY = 86_400_000;
/** Kapatmanın bugüne göre yeri. */
export function moment(
  b: { firstNight: string; checkOut: string },
  today: string,
): { text: string; now: boolean } {
  if (b.checkOut <= today) return { text: "Bitti", now: false };
  const until = Math.round((Date.parse(b.firstNight) - Date.parse(today)) / DAY);
  if (until <= 0) return { text: "Şu an kapalı", now: true };
  return { text: until === 1 ? "Yarın başlıyor" : `${until} gün sonra`, now: false };
}
/** Kanalların İngilizce olay adları anlaşılır yazılır; tanınmayan ad olduğu gibi kalır. */
export function channelNote(summary: string | null): string | null {
  if (!summary) return null;
  if (/not available|blocked|unavailable|closed/i.test(summary)) return "Orada kapatılmış";
  if (/reserved|booked|reservation/i.test(summary)) return "Orada rezervasyon var";
  return summary;
}

/** Alma hatası → ne olduğu ve ne yapılacağı. */
export function icalProblem(code: string, name: string): string {
  if (/^http_(404|410)$/.test(code))
    return `Takvim adresi artık çalışmıyor. ${name} hesabınızdan yeni iCal adresini alın, villanın takvimine ekleyin ve eskisini silin.`;
  if (/^http_(401|403)$/.test(code))
    return `${name} takvimi vermeyi reddetti. ${name} hesabınızdan yeni iCal adresi alıp villanın takvimine ekleyin ve eskisini silin.`;
  if (code === "not_ical")
    return "Bu adres bir takvim vermiyor. Doğru iCal adresini villanın takvimine ekleyin ve eskisini silin.";
  return `${name} o an yanıt vermedi, kendiliğinden yeniden denenecek.`;
}
/**
 * Kapalı tarihleri açma onayı. Tarihler hemen rezervasyona açılır; kanaldan gelen kayıtta aynı tarihe iki misafir
 * gelebileceği söylenir (sonraki alma bu kararı ezmez).
 */
export function ReopenDialog({
  villa,
  range,
  channel,
  run,
  onClose,
}: {
  villa: string;
  range: string;
  /** Kanaldan geldiyse adı (Airbnb…); elle kapatmada null. */
  channel: string | null;
  run: () => Promise<unknown>;
  onClose: () => void;
}) {
  const m = useAction(run, {
    success: `${villa}: ${range} yeniden açıldı.`,
    invalidate: [["calendar"], ["dashboard"]],
    onSuccess: onClose,
  });
  return (
    <Modal
      open
      title="Tarihler yeniden açılsın mı?"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Vazgeç</Button>
          <Button variant="primary" busy={m.isPending} onClick={() => m.mutate(undefined)}>
            Yeniden aç
          </Button>
        </>
      }
    >
      <p>
        <strong>{villa}</strong>, {range}. Misafirler bu tarihlere hemen rezervasyon yapabilir.
      </p>
      {channel ? (
        <div className="alert alert-warning">
          Bu tarihler {channel} takviminde dolu ya da kapalı. Orada rezervasyon varsa aynı tarihe
          iki misafir gelebilir, önce {channel} hesabına bakın.
        </div>
      ) : null}
    </Modal>
  );
}
