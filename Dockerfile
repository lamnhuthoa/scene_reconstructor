# syntax=docker/dockerfile:1
# The web app, the backend, COLMAP, Brush and background removal in one image.
# See docs/docker.md. Dependabot keeps the versions below up to date.

FROM node:22-trixie-slim@sha256:45721e27b64d8e502e2f73c1662ecc4ec1e21da6c750402cbff7b508b4e42298 AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json frontend/.npmrc ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM mambaorg/micromamba:2-debian13-slim@sha256:e1476182cd40eb1f7c0cfae4adec9bfd78f3d7f05c61368306abfdc8939c1198 AS colmap
USER root
COPY docker/colmap.lock docker/collect_colmap.py /build/
RUN micromamba create -y -q -p /build/env --file /build/colmap.lock \
 && /build/env/bin/python /build/collect_colmap.py /build/env /opt/colmap \
 && /opt/colmap/bin/colmap help > /dev/null \
 && rm -rf /build "$MAMBA_ROOT_PREFIX/pkgs"

FROM python:3.13-slim-trixie@sha256:8ecf205d1da0963036b80808e1d91b2a92c6eb305ecf9e663b5b4934e33d0f1f AS brush
ARG BRUSH_VERSION=0.3.0
ARG BRUSH_SHA256=4f0f9a8785d1951c62df26aae247c02c5bba32b00f40b06df4e1c9b867399e20
RUN python - <<'PYTHON'
import hashlib, io, os, tarfile, urllib.request

name = "brush-app-x86_64-unknown-linux-gnu"
url = f"https://github.com/ArthurBrussee/brush/releases/download/v{os.environ['BRUSH_VERSION']}/{name}.tar.xz"
data = urllib.request.urlopen(url, timeout=300).read()
if hashlib.sha256(data).hexdigest() != os.environ["BRUSH_SHA256"]:
    raise SystemExit("The Brush download is not the expected file.")
with tarfile.open(fileobj=io.BytesIO(data)) as archive:
    archive.extractall("/tmp", filter="data")
os.makedirs("/opt/brush")
for file in ("brush_app", "LICENSE"):
    os.rename(f"/tmp/{name}/{file}", f"/opt/brush/{file}")
PYTHON

FROM python:3.13-slim-trixie@sha256:8ecf205d1da0963036b80808e1d91b2a92c6eb305ecf9e663b5b4934e33d0f1f AS models
# The photo check and the background removal, so that the container needs no internet.
COPY docker/fetch_models.py /build/
COPY backend/app/pipeline/photo_guard.py /build/
RUN python /build/fetch_models.py /opt/models

FROM python:3.13-slim-trixie@sha256:8ecf205d1da0963036b80808e1d91b2a92c6eb305ecf9e663b5b4934e33d0f1f AS packages
COPY docker/requirements.lock /build/
RUN python -m venv /opt/venv \
 && /opt/venv/bin/pip install --no-cache-dir --require-hashes --only-binary :all: -r /build/requirements.lock

FROM python:3.13-slim-trixie@sha256:8ecf205d1da0963036b80808e1d91b2a92c6eb305ecf9e663b5b4934e33d0f1f
# Vulkan for Brush. Without a graphics card it computes on the processor, slowly. The last two
# are what the driver of NVIDIA needs, which the NVIDIA Container Toolkit adds at the start.
RUN sed -i 's|http://|https://|' /etc/apt/sources.list.d/debian.sources \
 && apt-get update \
 && apt-get install -y --no-install-recommends libvulkan1 mesa-vulkan-drivers libegl1 libxext6 \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --uid 1000 --create-home app \
 && install -d -o app -g app /data

COPY --from=colmap /opt/colmap /opt/colmap
COPY --from=brush /opt/brush /opt/brush
COPY --from=packages /opt/venv /opt/venv
COPY --from=models /opt/models /opt/models
COPY LICENSE NOTICE THIRD_PARTY.md VERSION /app/
COPY docker/start.sh /app/
COPY docker/cubecl.toml /cubecl.toml
COPY backend/app /app/backend/app
COPY engines /app/engines
COPY --from=web /web/dist /app/web

ENV PATH=/opt/venv/bin:/opt/colmap/bin:/opt/brush:$PATH \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    ORT_DISABLE_TELEMETRY=1 \
    WEB_DIR=/app/web \
    OUTPUTS_DIR=/data/outputs \
    AUTO_CLONE_PIPELINE=false \
    XDG_CACHE_HOME=/data/cache \
    XDG_CONFIG_HOME=/data/cache/config \
    PHOTO_GUARD_FOLDER=/opt/models/photo-guard \
    U2NET_HOME=/opt/models/rembg \
    NUMBA_CACHE_DIR=/data/cache/numba \
    NVIDIA_DRIVER_CAPABILITIES=compute,utility,graphics

USER app
WORKDIR /data
VOLUME /data
EXPOSE 8002
# How to find the source, and what a registry shows. The release adds the version.
LABEL org.opencontainers.image.source=https://github.com/lamnhuthoa/scene_reconstructor \
      org.opencontainers.image.title="Scene Reconstructor" \
      org.opencontainers.image.description="Photos to 3D on your own hardware, with COLMAP and Brush. Your photos stay on your machine." \
      org.opencontainers.image.licenses=Apache-2.0
HEALTHCHECK --start-period=30s CMD ["python", "-c", "import http.client; c = http.client.HTTPConnection('127.0.0.1', 8002, timeout=4); c.request('GET', '/health'); assert c.getresponse().status == 200"]
CMD ["/app/start.sh"]
