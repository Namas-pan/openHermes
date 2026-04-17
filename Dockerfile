# ── Stage 1: Build ──
FROM node:22-slim AS builder
RUN corepack enable && corepack prepare pnpm@latest --activate
WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json web/package.json ./
RUN pnpm install --frozen-lockfile

COPY web/ ./web/
COPY src/ ./src/
COPY tsconfig.json tsdown.config.ts vitest.config.ts ./
RUN pnpm build:all

# ── Stage 2: Runtime ──
FROM node:22-slim
RUN corepack enable && corepack prepare pnpm@latest --activate
WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json web/package.json ./
RUN pnpm install --frozen-lockfile --prod

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/web/dist ./web/dist

# Optional: include extensions and skills if present
COPY extensions/ ./extensions/ 2>/dev/null || true
COPY skills/ ./skills/ 2>/dev/null || true

EXPOSE 8787
ENV HOST=0.0.0.0
CMD ["node", "dist/index.js", "start", "--host", "0.0.0.0"]
