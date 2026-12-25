# The one server for all three agents, for Render. The screens are built by Vercel and are not included.
# FFmpeg, Chromium for titles, Python for analysis and speech, the AI models, and fonts for reports (rupee sign and Indian scripts).
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl python3 python3-venv \
    fonts-dejavu-core fonts-liberation fonts-noto-core fonts-noto-color-emoji \
    libnss3 libdbus-1-3 libatk1.0-0 libatk-bridge2.0-0 libgbm1 libasound2 libxrandr2 libxkbcommon0 libxfixes3 libxcomposite1 libxdamage1 libpango-1.0-0 libcairo2 libcups2 \
    && rm -rf /var/lib/apt/lists/*

# Video Editing: the slow parts first, so that a code change does not repeat them.
WORKDIR /app/Backend/video-editing
COPY Backend/video-editing/python python
RUN python3 -m venv tools/venv && tools/venv/bin/pip install --no-cache-dir -r python/requirements.txt
ARG WHISPER_MODEL=base
ENV WHISPER_MODEL=$WHISPER_MODEL
RUN mkdir -p models && curl -fsSL https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx -o models/u2netp.onnx && tools/venv/bin/python python/fetch_whisper.py models
COPY Backend/video-editing/package.json Backend/video-editing/package-lock.json Backend/video-editing/tsconfig.json ./
COPY Backend/video-editing/shared/package.json shared/
COPY Backend/video-editing/graphics/package.json graphics/
COPY Backend/video-editing/video-engine/package.json video-engine/
COPY Backend/video-editing/agents/package.json agents/
COPY Backend/video-editing/backend/package.json backend/
RUN npm ci --include=dev -w shared -w graphics -w video-engine -w agents -w backend --include-workspace-root

WORKDIR /app/Backend/meta-ads-manager
COPY Backend/meta-ads-manager/package.json Backend/meta-ads-manager/package-lock.json Backend/meta-ads-manager/tsconfig.json ./
COPY Backend/meta-ads-manager/backend/package.json backend/
RUN npm ci --include=dev -w backend --include-workspace-root

WORKDIR /app/Backend/seo-manager
COPY Backend/seo-manager/package.json Backend/seo-manager/package-lock.json Backend/seo-manager/tsconfig.json ./
COPY Backend/seo-manager/backend/package.json backend/
RUN npm ci --include=dev -w backend --include-workspace-root

WORKDIR /app/Backend/video-editing
COPY Backend/video-editing/shared shared
COPY Backend/video-editing/graphics graphics
COPY Backend/video-editing/video-engine video-engine
COPY Backend/video-editing/agents agents
COPY Backend/video-editing/library library
# Prepared now, so the first export does not have to wait for it.
RUN node --import tsx -e "import('@remotion/renderer').then((r) => r.ensureBrowser()).then(() => import('/app/Backend/video-editing/video-engine/src/graphics.ts')).then((g) => g.serveUrl()).then(() => process.exit(0), (e) => { console.error(e); process.exit(1); })"
COPY Backend/video-editing/backend backend
WORKDIR /app
COPY Backend/meta-ads-manager/backend Backend/meta-ads-manager/backend
COPY Backend/seo-manager/backend Backend/seo-manager/backend
COPY Backend/online Backend/online
ENV NODE_ENV=production STORAGE_DIR=/data
CMD ["node", "Backend/online/server.mjs"]
