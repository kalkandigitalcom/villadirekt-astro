# Tek Dockerfile, üç hedef: api, web, admin (Coolify docker-compose.coolify.yml bunları ayrı servis olarak derler).

FROM node:22-bookworm-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/admin/package.json apps/admin/
COPY packages/contracts/package.json packages/contracts/
COPY packages/db/package.json packages/db/
COPY packages/domain/package.json packages/domain/
RUN pnpm install --frozen-lockfile
COPY . .
# Site alan adları (ters vekil arkasında ziyaretçi IP'si ve istek adresi için; astro.config.mjs).
ARG SITE_HOSTNAMES=""
ENV SITE_HOSTNAMES=$SITE_HOSTNAMES
RUN pnpm --filter @villa/api build \
 && pnpm --filter @villa/web build \
 && pnpm --filter @villa/admin build
# Yalnız üretim bağımlılıklarıyla bağımsız klasörler (workspace paketleri kopyalanır).
RUN pnpm --filter @villa/api deploy --prod --legacy /out/api \
 && cp -r apps/api/dist /out/api/dist \
 && mkdir -p /out/packages/db && cp -r packages/db/migrations /out/packages/db/migrations \
 && pnpm --filter @villa/web deploy --prod --legacy /out/web \
 && cp -r apps/web/dist /out/web/dist

# ── API (Hono) — başlarken migration'ları uygular ──
FROM node:22-bookworm-slim AS api
ENV NODE_ENV=production PORT=4000 HOST=0.0.0.0 MIGRATIONS_DIR=/app/packages/db/migrations
WORKDIR /app/apps/api
COPY --from=build /out/api /app/apps/api
COPY --from=build /out/packages /app/packages
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["sh", "-c", "node dist/migrate.js && exec node dist/server.js"]

# ── Public site (Astro SSR) ──
FROM node:22-bookworm-slim AS web
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4321
WORKDIR /app
COPY --from=build /out/web /app
USER node
EXPOSE 4321
CMD ["node", "dist/server/entry.mjs"]

# ── Yönetim paneli (statik SPA) + /api → API ters vekil (aynı origin) ──
FROM nginx:1.29-alpine AS admin
COPY deploy/admin-nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/admin/dist /usr/share/nginx/html
EXPOSE 80
