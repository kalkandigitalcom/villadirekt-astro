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

const ALL = PERMISSIONS.map((p) => p.key);

/** Rol yönetimi yalnız Super Admin'dedir (KRR-17). */
const ROLE_ADMINISTRATION: readonly PermissionKey[] = [
  "roles.create",
  "roles.update",
  "roles.delete",
];

export const DEFAULT_ROLES: readonly DefaultRole[] = [
  {
    key: "super_admin",
    name: "Super Admin",
    description: "Tüm yetkiler (gelecekte eklenecekler dahil); rol yönetimi. Değiştirilemez.",
    grantsAll: true,
    permissions: [],
  },
  {
    key: "admin",
    name: "Admin",
    description: "Rol oluşturma ve düzenleme dışında tüm işlemler.",
    grantsAll: false,
    permissions: ALL.filter((k) => !ROLE_ADMINISTRATION.includes(k)),
  },
  {
    key: "editor",
    name: "Editör",
    description: "Villa, bölge, katalog ve içerik hazırlar; yayınlama ve silme yetkisi yoktur.",
    grantsAll: false,
    permissions: [
      "dashboard.view",
      "villas.view",
      "villas.create",
      "villas.update",
      "media.create",
      "media.update",
      "regions.view",
      "regions.create",
      "regions.update",
      "catalog.view",
      "catalog.create",
      "catalog.update",
      "prices.view",
      "availability.view",
      "content.view",
      "content.create",
      "content.update",
      "reviews.view",
      "inquiries.view",
    ],
  },
  {
    key: "reservation_manager",
    name: "Rezervasyon Yöneticisi",
    description: "Rezervasyon, takvim ve misafir talepleri; ödeme durumunu görür, onaylayamaz.",
    grantsAll: false,
    permissions: [
      "dashboard.view",
      "villas.view",
      "regions.view",
      "prices.view",
      "availability.view",
      "availability.create",
      "availability.update",
      "availability.delete",
      "reservations.view",
      "reservations.create",
      "reservations.update",
      "reservations.cancel",
      "guests.view_pii",
      "payments.view",
      "inquiries.view",
      "inquiries.update",
    ],
  },
  {
    key: "finance",
    name: "Finans",
    description: "Ödeme onayı, ödeme yöntemleri ve hesaplar, finans raporları.",
    grantsAll: false,
    permissions: [
      "dashboard.view",
      "villas.view",
      "owners.view",
      "prices.view",
      "reservations.view",
      "reservations.confirm_payment",
      "payments.view",
      "payments.create",
      "payments.update",
      "payments.delete",
      "finance.view",
      "reports.view",
    ],
  },
  {
    key: "viewer",
    name: "Görüntüleyici",
    description:
      "Operasyonel ekranları yalnız görüntüler; finans, kullanıcı, ayar ve kişisel veri yok.",
    grantsAll: false,
    permissions: [
      "dashboard.view",
      "villas.view",
      "regions.view",
      "catalog.view",
      "prices.view",
      "availability.view",
      "reservations.view",
      "content.view",
      "reviews.view",
      "inquiries.view",
    ],
  },
];
