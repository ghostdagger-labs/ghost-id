FROM oven/bun:1.4.2-alpine@sha256:d888c0ae6c86d7866ff10c5aafdd9077b36aee6455b33dd270fb93c0dd5cef6f AS build

WORKDIR /workspace
COPY package.json bun.lock tsconfig.base.json ./
COPY packages/signaling-protocol/package.json packages/signaling-protocol/package.json
COPY services/signaling/package.json services/signaling/package.json
RUN bun install --frozen-lockfile

COPY packages/signaling-protocol packages/signaling-protocol
COPY services/signaling services/signaling
RUN bun run --filter '@ghostdagger/ghostid-signaling-protocol' build
RUN bun run --filter '@ghostdagger/ghostid-signaling-service' build

FROM oven/bun:1.4.2-alpine@sha256:d888c0ae6c86d7866ff10c5aafdd9077b36aee6455b33dd270fb93c0dd5cef6f AS runtime

WORKDIR /app
ENV HOST=0.0.0.0
ENV PORT=8787
COPY --from=build --chown=bun:bun /workspace/services/signaling/dist/index.js ./index.js

USER bun
EXPOSE 8787
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD ["bun", "-e", "const r=await fetch('http://127.0.0.1:8787/healthz');process.exit(r.ok?0:1)"]

CMD ["bun", "index.js"]
