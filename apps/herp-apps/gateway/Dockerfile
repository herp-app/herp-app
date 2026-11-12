# syntax=docker/dockerfile:1
#
# Build from the repository root, not from this directory:
#   docker build -f apps/herp-apps/gateway/Dockerfile -t registry.his/herp/gateway:dev .
#
# The app depends on the herp-app / herp-connect / herp-types workspace
# packages, so the whole workspace has to be part of the build context.

FROM node:24-alpine AS build
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable
WORKDIR /repo

# Manifests first, so the install layer survives every change that does not touch a dependency.
COPY --parents pnpm-lock.yaml pnpm-workspace.yaml package.json packages/*/package.json apps/herp-apps/gateway/package.json ./

RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --no-frozen-lockfile --filter herp-app-gateway...

COPY . .
RUN pnpm --filter herp-app-gateway... build

# Only runtime dependencies travel into the image: build tools, test runners and a widget bundle's
# own dependencies are dropped here. A prod install over the dev one only unlinks, so node_modules
# is removed first and relinked from the store.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    find . -name node_modules -type d -prune -exec rm -rf {} + \
 && pnpm install --prod --no-frozen-lockfile --filter herp-app-gateway...

FROM node:24-alpine AS runtime

ENV NODE_ENV=production
WORKDIR /repo

COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/packages ./packages
COPY --from=build /repo/apps/herp-apps/gateway ./apps/herp-apps/gateway

# Everything the app is read from here: manifest.yml and the folders it names, and
# `configuration/`, which the core bind-mounts so the credentials survive an update.
WORKDIR /repo/apps/herp-apps/gateway

# 6100 is the core-facing SDK port. The public api comes through the core (herp Cloud), not a port of its own.
EXPOSE 6100
CMD ["node", "build/index.js"]
