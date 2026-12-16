FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    BUN_INSTALL=/root/.bun \
    PATH="/root/.bun/bin:${PATH}"

WORKDIR /app

# Install FFmpeg, Vietnamese-capable Noto/DejaVu fonts, curl, unzip, and base utilities
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    fonts-noto-core \
    fonts-dejavu-core \
    curl \
    unzip \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Install Bun runtime (for bun install, bun test, and bun run mcp)
RUN curl -fsSL https://bun.sh/install | bash

# Install dependencies first for better layer caching
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

# Install Playwright Chromium + required Linux shared libraries
RUN npx playwright install --with-deps chromium

# Copy project source and build Next.js production bundle
COPY . .
RUN mkdir -p /app/outputs /app/data && bun run build

EXPOSE 3000

CMD ["bun", "run", "start", "--", "-H", "0.0.0.0", "-p", "3000"]
