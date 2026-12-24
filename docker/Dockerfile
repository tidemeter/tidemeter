# ============================================
# TideMeter — Multi-stage Production Build
# ============================================

# --- Stage 1: Dependencies ---
FROM node:26.15.1-alpine AS deps
RUN npm install --global pnpm@12.30.1
WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/web/package.json ./apps/web/
COPY packages/tracker/package.json ./packages/tracker/
COPY packages/analytics/package.json ./packages/analytics/
COPY packages/ui/package.json ./packages/ui/
COPY packages/tsconfig/package.json ./packages/tsconfig/

RUN pnpm install --frozen-lockfile

# --- Stage 2: Builder ---
FROM node:26.15.1-alpine AS builder
RUN npm install --global pnpm@12.30.1
WORKDIR /app

ARG DATABASE_URL=postgresql://tidemeter:tidemeter@127.0.0.1:5432/tidemeter
ARG ANALYTICS_DATABASE_URL=postgresql://tidemeter:tidemeter@127.0.0.1:5432/tidemeter
ARG PAYLOAD_SECRET=build-only-secret-change-me
ARG NEXT_PUBLIC_APP_URL=http://localhost:3000
ARG SESSION_SALT_SECRET=build-only-session-salt
ENV DATABASE_URL=$DATABASE_URL \
    ANALYTICS_DATABASE_URL=$ANALYTICS_DATABASE_URL \
    PAYLOAD_SECRET=$PAYLOAD_SECRET \
    NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL \
    SESSION_SALT_SECRET=$SESSION_SALT_SECRET

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/web/node_modules ./apps/web/node_modules
COPY --from=deps /app/packages/tracker/node_modules ./packages/tracker/node_modules
COPY --from=deps /app/packages/analytics/node_modules ./packages/analytics/node_modules
COPY --from=deps /app/packages/ui/node_modules ./packages/ui/node_modules
COPY . .

# Build packages first, then the web app
RUN pnpm turbo build

# --- Stage 3: Runner ---
FROM node:26.15.1-alpine AS runner
RUN addgroup --system --gid 1001 tidemeter && \
    adduser --system --uid 1001 tidemeter

WORKDIR /app

# Copy standalone build
COPY --from=builder /app/apps/web/.next/standalone ./
COPY --from=builder /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder /app/apps/web/public ./apps/web/public

# Copy tracker script into public
COPY --from=builder /app/packages/tracker/dist/t.js ./apps/web/public/t.js

# Copy optional GeoIP downloader used at container startup
COPY --from=builder /app/apps/web/scripts/download-geoip.mjs ./apps/web/scripts/download-geoip.mjs

# Copy analytics SQL migration files (read at runtime by migrate.ts via fs)
COPY --from=builder /app/packages/analytics/drizzle ./packages/analytics/drizzle
# Copy ClickHouse migration files (read at runtime by migrate-clickhouse.ts)
COPY --from=builder /app/packages/analytics/clickhouse ./packages/analytics/clickhouse

# Expose the standalone backfill as a manual command for the non-root app user.
RUN chmod 0555 ./packages/analytics/scripts/backfill-sessions.mjs && \
    ln -s /app/packages/analytics/scripts/backfill-sessions.mjs /usr/local/bin/backfill-sessions

RUN mkdir -p ./apps/web/data && chown -R tidemeter:tidemeter ./apps/web/data

USER tidemeter

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV GEOIP_EDITION_ID=GeoLite2-City

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:3000/api/health || exit 1

CMD ["sh", "-c", ": \"${GEOIP_EDITION_ID:=GeoLite2-City}\"; : \"${GEOIP_DB_PATH:=/app/apps/web/data/${GEOIP_EDITION_ID}.mmdb}\"; export GEOIP_EDITION_ID GEOIP_DB_PATH; if [ -n \"$GEO_DATABASE_URL\" ] || { [ -n \"$MAXMIND_ACCOUNT_ID\" ] && [ -n \"$MAXMIND_LICENSE_KEY\" ]; }; then node apps/web/scripts/download-geoip.mjs || echo '[geoip] Download failed; starting without GeoIP database.'; fi; exec node apps/web/server.js"]
