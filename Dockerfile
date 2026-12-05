# ---------------------------------------------------------------------------
# Forest Ice Fire - production images
#
# Two final targets are built from one Dockerfile:
#   --target server  Node.js process that owns rooms and the authoritative sim
#   --target nginx   Nginx serving the built client and reverse-proxying WSS
#
# `docker compose build` builds both (see compose.yaml).
# ---------------------------------------------------------------------------

# ---- Stage 1: build -------------------------------------------------------
FROM node:22-bookworm-slim AS build

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH

RUN corepack enable

WORKDIR /app

# Manifests first, so the dependency layer survives source-only changes.
# All four workspace packages must be present: the frozen lockfile is validated
# against every manifest in pnpm-workspace.yaml.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY client/package.json ./client/
COPY tests/package.json ./tests/

RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile

COPY tsconfig.base.json ./
COPY shared ./shared
COPY server ./server
COPY client ./client

# `shared` is built first: the server's compiled output imports
# `@forest-ice-fire/shared`, which resolves to shared/dist at runtime.
RUN pnpm --filter @forest-ice-fire/shared build \
 && pnpm --filter @forest-ice-fire/server build

# The client bundle is built separately so VITE_SERVER_URL can be injected.
# In production the browser talks to the same origin that serves the page, and
# Nginx forwards /socket.io to the server. Vite inlines VITE_* at build time,
# and a value already in the environment wins over any .env file, so passing
# "/" here makes socket.io-client resolve to window.location.origin.
FROM build AS client-build
ARG VITE_SERVER_URL=/
ENV VITE_SERVER_URL=${VITE_SERVER_URL}
RUN pnpm --filter @forest-ice-fire/client build

# ---- Stage 2: server runtime ---------------------------------------------
FROM node:22-bookworm-slim AS server

ENV NODE_ENV=production
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH

RUN corepack enable \
 && groupadd --system --gid 1001 app \
 && useradd --system --uid 1001 --gid app --home /app app

WORKDIR /app

# Only the server and its workspace dependency are installed, and only their
# production dependencies (fastify, socket.io, zod). The client's Phaser bundle
# is not needed at runtime.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY client/package.json ./client/
COPY tests/package.json ./tests/

RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod \
      --filter @forest-ice-fire/server --filter @forest-ice-fire/shared \
 && pnpm store prune

COPY --from=build /app/shared/dist ./shared/dist
COPY --from=build /app/server/dist ./server/dist

USER app

# Inside a container the server must listen on all interfaces for the nginx
# service to reach it. compose.yaml also sets these, but the defaults here keep
# a bare `docker run` working.
ENV HOST=0.0.0.0
ENV PORT=3000

EXPOSE 3000

WORKDIR /app/server
CMD ["node", "dist/index.js"]

# ---- Stage 3: nginx runtime ----------------------------------------------
FROM nginx:1.27-alpine AS nginx

# Served at the document root; Nginx config lives in compose-mounted conf.
COPY --from=client-build /app/client/dist /usr/share/nginx/html

# The active server block is mounted from deploy/nginx by compose.yaml so the
# HTTP-only and TLS variants can be swapped without rebuilding the image.
RUN rm -f /etc/nginx/conf.d/default.conf

EXPOSE 80 443

# `nginx -g 'daemon off;'` is the image default; nothing to override.
