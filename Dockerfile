# ── Stage 1: Build the React frontend ────────────────────────────────────────
FROM node:20-alpine AS frontend-builder

WORKDIR /build/frontend

COPY frontend/package*.json ./
RUN npm ci --include=dev

COPY frontend/ ./
# Shared modules imported by both the SPA and the server.
COPY shared/ ../shared/
RUN npm run typecheck && npm run build

# ── Stage 2: Production server ────────────────────────────────────────────────
FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY server/ ./server/
COPY shared/ ./shared/

# Static public files
COPY public/favicon.ico  ./public/favicon.ico
COPY public/favicon.svg  ./public/favicon.svg
COPY public/favicon.png  ./public/favicon.png
COPY public/robots.txt   ./public/robots.txt

# Built React SPA from frontend stage
COPY --from=frontend-builder /build/public/dist ./public/dist

ENV NODE_ENV=production
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT:-3000}/healthz || exit 1
CMD ["node", "server/index.js"]
