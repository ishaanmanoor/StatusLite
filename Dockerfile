# StatusLite self-hosted image (~60 MB). Mount a folder with your
# statuslite.config.json at /config; data is stored in /config/data.
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --omit=dev --no-audit --no-fund && npm cache clean --force
COPY bin ./bin
COPY src ./src
COPY templates ./templates
COPY schema ./schema
COPY examples ./examples
RUN mkdir /config && chown node:node /config
USER node
WORKDIR /config
VOLUME /config
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1
CMD ["sh", "-c", "test -f statuslite.config.json || node /app/bin/statuslite.js init; exec node /app/bin/statuslite.js serve"]
