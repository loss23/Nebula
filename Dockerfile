# Nebula platform for Render (or any container host): website + game packages + API.
# Node 22 standard library only (SQLite via node:sqlite), so there is no npm install step.
FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production \
    PORT=10000 \
    DATA_DIR=/var/data

# server + the shared engine modules it validates games with
COPY server/server.js server/realtime.js server/
COPY engine/renderer/js/physics.js engine/renderer/js/items.js engine/renderer/js/
COPY engine/games/ engine/games/
COPY website/index.html website/index.html

RUN mkdir -p /var/data && chown -R node:node /var/data
USER node

EXPOSE 10000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:${PORT}/healthz || exit 1
CMD ["node", "server/server.js"]
