FROM node:22-slim AS builder
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN npm install -g pnpm@9 && pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM node:22-slim
WORKDIR /app
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json

ENV PORT=9877
ENV HOST=0.0.0.0
ENV EMBED_CACHE_DIR=/data/models
ENV EMBED_PREWARM=false

VOLUME ["/data/models"]
EXPOSE 9877

CMD ["node", "dist/server.js"]
