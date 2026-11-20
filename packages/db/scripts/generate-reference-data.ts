/**
 * Referans verisi migration'ını domain kataloğundan ÜRETİR (izinler + başlangıç rolleri).
 * Kod ile veritabanı kayamasın diye elle yazılmaz; `reference-data.integration.test.ts`
 * veritabanındaki kayıtların katalogla birebir aynı olduğunu doğrular.
 *
 *   pnpm --filter @villa/db exec tsx scripts/generate-reference-data.ts > migrations/0002_reference_data.sql
 */
import { DEFAULT_ROLES, PERMISSIONS } from "@villa/domain";

const q = (v: string) => `'${v.replaceAll("'", "''")}'`;
const lines: string[] = [];
const out = (s: string) => lines.push(s);

out("-- ════════════════════════════════════════════════════════════════════");
out(
  "-- 0002 — REFERANS VERİSİ (scripts/generate-reference-data.ts ile ÜRETİLİR; elle düzenlemeyin)",
);
out("-- Diller, izin kataloğu ve başlangıç rolleri. Super Admin dışındaki roller");
out("-- kurulumdan sonra panelden düzenlenebilir ve silinebilir.");
out("-- ════════════════════════════════════════════════════════════════════");
out("");
out("SELECT set_config('app.authz_system', 'on', true);");
out("--> statement-breakpoint");
out(
  "INSERT INTO locales (code, is_enabled, sort_order) VALUES ('tr', true, 0), ('en', true, 1), ('de', true, 2);",
);
out("--> statement-breakpoint");
out("INSERT INTO site_settings (id) VALUES (1);");
out("--> statement-breakpoint");
out("INSERT INTO permissions (key, module, action, description, is_critical) VALUES");
out(
  PERMISSIONS.map(
    (p) => `  (${q(p.key)}, ${q(p.module)}, ${q(p.action)}, ${q(p.description)}, ${p.critical})`,
  ).join(",\n") + ";",
);
out("--> statement-breakpoint");
out("INSERT INTO roles (key, name, description, is_system, grants_all) VALUES");
out(
  DEFAULT_ROLES.map(
    (r) => `  (${q(r.key)}, ${q(r.name)}, ${q(r.description)}, ${r.grantsAll}, ${r.grantsAll})`,
  ).join(",\n") + ";",
);
for (const role of DEFAULT_ROLES) {
  if (role.permissions.length === 0) continue;
  out("--> statement-breakpoint");
  out("INSERT INTO role_permissions (role_id, permission_key)");
  out(
    `SELECT r.id, p.key FROM roles r CROSS JOIN unnest(ARRAY[${role.permissions.map(q).join(", ")}]) AS p(key)`,
  );
  out(`WHERE r.key = ${q(role.key)};`);
}
out("--> statement-breakpoint");
out("SELECT set_config('app.authz_system', 'off', true);");
process.stdout.write(lines.join("\n") + "\n");
