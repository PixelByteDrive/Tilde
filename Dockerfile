# Two images from one build: "app" runs the API, worker and migrations,
# "web" is Caddy serving the built web app in front of the API.
FROM oven/bun:1.5.0-slim AS source
WORKDIR /app
COPY . .

FROM source AS web-build
RUN bun install --frozen-lockfile && bun run build

FROM source AS app-build
RUN bun install --frozen-lockfile --production

FROM oven/bun:1.5.0-slim AS app
WORKDIR /app
ENV NODE_ENV=production STORAGE_DIR=/data
COPY --from=app-build /app /app
# A new volume mounted here takes this ownership.
RUN mkdir /data && chown bun:bun /data
USER bun

FROM caddy:2-alpine AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=web-build /app/apps/web/dist /srv
