import { PERMISSIONS } from "@villa/domain";
import { Icon } from "../../components/icon.tsx";

/** İzin bölümlerinin panel menüsündeki adları. */
const MODULE: Record<string, string> = {
  dashboard: "Panel",
  villas: "Villalar",
  media: "Fotoğraf ve video",
  regions: "Bölgeler",
  catalog: "Katalog",
  owners: "Mülk sahipleri",
  prices: "Fiyat ve indirim",
  availability: "Takvim",
  reservations: "Rezervasyonlar",
  guests: "Misafir bilgileri",
  payments: "Ödeme yöntemleri",
  finance: "Finans",
  reports: "Raporlar",
  content: "İçerik",
  reviews: "Misafir yorumları",
  inquiries: "Talepler ve mesajlar",
  users: "Kullanıcılar",
  roles: "Roller",
  settings: "Ayarlar",
  integrations: "Turizm belgeleri",
  audit: "İşlem geçmişi",
  system: "Sistem",
};
export const moduleName = (m: string) => MODULE[m] ?? m;
export type Permission = (typeof PERMISSIONS)[number];
/** Bölümler ve izinleri, katalog sırasıyla. */
export const MODULES: [string, Permission[]][] = [...new Set(PERMISSIONS.map((p) => p.module))].map(
  (m) => [m, PERMISSIONS.filter((p) => p.module === m)],
);
const DEFS = new Map<string, Permission>(PERMISSIONS.map((p) => [p.key, p]));
export const permissionName = (key: string) => DEFS.get(key)?.description ?? key;

/** Kişinin yapabildikleri, panel bölümlerine göre. */
export function PermGroups({ perms }: { perms: string[] }) {
  if (perms.length === 0) return <p className="us-none">Hiçbir bölümü göremez. Bir rol verin.</p>;
  const groups = new Map<string, string[]>();
  // Katalog sırası: panelde alışılan düzen.
  const order = PERMISSIONS.map((p): string => p.key);
  for (const p of [...perms].sort((a, b) => order.indexOf(a) - order.indexOf(b))) {
    const m = p.split(".")[0] ?? p;
    groups.set(m, [...(groups.get(m) ?? []), p]);
  }
  return (
    <div className="us-perms">
      {[...groups].map(([m, list]) => (
        <section key={m}>
          <h3>{moduleName(m)}</h3>
          <ul>
            {list.map((p) => (
              <li key={p} className={DEFS.get(p)?.critical ? "is-critical" : ""}>
                <Icon
                  name={DEFS.get(p)?.critical ? "alert" : "check"}
                  size={15}
                  {...(DEFS.get(p)?.critical ? { label: "Önemli yetki" } : {})}
                />
                {permissionName(p)}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
