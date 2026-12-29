/** Turizm belgesi: sunucudaki durumun panelde gösterilen hâli. */
export interface License {
  villaId: string;
  name: string | null;
  isActive: boolean;
  documentNumber: string | null;
  readable: boolean;
  lookupUrl: string | null;
  coverUrl: string | null;
  status: "UNCHECKED" | "VALID" | "NOT_FOUND" | "INVALID";
  reviewReason: string | null;
  statusChangedAt: string | null;
  lastCheckedAt: string | null;
  lastFailed: boolean;
}
export interface LicenseRun {
  id: string;
  status: "queued" | "running" | "completed" | "aborted";
  totalDocuments: number;
  processedDocuments: number;
  validCount: number;
  notFoundCount: number;
  invalidCount: number;
  checkFailedCount: number;
  abortReason: string | null;
  createdAt: string;
}

/** Sıra, listede de geçerlidir: önce ilgilenilmesi gerekenler. */
export const KINDS = ["sorunlu", "eksik", "bekleyen", "gecerli"] as const;
export type Kind = (typeof KINDS)[number];

export function kindOf(l: License): Kind {
  if (!l.documentNumber) return "eksik";
  if (!l.readable || l.status === "NOT_FOUND" || l.status === "INVALID") return "sorunlu";
  return l.status === "VALID" ? "gecerli" : "bekleyen";
}

/** Rozet ve altında ne yapılacağı. */
export function explain(l: License): { label: string; text: string } {
  if (!l.documentNumber)
    return { label: "Numara yok", text: "Belge numarasını villa bilgilerine yazın." };
  if (!l.readable)
    return {
      label: "Numara hatalı",
      text: "Numara 07-1234 gibi yazılmalı: il kodu, çizgi, belge numarası.",
    };
  if (l.status === "NOT_FOUND")
    return l.reviewReason === "not_found_after_valid"
      ? {
          label: "Listeden çıkmış",
          text: "Önceden kayıtlıydı, artık bakanlık listesinde yok. Belge iptal edilmiş olabilir, mülk sahibine sorun.",
        }
      : {
          label: "Bulunamadı",
          text: "Bakanlık listesinde bu numara yok. Numarayı belgeyle karşılaştırın.",
        };
  if (l.status === "INVALID")
    return { label: "Geçersiz", text: "Belge geçerli görünmüyor. Mülk sahibine sorun." };
  if (l.status === "VALID")
    return {
      label: "Geçerli",
      text: l.lastFailed
        ? "Son denemede bakanlık sitesi yanıt vermedi, önceki kontrolde geçerliydi."
        : "Bakanlık listesinde kayıtlı.",
    };
  return {
    label: "Bekliyor",
    text: l.lastCheckedAt
      ? "Bakanlık sitesi yanıt vermedi, yeniden deneyin."
      : "Henüz kontrol edilmedi.",
  };
}

const HOUR = 3_600_000;
/** Yarım kalmış eski bir kontrol "sürüyor" sayılmaz. */
export const isRunning = (r: LicenseRun | undefined, now = Date.now()) =>
  Boolean(r) &&
  (r?.status === "running" || r?.status === "queued") &&
  now - Date.parse(r.createdAt) < HOUR;

export function runResult(r: LicenseRun): string {
  if (isRunning(r)) return "Kontrol sürüyor";
  const bad = r.notFoundCount + r.invalidCount;
  const done = [
    `${r.validCount} geçerli`,
    bad ? `${bad} sorunlu` : "",
    r.checkFailedCount ? `${r.checkFailedCount} kontrol edilemedi` : "",
  ]
    .filter(Boolean)
    .join(", ");
  if (r.status === "completed") return done;
  const why =
    r.abortReason === "html_changed"
      ? "Bakanlık sitesinin sayfası değişmiş olabilir, yazılımcınıza iletin"
      : r.abortReason === "stale" || !r.abortReason
        ? "Kontrol yarım kaldı"
        : "Bakanlık sitesi sorguyu durdurdu";
  return `${why}. ${r.processedDocuments} / ${r.totalDocuments} villa kontrol edildi.`;
}
