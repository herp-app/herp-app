FROM node:lts-alpine

RUN apk add --no-cache tzdata
ENV TZ=Europe/Berlin
RUN npm install forever -g

# Running inside the privileged container: reach the host via nsenter.
ENV BACKUP_ENV=docker

# Create app directory
RUN mkdir -p /usr/src/app && mkdir -p /usr/src/configuration
ADD ./ /usr/src/app

WORKDIR /usr/src/app

RUN npm install && npm run build

# Bundle app source
CMD [ "forever", "./build/index.js" ]
