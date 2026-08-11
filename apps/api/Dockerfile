FROM node:lts-alpine

LABEL maintainer="HIS Print & Service"

# Create app directory
RUN mkdir -p /usr/src/app && mkdir -p /usr/src/configurations
ADD ./build /usr/src/app
WORKDIR /usr/src/app

ARG env=production
ENV NODE_ENV=$env

# Plain node, no in-image supervisor: restarts are docker's job (the core updater sets
# `restart: unless-stopped` on the container it creates; compose files should do the same),
# and a supervisor in front of the process would swallow the exit codes the update
# candidate and the updater communicate with.
CMD [ "node", "./index.js" ]