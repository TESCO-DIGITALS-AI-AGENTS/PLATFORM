# The video server, for Render: FFmpeg, Chromium for titles, Python for analysis and speech, and the AI models.
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl python3 python3-venv \
    fonts-dejavu-core fonts-liberation fonts-noto-core fonts-noto-color-emoji \
    libnss3 libdbus-1-3 libatk1.0-0 libatk-bridge2.0-0 libgbm1 libasound2 libxrandr2 libxkbcommon0 libxfixes3 libxcomposite1 libxdamage1 libpango-1.0-0 libcairo2 libcups2 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY python python
RUN python3 -m venv tools/venv && tools/venv/bin/pip install --no-cache-dir -r python/requirements.txt
ARG WHISPER_MODEL=base
ENV WHISPER_MODEL=$WHISPER_MODEL
RUN mkdir -p models && curl -fsSL https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx -o models/u2netp.onnx && tools/venv/bin/python python/fetch_whisper.py models
COPY package.json package-lock.json tsconfig.json ./
COPY shared/package.json shared/
COPY graphics/package.json graphics/
COPY video-engine/package.json video-engine/
COPY agents/package.json agents/
COPY backend/package.json backend/
RUN npm ci --include=dev -w shared -w graphics -w video-engine -w agents -w backend --include-workspace-root
COPY shared shared
COPY graphics graphics
COPY video-engine video-engine
COPY agents agents
COPY backend backend
COPY library library
# Prepared now, so the first export does not have to wait for it.
RUN node --import tsx -e "import('@remotion/renderer').then((r) => r.ensureBrowser()).then(() => import('/app/video-engine/src/graphics.ts')).then((g) => g.serveUrl()).then(() => process.exit(0), (e) => { console.error(e); process.exit(1); })"
ENV NODE_ENV=production HOSTED=true HOST=0.0.0.0 STORAGE_DIR=/data FFMPEG_THREADS=2 OMP_NUM_THREADS=2 OPENBLAS_NUM_THREADS=2 MALLOC_ARENA_MAX=2
CMD ["node", "--import", "tsx", "backend/src/server.ts"]
