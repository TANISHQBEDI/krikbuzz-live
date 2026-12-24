# One image that runs the whole app on a single host (Render free web service, see deploy/render/):
# Caddy on $PORT -> web (Next.js) + 2 API instances (/api, /ws), plus the Worker. Postgres and Redis are external.

FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
# Only so `prisma generate` can load prisma.config.ts at build time; the real URL comes from the environment.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
COPY . .
# postinstall builds packages/shared and generates the Prisma client
RUN npm ci
# NEXT_PUBLIC_API_URL stays unset: the browser calls /api and /ws on the same origin as the page.
RUN npm run build -w @krikbuzz/api && npm run build -w @krikbuzz/web

# Runtime packages of the API only (includes prisma + tsx for migrations and the seed). The web server
# brings its own trimmed node_modules in .next/standalone, so Next, React and all build tools stay out.
FROM node:24-bookworm-slim AS api-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev --ignore-scripts -w @krikbuzz/api && npm cache clean --force \
  && mkdir -p apps/api/node_modules

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=caddy:2-alpine /usr/bin/caddy /usr/bin/caddy
COPY --from=api-deps /app/package.json ./package.json
COPY --from=api-deps /app/node_modules ./node_modules
COPY --from=build /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=build /app/packages/shared/dist ./packages/shared/dist
COPY --from=build /app/apps/api/package.json /app/apps/api/prisma.config.ts ./apps/api/
# npm nests a package here when the API needs a different version than the hoisted one
COPY --from=api-deps /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/apps/api/prisma ./apps/api/prisma
COPY --from=build /app/apps/api/dist ./apps/api/dist
# The seed imports the generated client from src/ (run by tsx)
COPY --from=build /app/apps/api/src/generated ./apps/api/src/generated
# Web: the self-contained standalone server, plus the static files it does not copy itself
COPY --from=build /app/apps/web/.next/standalone ./web
COPY --from=build /app/apps/web/.next/static ./web/apps/web/.next/static
COPY --from=build /app/apps/web/public ./web/apps/web/public
COPY deploy/render ./deploy/render
EXPOSE 10000
CMD ["bash", "/app/deploy/render/start.sh"]
