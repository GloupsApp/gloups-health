# syntax=docker/dockerfile:1
# Build from the repository root:
#   docker build --target gloups -f packages/gloups-docker/gloups/Dockerfile .
#   docker build --target web -f packages/gloups-docker/gloups/Dockerfile .
FROM oven/bun:1.4.4@sha256:1d22548f177f4ff38e0c15baa3c2c46c6c2060ba2d1bc573bb4720b407548f1d AS base
WORKDIR /app
ENV DO_NOT_TRACK=1

FROM base AS manifests
# A frozen install needs every workspace manifest, to resolve the reviewed lockfile.
COPY package.json bun.lock ./
COPY packages/gloups-e2e/package.json ./packages/gloups-e2e/package.json
COPY packages/gloups-front/package.json ./packages/gloups-front/package.json
COPY packages/gloups-mobile/package.json ./packages/gloups-mobile/package.json
COPY packages/gloups-server/package.json ./packages/gloups-server/package.json
COPY packages/gloups-shared/package.json ./packages/gloups-shared/package.json
COPY packages/gloups-shared/contracts/package.json ./packages/gloups-shared/contracts/package.json
COPY packages/gloups-ui/package.json ./packages/gloups-ui/package.json
COPY packages/gloups-web/package.json ./packages/gloups-web/package.json

FROM manifests AS builder
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile --ignore-scripts
COPY nx.json tsconfig*.json ./
COPY packages/gloups-shared ./packages/gloups-shared
RUN NX_DAEMON=false bun run contracts:build

FROM manifests AS production-dependencies
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile --production --omit=peer --ignore-scripts \
      --filter @gloups/api --filter @gloups/contracts \
    && mkdir -p packages/gloups-server/node_modules packages/gloups-shared/contracts/node_modules

FROM base AS gloups
ARG REVISION=unknown
LABEL org.opencontainers.image.source="https://github.com/GloupsApp/gloups-health" \
      org.opencontainers.image.revision=$REVISION
ENV NODE_ENV=production RELEASE_REVISION=$REVISION PORT=4345 \
    GLOUPS_PHOTO_DIR=/data/photos GLOUPS_CATALOG_DIR=/data/catalog
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=production-dependencies /app/packages/gloups-server/node_modules ./packages/gloups-server/node_modules
COPY --from=production-dependencies /app/packages/gloups-shared/contracts/node_modules ./packages/gloups-shared/contracts/node_modules
COPY --from=builder /app/packages/gloups-shared/contracts/package.json ./packages/gloups-shared/contracts/package.json
COPY --from=builder /app/packages/gloups-shared/contracts/dist ./packages/gloups-shared/contracts/dist
COPY packages/gloups-server/package.json ./packages/gloups-server/package.json
COPY packages/gloups-server/data ./packages/gloups-server/data
COPY packages/gloups-server/drizzle ./packages/gloups-server/drizzle
COPY packages/gloups-server/src ./packages/gloups-server/src
# The offline catalogue is built where it is served, into /data/catalog.
COPY packages/gloups-server/scripts/build-offline-catalog.ts ./packages/gloups-server/scripts/build-offline-catalog.ts
COPY --chmod=0755 packages/gloups-docker/gloups/entrypoint.sh /app/entrypoint.sh
RUN mkdir -p /data/photos /data/catalog && chown -R bun:bun /data
WORKDIR /app/packages/gloups-server
USER bun
VOLUME ["/data"]
EXPOSE 4345
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["bun", "-e", "const r = await fetch(`http://127.0.0.1:${process.env.PORT}/healthz`, { signal: AbortSignal.timeout(4000) }); process.exit(r.ok ? 0 : 1)"]
ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["bun", "src/main.ts"]

# The web, at my.gloups.app: sign-in, and the consent agents send people to.
FROM builder AS web-builder
# Next.js writes these into the pages, so they are fixed per image.
ARG GLOUPS_API_URL=https://api.gloups.app
ARG GLOUPS_SOCIAL=
ENV NEXT_PUBLIC_GLOUPS_API_URL=$GLOUPS_API_URL NEXT_PUBLIC_GLOUPS_SOCIAL=$GLOUPS_SOCIAL \
    NEXT_TELEMETRY_DISABLED=1
COPY packages/gloups-ui ./packages/gloups-ui
COPY packages/gloups-web ./packages/gloups-web
RUN cd packages/gloups-web && bun run build

FROM base AS web
ARG REVISION=unknown
# The values web-builder fixed in the pages, so a release can check the image.
ARG GLOUPS_API_URL=https://api.gloups.app
ARG GLOUPS_SOCIAL=
LABEL org.opencontainers.image.source="https://github.com/GloupsApp/gloups-health" \
      org.opencontainers.image.revision=$REVISION \
      app.gloups.web.api-url=$GLOUPS_API_URL \
      app.gloups.web.social=$GLOUPS_SOCIAL
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=4346 HOSTNAME=0.0.0.0
COPY --from=web-builder /app/packages/gloups-web/.next/standalone ./
COPY --from=web-builder /app/packages/gloups-web/.next/static ./packages/gloups-web/.next/static
WORKDIR /app/packages/gloups-web
USER bun
EXPOSE 4346
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD ["bun", "-e", "const r = await fetch(`http://127.0.0.1:${process.env.PORT}/sign-in`, { signal: AbortSignal.timeout(4000) }); process.exit(r.ok ? 0 : 1)"]
CMD ["bun", "server.js"]
