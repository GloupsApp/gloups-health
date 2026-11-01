# syntax=docker/dockerfile:1
FROM oven/bun:1.4.4@sha256:1d22548f177f4ff38e0c15baa3c2c46c6c2060ba2d1bc573bb4720b407548f1d AS bun

FROM node:26.12.1-bookworm-slim@sha256:88e480776c6149ff1d098cd304f44bf18057fb5d284a3329b78162d29821e28c AS build-base
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
ENV DO_NOT_TRACK=1

FROM build-base AS pruner
COPY . .
RUN bun x --package turbo@2.11.10 turbo prune @gloups/api --docker

FROM build-base AS lock-input
COPY --from=pruner /app/out/json/ .
# Turbo's Bun prune can change hoisted resolutions. Keep the reviewed lockfile
# and workspace manifests for frozen installation; only API source is built.
COPY package.json bun.lock ./
COPY apps/docs/package.json ./apps/docs/package.json
COPY apps/mobile/package.json ./apps/mobile/package.json
COPY packages/ui/package.json ./packages/ui/package.json

FROM lock-input AS dependencies
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile --ignore-scripts

FROM dependencies AS builder
COPY --from=pruner /app/out/full/ .
COPY package.json bun.lock ./
COPY tsconfig.paths.json ./
RUN bun run api:build

FROM lock-input AS production-dependencies
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile --production --omit=peer --ignore-scripts --filter @gloups/api --filter @gloups/contracts

FROM node:26.12.1-bookworm-slim@sha256:88e480776c6149ff1d098cd304f44bf18057fb5d284a3329b78162d29821e28c AS runner
ARG REVISION=unknown
LABEL org.opencontainers.image.source="https://github.com/GloupsApp/gloups-health" \
      org.opencontainers.image.revision=$REVISION
ENV NODE_ENV=production
WORKDIR /app
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=production-dependencies /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=production-dependencies /app/packages/contracts/node_modules ./packages/contracts/node_modules
COPY --from=builder /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/drizzle ./apps/api/drizzle
COPY --from=builder /app/packages/contracts/package.json ./packages/contracts/package.json
COPY --from=builder /app/packages/contracts/dist ./packages/contracts/dist
COPY --from=builder /app/packages/contracts/generated/dist ./packages/contracts/generated/dist
USER node
EXPOSE 4345
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "--input-type=module", "-e", "const r = await fetch('http://127.0.0.1:' + (process.env.PORT || '4345') + '/healthz', {signal: AbortSignal.timeout(4000)}); process.exit(r.ok ? 0 : 1)"]
CMD ["node", "apps/api/dist/main.js"]
