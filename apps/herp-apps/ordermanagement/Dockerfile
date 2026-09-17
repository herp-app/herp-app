# syntax=docker/dockerfile:1
#
# Build from the repository root, not from this directory:
#   docker build -f apps/herp-apps/ordermanagement/Dockerfile -t registry.his/herp/ordermanagement:dev .
#
# The app depends on the herp-app / herp-connect / herp-types workspace
# packages, so the whole workspace has to be part of the build context.

FROM node:24-alpine AS build
# With PNPM_HOME set, pnpm keeps its content-addressable store under $PNPM_HOME/store —
# the one place the cache mount below has to cover.
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable
WORKDIR /repo

# Manifests first, so the install layer survives every change that does not touch a
# dependency — without this the 500 MB of node_modules are rebuilt, and therefore
# re-pushed, whenever a single source file changes.
COPY --parents pnpm-lock.yaml pnpm-workspace.yaml package.json packages/*/package.json apps/herp-apps/ordermanagement/package.json ./

# The store rides in a build-cache mount: packages download once and every later build
# reuses them — without it each build pulled all ~780 packages fresh and left them behind
# as another ~1 GB of dead build-cache layers.
#
# TODO: back to --frozen-lockfile once pnpm-lock.yaml carries the dockerode
# entries from apps/api; it currently predates them and CI would fail too.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --no-frozen-lockfile --filter herp-app-ordermanagement...

COPY . .
RUN pnpm --filter herp-app-ordermanagement... build

# Only runtime dependencies travel into the image: build tools, test runners and a widget bundle's
# own dependencies are dropped here. A prod install over the dev one only unlinks, so node_modules
# is removed first and relinked from the store.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    find . -name node_modules -type d -prune -exec rm -rf {} + \
 && pnpm install --prod --offline --no-frozen-lockfile --filter herp-app-ordermanagement...

FROM node:24-alpine AS runtime

ENV NODE_ENV=production
WORKDIR /repo

# Three layers by rate of change, largest and most stable first. pnpm links workspace
# packages by relative symlink within /repo, so node_modules and packages have to travel
# together — but they can travel in separate layers, and only the small ones are pushed
# again after a code or configuration change.
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/packages ./packages
COPY --from=build /repo/apps/herp-apps/ordermanagement ./apps/herp-apps/ordermanagement

# Everything the app is read from here: manifest.yml and the folders it names, and
# `configuration/`, which the core bind-mounts so the credentials survive an update. The
# core reads this WORKDIR off the image to find them, so moving it moves both sides at once.
WORKDIR /repo/apps/herp-apps/ordermanagement

# herp-app defaults to 6100, and that is the port the core publishes in its
# host-reachable dev mode. Override with app__server__port if needed.
EXPOSE 6100
CMD ["node", "build/index.js"]
