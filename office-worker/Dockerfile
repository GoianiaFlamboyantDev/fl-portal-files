FROM debian:bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    HOME=/var/lib/libreoffice \
    XDG_CONFIG_HOME=/var/lib/libreoffice/.config \
    XDG_CACHE_HOME=/var/lib/libreoffice/.cache \
    GIO_MODULE_DIR=/tmp \
    SAL_USE_VCLPLUGIN=svp

RUN apt-get update && apt-get install -y --no-install-recommends \
    libreoffice-writer \
    libreoffice-calc \
    libreoffice-impress \
    python3-uno \
    python3-olefile \
    poppler-utils \
    fonts-liberation \
    fonts-dejavu-core \
    gosu \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /opt/office-worker

COPY office-worker/ /opt/office-worker/

RUN chmod 0755 entrypoint.sh && chmod 0644 *.py

ENTRYPOINT ["/opt/office-worker/entrypoint.sh"]
