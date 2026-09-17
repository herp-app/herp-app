# syntax=docker/dockerfile:1
#
# Build from the repository root, not from this directory:
#   docker build -f apps/herp-apps/webdav/Dockerfile -t registry.his/herp-apps/webdav:dev .
#
# The app depends on the herp-app / herp-context / herp-expressions workspace packages,
# so the whole workspace has to be part of the build context.

FROM node:24-alpine AS build
# With PNPM_HOME set, pnpm keeps its content-addressable store under $PNPM_HOME/store —
# the one place the cache mount below has to cover.
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable
WORKDIR /repo

# Manifests first, so the install layer survives every change that does not touch a
# dependency — without this the whole node_modules tree is rebuilt, and therefore
# re-pushed, whenever a single source file changes.
COPY --parents pnpm-lock.yaml pnpm-workspace.yaml package.json packages/*/package.json apps/herp-apps/webdav/package.json ./

# The store rides in a build-cache mount: packages download once and every later build
# reuses them, instead of leaving another copy behind as a dead build-cache layer.
#
# TODO: back to --frozen-lockfile once pnpm-lock.yaml carries the dockerode
# entries from apps/api; it currently predates them and CI would fail too.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --no-frozen-lockfile --filter herp-app-webdav...

COPY . .
RUN pnpm --filter herp-app-webdav... build

# Only runtime dependencies travel into the image: build tools, test runners and a widget bundle's
# own dependencies are dropped here. A prod install over the dev one only unlinks, so node_modules
# is removed first and relinked from the store.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    find . -name node_modules -type d -prune -exec rm -rf {} + \
 && pnpm install --prod --offline --no-frozen-lockfile --filter herp-app-webdav...

FROM node:24-alpine AS runtime

ENV NODE_ENV=production
WORKDIR /repo

# Three layers by rate of change, largest and most stable first. pnpm links workspace
# packages by relative symlink within /repo, so node_modules and packages have to travel
# together — but they can travel in separate layers, and only the small ones are pushed
# again after a code or configuration change.
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/packages ./packages
COPY --from=build /repo/apps/herp-apps/webdav ./apps/herp-apps/webdav

# Everything the app is read from here: manifest.yml and the folders it names, and
# `configuration/`, which the core bind-mounts so the credentials survive an update. The
# core reads this WORKDIR off the image to find them, so moving it moves both sides at once.
WORKDIR /repo/apps/herp-apps/webdav

# The file logger writes next to the app; create it in the image so the first write does not
# depend on the directory being creatable under the workdir at runtime.
RUN mkdir -p logs

# 6100 is the core-facing port a managed container is addressed under; 7100 carries the DAV
# endpoint — the one the manifest declares as ingress and an operator publishes.
EXPOSE 6100 7100
CMD ["node", "build/index.js"]
