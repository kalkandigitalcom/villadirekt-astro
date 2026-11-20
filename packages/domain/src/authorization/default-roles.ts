import { PERMISSIONS, type PermissionKey } from "./permissions.ts";

/**
 * Başlangıç rolleri. Kurulumda veritabanına yüklenir; Super Admin dışındakiler
 * sonradan DÜZENLENEBİLİR ve SİLİNEBİLİR (roller kodda sabit değildir).
 * Super Admin tüm izinlere örtük olarak sahiptir (gelecekte eklenecekler dahil)
 * ve değiştirilemez.
 */
export interface DefaultRole {
  readonly key: string;
  readonly name: string;
  readonly description: string;
  readonly grantsAll: boolean;
  readonly permissions: readonly PermissionKey[];
}

const views = PERMISSIONS.filter((p) => p.action === "view" && !p.critical).map((p) => p.key);

export const DEFAULT_ROLES: readonly DefaultRole[] = [
  {
    key: "super_admin",
    name: "Super Admin",
    description: "Tüm yetkiler; roller ve kritik ayarlar dahil. Değiştirilemez.",
    grantsAll: true,
    permissions: [],
  },
  {
    key: "admin",
    name: "Admin",
    description: "Rol tanımlama dışında tüm işlemler.",
    grantsAll: false,
    permissions: PERMISSIONS.map((p) => p.key).filter((k) => k !== "roles.manage"),
  },
  {
    key: "editor",
    name: "Editör",
    description: "Villa, bölge, katalog ve site içeriği.",
    grantsAll: false,
    permissions: [
      "dashboard.view",
      "villas.view",
      "villas.create",
      "villas.update",
      "villas.publish",
      "regions.view",
      "regions.manage",
      "catalog.view",
      "catalog.manage",
      "media.manage",
      "prices.view",
      "availability.view",
      "content.view",
      "content.manage",
      "reviews.manage",
      "inquiries.view",
    ],
  },
  {
    key: "reservation_manager",
    name: "Rezervasyon Yöneticisi",
    description: "Rezervasyon, takvim, ödeme onayı ve misafir talepleri.",
    grantsAll: false,
    permissions: [
      "dashboard.view",
      "villas.view",
      "regions.view",
      "prices.view",
      "availability.view",
      "availability.manage",
      "reservations.view",
      "reservations.create",
      "reservations.update",
      "reservations.cancel",
      "reservations.confirm_payment",
      "reservations.view_pii",
      "payments.view",
      "inquiries.view",
      "inquiries.manage",
    ],
  },
  {
    key: "finance",
    name: "Finans",
    description: "Ödemeler, hesaplar, finans ve raporlar.",
    grantsAll: false,
    permissions: [
      "dashboard.view",
      "villas.view",
      "owners.view",
      "prices.view",
      "reservations.view",
      "reservations.confirm_payment",
      "payments.view",
      "payments.manage",
      "finance.view",
      "reports.view",
    ],
  },
  {
    key: "viewer",
    name: "İzleyici",
    description: "Kişisel veri içermeyen ekranları yalnız görüntüleme.",
    grantsAll: false,
    permissions: views,
  },
];
