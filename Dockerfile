# API server image. Build from the repo root: docker build -t orso-api .
FROM node:22-alpine AS build
WORKDIR /repo
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
COPY apps/mobile/package.json apps/mobile/
RUN pnpm install --frozen-lockfile --filter @orso/server...
COPY packages/core packages/core
COPY apps/server apps/server
RUN pnpm --filter @orso/server build && pnpm --filter @orso/server --prod deploy --legacy /out

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/package.json ./
COPY --from=build /repo/apps/server/dist ./dist
# Users, sessions, usage and the news/reaction history live in SQLite here: mount a volume.
RUN mkdir -p /app/data && chown node:node /app/data
VOLUME /app/data
ENV DATABASE_PATH=/app/data/orso.db
USER node
EXPOSE 8787
CMD ["node", "dist/index.js"]
