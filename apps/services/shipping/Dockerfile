# syntax=docker/dockerfile:1
#
# Build from the repository root, not from this directory:
#   docker build -f apps/services/shipping/Dockerfile -t registry.his/herp/shipping:dev .
#
# The service depends on the herp-service / herp-connect / herp-types workspace
# packages, so the whole workspace has to be part of the build context.

FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /repo

COPY . .

# Only install what this service and its workspace dependencies need.
# TODO: back to --frozen-lockfile once pnpm-lock.yaml carries the dockerode
# entries from apps/api; it currently predates them and CI would fail too.
RUN pnpm install --no-frozen-lockfile --filter herp-service-shipping...
RUN pnpm --filter herp-service-shipping... build

# The workspace tree travels as a whole: pnpm links workspace packages by relative
# symlink inside /repo, so the runtime stage cannot cherry-pick the service alone.
# That also means devDependencies stay in the image — slimming this down belongs to
# the service packaging rework, not here.
FROM node:22-alpine AS runtime

ENV NODE_ENV=production

COPY --from=build /repo /repo
WORKDIR /repo/apps/services/shipping

# defineService() writes its instance configuration here.
RUN mkdir -p configuration

# herp-service defaults to 6100, and that is the port the core publishes in its
# host-reachable dev mode. Override with service__server__port if needed.
EXPOSE 6100
CMD ["node", "build/index.js"]
