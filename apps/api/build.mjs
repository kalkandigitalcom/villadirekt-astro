// API'yi tek bir ESM dosyasına paketler. Workspace paketleri (@villa/*)
// pakete GÖMÜLÜR; npm bağımlılıkları dışarıda kalır ve node_modules'tan yüklenir.
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
const external = Object.keys(pkg.dependencies ?? {}).filter((name) => !name.startsWith("@villa/"));

await build({
  entryPoints: {
    server: "src/server.ts",
    cli: "src/cli.ts",
    jobs: "src/jobs.ts",
    migrate: "src/migrate.ts",
    // Tek seferlik villadirekt taşıma araçları (docs/legacy/villadirekt-tasima.md); sunucuda çalıştırılır.
    "import-villadirekt": "../../packages/db/scripts/import-villadirekt.ts",
    "import-villadirekt-images": "scripts/import-villadirekt-images.ts",
    // Görsel depo adlarını okunur "başlık-kod" düzenine taşır (tekrar çalıştırılabilir).
    "relocate-media-keys": "scripts/relocate-media-keys.ts",
  },
  outdir: "dist",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: true,
  external,
  logLevel: "info",
});
