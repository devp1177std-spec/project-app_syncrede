# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*

# 1. Prune monorepo to @social/api and its workspace dependencies
FROM base AS pruner
COPY . .
RUN npx turbo@2.11.7 prune @social/api --docker

# 2. Install dependencies from pruned lockfile
FROM base AS installer
COPY --from=pruner /app/out/json/ .
RUN npm ci

# 3. Generate Prisma client and build @social/api + workspace packages
FROM base AS builder
COPY --from=installer /app/ .
COPY --from=pruner /app/out/full/ .

RUN npm run db:generate --workspace=@social/database \
    && npx turbo run build --filter=@social/api...

# 4. Migration runner stage (one-shot Prisma migrate deploy)
FROM builder AS migrate
WORKDIR /app
CMD ["npx", "prisma", "migrate", "deploy", "--schema=packages/database/prisma/schema.prisma"]

# 5. Production runner (non-root)
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production \
    PORT=4000

RUN addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 --ingroup nodejs nestjs \
    && mkdir -p /app/uploads \
    && chown -R nestjs:nodejs /app/uploads

COPY --from=builder --chown=nestjs:nodejs /app/package.json ./package.json
COPY --from=builder --chown=nestjs:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=nestjs:nodejs /app/packages ./packages
COPY --from=builder --chown=nestjs:nodejs /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder --chown=nestjs:nodejs /app/apps/api/dist ./apps/api/dist

USER nestjs
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD curl -fsS http://127.0.0.1:4000/api/health || exit 1

CMD ["node", "apps/api/dist/main.js"]
