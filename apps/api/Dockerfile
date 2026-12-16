# herp core image — API + bundled web SPA in one container.
#
# Build from the REPO ROOT (the whole pnpm workspace is needed):
#   docker build -f apps/api/Dockerfile -t registry.his/herp-app:<version> .
#
# Two stages: the builder installs the workspace, compiles the api, builds the web SPA and prunes
# to a self-contained production deployment; the runtime carries only node + that deployment.

# ---- Builder ---------------------------------------------------------------
FROM node:24-alpine AS builder

# Toolchain for native modules without a musl prebuild (e.g. better-sqlite3 pulled in dev).
RUN apk add --no-cache python3 make g++ libc6-compat

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@10.14.0 --activate

WORKDIR /repo
COPY . .

# Install the whole workspace (incl. dev deps — needed to compile). Native modules build here.
RUN pnpm install --frozen-lockfile

# Build shared packages → web SPA → api (compile, copy configs, write manifest, bundle the UI).
# build:lint (eslint) is intentionally skipped — linting is a CI gate, not an image concern.
RUN pnpm --filter herp-expressions --filter herp-blocks --filter herp-context --filter herp-types --filter herp-core --filter herp-times --filter herp-widget run build \
 && pnpm --filter web run build \
 && pnpm --filter api run build:compile \
 && pnpm --filter api run build:configs \
 && pnpm --filter api run build:manifest \
 && pnpm --filter api run build:ui

# Self-contained production deployment (prod deps + built files) into /app. --legacy copies the
# workspace deps in (pnpm 10 otherwise refuses non-injected deploys); the `files` fields on each
# package ensure the built lib/build output travels despite the repo .gitignore.
RUN pnpm --filter api --legacy deploy --prod /app

# ---- Runtime ---------------------------------------------------------------
FROM node:24-alpine AS runtime
LABEL maintainer="HIS Print & Service"

# musl runtime shim some prebuilt native addons expect.
RUN apk add --no-cache libc6-compat

ENV NODE_ENV=production
WORKDIR /usr/src/app

COPY --from=builder /app ./

# The core is an SDK package too: its self-update discovery reads the package metadata at the image
# WORKDIR (manifest.yml, releases/, migrations/) through readManifestFromImage/readFromImage — the
# same contract every managed app image follows. The build emits them under build/ alongside the
# compiled code, so surface them at the workdir; otherwise the followed image reads as "no manifest"
# and the updater always reports "nothing to update". (Task C moves build:manifest to write here
# directly, making this copy unnecessary.)
RUN cp build/manifest.yml manifest.yml \
 && cp -r build/releases releases \
 && if [ -d build/migrations ]; then cp -r build/migrations migrations; fi

# The core reads/writes these under the workdir; the compose bind-mounts host folders here.
# serverconfig is where the resolved config.<env>.json is expected (config.production.json mount).
RUN mkdir -p configurations data/blobs logs serverconfig

# Plain node, no in-image supervisor: restarts are docker's job (compose: restart: unless-stopped),
# and a supervisor would swallow the exit codes the update candidate and updater communicate with.
CMD [ "node", "build/index.js" ]
