# Klyprima API (FastAPI + yt-dlp + FFmpeg + Reframe AI models) - built by Railway from the /backend folder.
FROM python:3.14-slim

# uv (same version as local dev) and Deno (yt-dlp's preferred JS runtime for YouTube challenges).
COPY --from=ghcr.io/astral-sh/uv:0.11.26 /uv /usr/local/bin/uv
COPY --from=denoland/deno:bin /deno /usr/local/bin/deno

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*

# Cloudflare WARP for YouTube (CF_WARP=true, see start.sh): wgcf makes a free WARP WireGuard profile and
# wireproxy runs it as a local SOCKS5 proxy (no root / TUN). Optional: if a download fails, the image is
# built without them and the app runs as before.
ARG WGCF_VERSION=2.3.1
ARG WIREPROXY_VERSION=1.1.3
RUN ( curl -fsSL -o /usr/local/bin/wgcf "https://github.com/ViRb3/wgcf/releases/download/v${WGCF_VERSION}/wgcf_${WGCF_VERSION}_linux_amd64" \
      && mkdir -p /tmp/wp \
      && curl -fsSL "https://github.com/windtf/wireproxy/releases/download/v${WIREPROXY_VERSION}/wireproxy_linux_amd64.tar.gz" | tar -xz -C /tmp/wp \
      && find /tmp/wp -type f -name wireproxy -exec mv {} /usr/local/bin/wireproxy \; \
      && chmod +x /usr/local/bin/wgcf /usr/local/bin/wireproxy \
      && /usr/local/bin/wgcf --help > /dev/null \
      && test -x /usr/local/bin/wireproxy ) \
    || (echo "WARP tools not installed" && rm -f /usr/local/bin/wgcf /usr/local/bin/wireproxy); \
    rm -rf /tmp/wp

# PO token provider for YouTube (bgutil-ytdlp-pot-provider, HTTP server on Deno; started by start.sh).
# Keep BGUTIL_VERSION equal to the bgutil-ytdlp-pot-provider plugin version in pyproject.toml.
# Optional too: if the install fails, yt-dlp works without PO tokens.
ARG BGUTIL_VERSION=2.0.2
ENV DENO_DIR=/opt/deno-cache
RUN ( curl -fsSL "https://github.com/Brainicism/bgutil-ytdlp-pot-provider/archive/refs/tags/${BGUTIL_VERSION}.tar.gz" | tar -xz -C /opt \
      && mv "/opt/bgutil-ytdlp-pot-provider-${BGUTIL_VERSION}" /opt/bgutil \
      && cd /opt/bgutil/server \
      && deno install --allow-scripts=npm:canvas --frozen \
      && test -d node_modules ) \
    || (echo "PO token server not installed" && rm -rf /opt/bgutil)

WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    UV_CACHE_DIR=/tmp/uv-cache \
    PYTHONUNBUFFERED=1

# Dependencies first (cached between deploys), then the app code.
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project && rm -rf /tmp/uv-cache
COPY app ./app
COPY models ./models
COPY fonts ./fonts
COPY blocklist.txt ./
COPY start.sh ./
RUN sed -i 's/\r$//' start.sh && chmod +x start.sh

ENV PATH="/app/.venv/bin:$PATH"
# Fail the build (not the first visitor) if an AI model file or a caption font is missing or damaged.
RUN python -c "from app.reframe import models; [models.path(k) for k in models.MODELS]" \
 && python -c "from app.captions import fonts; r = fonts.registry(); assert len(r) >= 20 and r['nastaliq'].family == 'Noto Nastaliq Urdu', r"

# Captions: the local speech-to-text model (used when CF_GROQ_API_KEY isn't set, or Groq fails).
# Baked into the image so the first visitor doesn't wait for a download. Build with
# --build-arg WHISPER_PRELOAD= to skip it (smaller image; it then downloads on first use).
ARG WHISPER_PRELOAD=small
RUN if [ -n "$WHISPER_PRELOAD" ]; then \
      HF_HUB_DISABLE_XET=1 python -c "from faster_whisper.utils import download_model; download_model('$WHISPER_PRELOAD', cache_dir='/app/whisper-models')" \
      && rm -rf /root/.cache; \
    fi
ENV CF_LOCAL_WHISPER_MODEL=${WHISPER_PRELOAD:-small}
EXPOSE 8000

# start.sh starts the PO token server and (CF_WARP=true) Cloudflare WARP, then uvicorn on "::" (Railway
# private networking) and $PORT. asyncio binds "::" as IPv6-only, so ffmpeg reaches this API at [::1]
# (127.0.0.1 is refused): see CF_INTERNAL_API / config.py.
CMD ["./start.sh"]
