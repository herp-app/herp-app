FROM node:lts-alpine

MAINTAINER "HIS Print & Service"

RUN npm install forever -g

# Create app directory
RUN mkdir -p /usr/src/app && mkdir -p /usr/src/configurations
ADD ./build/src /usr/src/app
ADD ./node_modules /usr/src/app/node_modules
WORKDIR /usr/src/app

ARG env=production
ENV NODE_ENV=$env

# Bundle app source
CMD [ "forever", "./index.js" ]