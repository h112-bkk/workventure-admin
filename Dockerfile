FROM node:24-alpine

WORKDIR /app

COPY package.json ./
COPY src ./src
COPY public ./public

RUN mkdir -p /data && chown -R node:node /app /data

USER node

ENV NODE_ENV=production \
    PORT=3000 \
    BASE_PATH=/admin \
    DATA_DIR=/data

EXPOSE 3000
VOLUME ["/data"]

CMD ["node", "src/server.js"]
