FROM node:22-slim AS builder
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN npm install -g pnpm@9 && pnpm install --frozen-lockfile
COPY . .
RUN pnpm build
# Keep only what runs: no development tools, no other platforms' engine files, and
# no browser engine (Node uses the copy built into the main library).
RUN rm -rf node_modules && pnpm install --prod --frozen-lockfile \
  && cd node_modules/.pnpm \
  && rm -rf onnxruntime-web@*/node_modules/onnxruntime-web/dist \
  && cd onnxruntime-node@*/node_modules/onnxruntime-node/bin/napi-v* \
  && find . -mindepth 2 -maxdepth 2 ! -path "./linux/$(node -p process.arch)" -exec rm -rf {} +

FROM node:22-slim
LABEL org.opencontainers.image.source=https://github.com/vinnyvinnyvinny/local-embed \
      org.opencontainers.image.licenses=MIT
WORKDIR /app
COPY LICENSE THIRD-PARTY-NOTICES.txt ./
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json

ENV PORT=9877
ENV HOST=0.0.0.0
ENV EMBED_CACHE_DIR=/data/models
ENV EMBED_PREWARM=false
# Stops ONNX Runtime sending usage events to Microsoft.
ENV ORT_DISABLE_TELEMETRY=1

# Run as the unprivileged "node" user (uid 1000).
RUN mkdir -p /data/models && chown -R node:node /data
USER node

VOLUME ["/data/models"]
EXPOSE 9877

# The timeout allows for one long text, which holds up other requests while it runs.
HEALTHCHECK --interval=30s --timeout=20s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/health`).then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

CMD ["node", "dist/server.js"]
