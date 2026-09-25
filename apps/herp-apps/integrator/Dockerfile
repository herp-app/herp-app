# syntax=docker/dockerfile:1
#
# Build from the repository root, not from this directory:
#   docker build -f apps/herp-apps/integrator/Dockerfile -t registry.his/herp/integrator:dev .
#
# The app depends on the herp-app / herp-connect / herp-types workspace
# packages, so the whole workspace has to be part of the build context.

FROM node:24-alpine AS build
# With PNPM_HOME set, pnpm keeps its content-addressable store under $PNPM_HOME/store —
# the one place the cache mount below has to cover.
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable
# sqlite3 / better-sqlite3 fall back to a node-gyp build when no musl prebuilt
# binary matches this node version — the toolchain has to be present for that.
RUN apk add --no-cache python3 make g++
WORKDIR /repo

# Manifests first, so the install layer survives every change that does not touch a
# dependency — without this the node_modules are rebuilt, and therefore re-pushed,
# whenever a single source file changes.
COPY --parents pnpm-lock.yaml pnpm-workspace.yaml package.json packages/*/package.json apps/herp-apps/integrator/package.json ./

# The store rides in a build-cache mount: packages download once and every later build
# reuses them.
#
# TODO: back to --frozen-lockfile once pnpm-lock.yaml carries the dockerode
# entries from apps/api; it currently predates them and CI would fail too.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --no-frozen-lockfile --filter herp-app-integrator...

COPY . .
RUN pnpm --filter herp-app-integrator... build

# Only runtime dependencies travel into the image: build tools, test runners and a widget bundle's
# own dependencies are dropped here. A prod install over the dev one only unlinks, so node_modules
# is removed first and relinked from the store.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    find . -name node_modules -type d -prune -exec rm -rf {} + \
 && pnpm install --prod --no-frozen-lockfile --filter herp-app-integrator...

# sqlite3 sits on the workspace's ignoredBuiltDependencies, so pnpm never runs its install
# script and no binding exists for this node/musl — the hash table needs one. Built here,
# after the prod install, with the toolchain of this stage; the runtime stage inherits it.
RUN cd node_modules/.pnpm/sqlite3@*/node_modules/sqlite3 && npm run install

FROM node:24-alpine AS runtime

ENV NODE_ENV=production
WORKDIR /repo

# Three layers by rate of change, largest and most stable first. pnpm links workspace
# packages by relative symlink within /repo, so node_modules and packages have to travel
# together — but they can travel in separate layers, and only the small ones are pushed
# again after a code or configuration change.
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/packages ./packages
COPY --from=build /repo/apps/herp-apps/integrator ./apps/herp-apps/integrator

# Everything the app reads lives here: manifest.yml and the folders it names, and
# `configuration/`, which the core bind-mounts so sync configs and the hash database
# survive an update. The core reads this WORKDIR off the image to find them, so moving
# it moves both sides at once.
WORKDIR /repo/apps/herp-apps/integrator

# herp-app defaults to 6100, and that is the port the core publishes in its
# host-reachable dev mode. Override with app__server__port if needed.
EXPOSE 6100
CMD ["node", "build/index.js"]
