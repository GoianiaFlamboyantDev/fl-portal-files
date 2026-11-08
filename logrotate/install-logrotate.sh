#!/bin/bash

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

if [ -f "$APP_DIR/.env" ]; then
    set -a
    # shellcheck disable=SC1091
    source "$APP_DIR/.env"
    set +a
fi

SERVICE_NAME="${INSTALL_SYSTEMD_SERVICE_NAME:-fl-portal-files}"
LOGROTATE_CONF_NAME="${LOGROTATE_CONF_NAME:-$SERVICE_NAME}"
LOGROTATE_ROTATE_COUNT="${LOGROTATE_ROTATE_COUNT:-14}"
LOGROTATE_MAX_SIZE="${LOGROTATE_MAX_SIZE:-100M}"
PROXY_CONTAINER_NAME="${COMPOSE_PROJECT_NAME:-fl-portal-files}-proxy"
TARGET_CONF="/etc/logrotate.d/$LOGROTATE_CONF_NAME"

sudo_cmd() {
    if [ "$(id -u)" -eq 0 ]; then
        "$@"
    elif command -v sudo >/dev/null 2>&1; then
        sudo "$@"
    else
        echo "Este passo requer root ou sudo." >&2
        exit 1
    fi
}

command -v docker >/dev/null 2>&1 || {
    echo "docker nao encontrado." >&2
    exit 1
}
DOCKER_BIN="$(command -v docker)"

command -v logrotate >/dev/null 2>&1 || {
    echo "logrotate nao encontrado. Instale o pacote logrotate antes de continuar." >&2
    exit 1
}

mkdir -p "$APP_DIR/logs/nginx"

tmp_conf="$(mktemp)"
sed \
    -e "s#__APP_DIR__#$APP_DIR#g" \
    -e "s#__DOCKER_BIN__#$DOCKER_BIN#g" \
    -e "s#__PROXY_CONTAINER_NAME__#$PROXY_CONTAINER_NAME#g" \
    -e "s#__ROTATE_COUNT__#$LOGROTATE_ROTATE_COUNT#g" \
    -e "s#__MAX_SIZE__#$LOGROTATE_MAX_SIZE#g" \
    "$SCRIPT_DIR/fl-portal-files.template" > "$tmp_conf"

sudo_cmd install -m 0644 "$tmp_conf" "$TARGET_CONF"
rm -f "$tmp_conf"

sudo_cmd logrotate -d "$TARGET_CONF" >/dev/null

echo "Logrotate instalado em $TARGET_CONF"
echo "Logs do Nginx: $APP_DIR/logs/nginx/*.log"
