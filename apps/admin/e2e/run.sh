#!/usr/bin/env bash
# E2E: tek kullanımlık veritabanı + gerçek API (bellek depolama/mail) + derlenmiş admin (vite preview, /api proxy)
# + derlenmiş public site (Astro SSR). Önce admin, sonra public site testleri çalışır.
#   bash e2e/run.sh              → admin + site
#   bash e2e/run.sh --web-only   → yalnız site
# Gerekli ortam: E2E_DATABASE_URL (adı villa_e2e* olan yerel test veritabanı), E2E_REDIS_URL (ayrı Redis DB).
# Şifreleme anahtarı ve test kullanıcı parolası her çalıştırmada rastgele üretilir; depoya yazılmaz.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${E2E_DATABASE_URL:?E2E_DATABASE_URL gerekli (villa_e2e* adlı yerel test veritabanı)}"
: "${E2E_REDIS_URL:?E2E_REDIS_URL gerekli (E2E için ayrı Redis veritabanı; flushdb yapılır)}"
WEB_ONLY=0
if [ "${1:-}" = "--web-only" ]; then WEB_ONLY=1; shift; fi
export ADMIN_ORIGIN="http://localhost:4173"
export E2E_API="http://127.0.0.1:4100"
export E2E_SITE="http://localhost:4321"
export E2E_STATE="${E2E_STATE:-/tmp/villa-e2e/state.json}"
API_DIR="../api"
WEB_DIR="../web"
mkdir -p /tmp/villa-e2e

redis-cli -u "$E2E_REDIS_URL" flushdb >/dev/null
(cd "$API_DIR" && npx tsx scripts/e2e-seed.ts db)
(cd "$WEB_DIR" && npx astro build >/tmp/villa-e2e/web-build.log 2>&1) || { cat /tmp/villa-e2e/web-build.log; exit 1; }

DATA_ENCRYPTION_KEY="$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("base64"))')" \
DATABASE_URL="$E2E_DATABASE_URL" REDIS_URL="$E2E_REDIS_URL" NODE_ENV=development PORT=4100 HOST=127.0.0.1 \
STORAGE_DRIVER=memory MAIL_DRIVER=memory MAIL_WORKER_ENABLED=false TRUST_PROXY=true PUBLIC_SITE_ORIGIN="$E2E_SITE" \
  npx --prefix "$API_DIR" tsx "$API_DIR/src/server.ts" >/tmp/villa-e2e/api.log 2>&1 &
API_PID=$!
API_PROXY_TARGET="$E2E_API" npx vite preview --port 4173 --strictPort >/tmp/villa-e2e/preview.log 2>&1 &
ADMIN_PID=$!
API_INTERNAL_URL="$E2E_API" SITE_ORIGIN="$E2E_SITE" HOST=127.0.0.1 PORT=4321 node "$WEB_DIR/dist/server/entry.mjs" >/tmp/villa-e2e/web.log 2>&1 &
WEB_PID=$!
trap 'kill $API_PID $ADMIN_PID $WEB_PID 2>/dev/null || true' EXIT

for i in $(seq 1 120); do curl -sf "$E2E_API/health/ready" >/dev/null && curl -sf http://localhost:4173/ >/dev/null && curl -sf -o /dev/null "$E2E_SITE/robots.txt" && break; sleep 0.5; done
curl -sf "$E2E_API/health/ready" >/dev/null || { echo "API başlamadı"; cat /tmp/villa-e2e/api.log; exit 1; }
(cd "$API_DIR" && npx tsx scripts/e2e-seed.ts http)
if [ "$WEB_ONLY" = 0 ]; then npx playwright test "$@"; fi
(cd "$WEB_DIR" && npx playwright test "$@")
