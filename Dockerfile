# Nebula website for Render (or any container host).
# Serves the platform site plus the game packages at /games/ (for future in-app downloads).
# Render injects $PORT; nginx's template step writes it into the config at startup.
FROM nginx:1.27-alpine

# Config template: envsubst fills in ${PORT} when the container starts.
COPY deploy/nginx.conf.template /etc/nginx/templates/default.conf.template

# Site + game catalog
COPY website/index.html /usr/share/nginx/html/index.html
COPY engine/games/ /usr/share/nginx/html/games/

ENV PORT=10000
EXPOSE 10000

HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:${PORT}/healthz || exit 1
