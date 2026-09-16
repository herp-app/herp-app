FROM node:24-bookworm

RUN npm install forever -g

RUN mkdir -p /usr/src/app && mkdir -p /usr/src/configuration
ADD ./ /usr/src/app

WORKDIR /usr/src/app

RUN npm install && npm run build

CMD [ "forever", "./build/index.js" ]
