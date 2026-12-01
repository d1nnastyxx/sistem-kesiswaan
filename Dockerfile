# Multi-stage lightweight production image untuk VPS / Docker / Coolify / Railway / Fly.io
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY frontend/package.json frontend/package-lock.json* ./frontend/
RUN npm --prefix frontend ci

COPY tsconfig.json drizzle.config.ts server.ts ./
COPY api ./api
COPY types ./types
COPY drizzle ./drizzle
COPY scripts ./scripts
COPY tests ./tests
COPY frontend ./frontend
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/drizzle ./drizzle

RUN mkdir -p /app/data && chown -R node:node /app/data

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/server.js"]
