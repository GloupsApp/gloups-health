# syntax=docker/dockerfile:1
FROM oven/bun:1.4.4@sha256:1d22548f177f4ff38e0c15baa3c2c46c6c2060ba2d1bc573bb4720b407548f1d AS bun

FROM node:26.12.1-bookworm-slim@sha256:88e480776c6149ff1d098cd304f44bf18057fb5d284a3329b78162d29821e28c AS build-base
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
ENV DO_NOT_TRACK=1

FROM build-base AS lock-input
# Keep every workspace manifest alongside the reviewed lockfile so frozen
# installation resolves the same dependency graph as the development checkout.
COPY package.json bun.lock ./
COPY packages/gloups-docs/package.json ./packages/gloups-docs/package.json
COPY packages/gloups-e2e/package.json ./packages/gloups-e2e/package.json
COPY packages/gloups-mobile/package.json ./packages/gloups-mobile/package.json
COPY packages/gloups-server/package.json ./packages/gloups-server/package.json
COPY packages/gloups-shared/package.json ./packages/gloups-shared/package.json
COPY packages/gloups-ui/package.json ./packages/gloups-ui/package.json

FROM lock-input AS dependencies
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile --ignore-scripts

FROM dependencies AS builder
COPY nx.json tsconfig.paths.json ./
COPY packages/gloups-server ./packages/gloups-server
COPY packages/gloups-shared ./packages/gloups-shared
RUN NX_DAEMON=false bun run api:build

FROM lock-input AS production-dependencies
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile --production --omit=peer --ignore-scripts --filter @gloups/api --filter @gloups/shared \
    && mkdir -p packages/gloups-server/node_modules packages/gloups-shared/node_modules

FROM node:26.12.1-bookworm-slim@sha256:88e480776c6149ff1d098cd304f44bf18057fb5d284a3329b78162d29821e28c AS runner
ARG REVISION=unknown
LABEL org.opencontainers.image.source="https://github.com/GloupsApp/gloups-health" \
      org.opencontainers.image.revision=$REVISION
ENV NODE_ENV=production RELEASE_REVISION=$REVISION
WORKDIR /app
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=production-dependencies /app/packages/gloups-server/node_modules ./packages/gloups-server/node_modules
COPY --from=production-dependencies /app/packages/gloups-shared/node_modules ./packages/gloups-shared/node_modules
COPY --from=builder /app/packages/gloups-server/package.json ./packages/gloups-server/package.json
COPY --from=builder /app/packages/gloups-server/dist ./packages/gloups-server/dist
COPY --from=builder /app/packages/gloups-server/drizzle ./packages/gloups-server/drizzle
COPY --from=builder /app/packages/gloups-shared/package.json ./packages/gloups-shared/package.json
COPY --from=builder /app/packages/gloups-shared/contracts/dist ./packages/gloups-shared/contracts/dist
COPY --from=builder /app/packages/gloups-shared/contracts/generated/dist ./packages/gloups-shared/contracts/generated/dist
USER node
EXPOSE 4345
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "--input-type=module", "-e", "const r = await fetch('http://127.0.0.1:' + (process.env.PORT || '4345') + '/healthz', {signal: AbortSignal.timeout(4000)}); process.exit(r.ok ? 0 : 1)"]
CMD ["node", "--import", "./packages/gloups-server/dist/instrumentation.js", "packages/gloups-server/dist/main.js"]
