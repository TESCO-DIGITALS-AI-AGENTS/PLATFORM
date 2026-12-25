# The server of this agent, for Render. The screens are built by Vercel and are not included.
FROM node:24-bookworm-slim
# Fonts for reports and banners, including the rupee sign and Indian scripts.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates fonts-dejavu-core fonts-liberation fonts-noto-core && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json tsconfig.json ./
COPY backend/package.json backend/
RUN npm ci --include=dev -w backend --include-workspace-root
COPY backend backend
ENV NODE_ENV=production HOSTED=true HOST=0.0.0.0
CMD ["node", "--import", "tsx", "backend/src/server.ts"]
