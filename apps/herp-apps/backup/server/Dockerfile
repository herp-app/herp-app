FROM node:lts-buster

MAINTAINER "HIS Print & Service"

RUN npm install forever -g

# Create app directory
RUN mkdir -p /usr/src/app && mkdir -p /usr/src/configuration
ADD ./ /usr/src/app

WORKDIR /usr/src/app

RUN npm install && npm run build

# ARG env=production
# ENV NODE_ENV=$env

# Bundle app source
CMD [ "forever", "./build/index.js" ]
