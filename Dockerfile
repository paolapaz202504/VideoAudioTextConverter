# Stage 1: Install production dependencies
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Stage 2: Minimal non-root production runtime with native FFmpeg
FROM node:20-alpine AS runner
WORKDIR /app

# Install native FFmpeg (musl-compatible) and clean package cache
RUN apk add --no-cache ffmpeg

ENV NODE_ENV=production \
    PORT=10000 \
    CONCURRENCY=1 \
    TRANSCRIPTION_PROVIDER=groq \
    FFMPEG_PATH=/usr/bin/ffmpeg \
    FFPROBE_PATH=/usr/bin/ffprobe

COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json ./
COPY --chown=node:node src ./src

# Ensure writable local storage directories owned by non-root user
RUN mkdir -p /app/storage/uploads /app/storage/outputs && \
    chown -R node:node /app/storage

USER node

EXPOSE 10000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:${PORT}/api/health || exit 1

CMD ["node", "src/index.js"]
