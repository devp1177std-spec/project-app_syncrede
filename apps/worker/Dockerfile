# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates ffmpeg \
    && rm -rf /var/lib/apt/lists/*

# 1. Prune monorepo to @social/worker and its workspace dependencies
FROM base AS pruner
COPY . .
RUN npx turbo@2.11.7 prune @social/worker --docker

# 2. Install dependencies from pruned lockfile
FROM base AS installer
COPY --from=pruner /app/out/json/ .
RUN npm ci

# 3. Generate Prisma client and build @social/worker + workspace packages
FROM base AS builder
COPY --from=installer /app/ .
COPY --from=pruner /app/out/full/ .

RUN npm run db:generate --workspace=@social/database \
    && npx turbo run build --filter=@social/worker...

# 4. Production runner (non-root)
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production

RUN addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 --ingroup nodejs worker \
    && mkdir -p /app/uploads /tmp/video-work \
    && chown -R worker:nodejs /app/uploads /tmp/video-work

COPY --from=builder --chown=worker:nodejs /app/package.json ./package.json
COPY --from=builder --chown=worker:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=worker:nodejs /app/packages ./packages
COPY --from=builder --chown=worker:nodejs /app/apps/worker/package.json ./apps/worker/package.json
COPY --from=builder --chown=worker:nodejs /app/apps/worker/dist ./apps/worker/dist

USER worker

CMD ["node", "apps/worker/dist/index.js"]
