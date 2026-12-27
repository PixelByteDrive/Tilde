# One image for every part of Tilde: the API, the worker, migrations, and Caddy
# serving the web app. Releases publish it for amd64 and arm64.
# The build stages run on the build machine and nothing runs in the final stage,
# so building for another architecture needs no emulation.
FROM --platform=$BUILDPLATFORM oven/bun:1.5.0-slim AS source
WORKDIR /app
COPY . .

FROM source AS web-build
RUN bun install --frozen-lockfile && bun run build

FROM source AS app-build
ARG TARGETARCH
# Some dependencies ship native code, so ask for the target's.
RUN bun install --frozen-lockfile --production --os=linux \
  --cpu="$([ "$TARGETARCH" = amd64 ] && echo x64 || echo "$TARGETARCH")" \
  && mkdir /data

FROM caddy:2-alpine AS caddy

FROM oven/bun:1.5.0-slim
LABEL org.opencontainers.image.source=https://github.com/PixelByteDrive/Tilde \
  org.opencontainers.image.description="Self-hosted customer support helpdesk" \
  org.opencontainers.image.licenses=GPL-3.0-or-later
WORKDIR /app
# The XDG folders are where Caddy keeps certificates and its own state.
ENV NODE_ENV=production STORAGE_DIR=/data XDG_DATA_HOME=/data XDG_CONFIG_HOME=/config
COPY --from=app-build /app /app
# A new volume mounted here takes this ownership.
COPY --from=app-build --chown=bun:bun /data /data
COPY --from=caddy /usr/bin/caddy /usr/bin/caddy
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=web-build /app/apps/web/dist /srv
USER bun
