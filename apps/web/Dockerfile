FROM node:lts-alpine

RUN npm install forever -g

# Create app directory
RUN mkdir -p /usr/src
ADD ./build /usr/src/build
ADD ./server /usr/src/server
WORKDIR /usr/src/server

ARG env=production
ENV NODE_ENV=$env

# Bundle app source
CMD [ "forever", "./index.js" ]