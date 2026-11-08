#!/bin/bash

set -e

REPOSITORY_URL=${CODE_UPDATE_REPOSITORY_URL:-https://github.com/Fundacao-Logosofica-BR/fl-portal-files.git}
GITHUB_TOKEN=${CODE_UPDATE_GITHUB_TOKEN:-}
DEFAULT_BRANCH=${CODE_UPDATE_DEFAULT_BRANCH:-main}
TARGET_DIR_INPUT=${1:-}
BRANCH=${2:-$DEFAULT_BRANCH}

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

log_info()    { echo -e "${BLUE}[fl-portal-files-install]${NC} $1"; }
log_success() { echo -e "${GREEN}[fl-portal-files-install]${NC} $1"; }
log_warn()    { echo -e "${YELLOW}[fl-portal-files-install]${NC} $1"; }
log_error()   { echo -e "${RED}[fl-portal-files-install]${NC} $1"; exit 1; }

git_with_auth() {
    if [ -n "$GITHUB_TOKEN" ] && [[ "$REPOSITORY_URL" == https://github.com/* ]]; then
        local authorization
        authorization="$(printf '%s' "x-access-token:$GITHUB_TOKEN" | base64 | tr -d '\n')"
        GIT_CONFIG_COUNT=1 \
        GIT_CONFIG_KEY_0=http.https://github.com/.extraHeader \
        GIT_CONFIG_VALUE_0="Authorization: Basic $authorization" \
        GIT_TERMINAL_PROMPT=0 git "$@"
    else
        GIT_TERMINAL_PROMPT=0 git "$@"
    fi
}

git_clone_repository() {
    if ! git_with_auth clone --branch "$BRANCH" --single-branch -- "$REPOSITORY_URL" "$TARGET_DIR"; then
        echo
        log_error "Falha ao clonar. Se o repositório é privado, use SSH em CODE_UPDATE_REPOSITORY_URL ou informe CODE_UPDATE_GITHUB_TOKEN com permissão de leitura."
    fi
}

sudo_cmd() {
    if [ "$(id -u)" -eq 0 ]; then
        "$@"
    elif command -v sudo >/dev/null 2>&1; then
        sudo "$@"
    else
        log_error "Este passo requer root ou sudo."
    fi
}

write_systemd_unit() {
    local service_name="${INSTALL_SYSTEMD_SERVICE_NAME:-fl-portal-files}"
    local unit_path="/etc/systemd/system/${service_name}.service"

    command -v systemctl >/dev/null 2>&1 || {
        log_warn "systemctl não encontrado. Pulei configuração de inicialização automática."
        return
    }

    log_info "Habilitando Docker no boot"
    sudo_cmd systemctl enable docker

    log_info "Criando serviço systemd $unit_path"
    sudo_cmd tee "$unit_path" >/dev/null <<EOF
[Unit]
Description=FL Portal Files Service
Requires=docker.service
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
WorkingDirectory=$TARGET_DIR
ExecStart=$TARGET_DIR/web-server.sh start
ExecStop=$TARGET_DIR/web-server.sh stop
RemainAfterExit=yes
TimeoutStartSec=0

[Install]
WantedBy=multi-user.target
EOF

    sudo_cmd systemctl daemon-reload
    sudo_cmd systemctl enable "${service_name}.service"
    log_success "Serviço ${service_name}.service habilitado para iniciar no boot."
}

apply_install_permissions() {
    local owner="${INSTALL_FILE_OWNER:-smb_usr}"
    local group="${INSTALL_FILE_GROUP:-network_grp}"
    local dir_mode="${INSTALL_DIR_MODE:-775}"
    local file_mode="${INSTALL_FILE_MODE:-664}"
    local exec_mode="${INSTALL_EXEC_MODE:-775}"
    local tls_dir="${FILES_TLS_DIR:-./certs}"
    local tls_mode="${INSTALL_TLS_DIR_MODE:-775}"
    local setgid_dirs="${INSTALL_SETGID_DIRS:-true}"
    local default_acl="${INSTALL_DEFAULT_ACL:-true}"

    if [ "${INSTALL_APPLY_PERMISSIONS:-true}" != "true" ]; then
        log_warn "INSTALL_APPLY_PERMISSIONS=false; permissões da pasta instalada não foram alteradas."
        return
    fi

    log_info "Aplicando dono/grupo em $TARGET_DIR: ${owner}:${group}"
    sudo_cmd chown -R "${owner}:${group}" "$TARGET_DIR"

    log_info "Aplicando permissões: diretórios ${dir_mode}, arquivos ${file_mode}, scripts ${exec_mode}"
    sudo_cmd find "$TARGET_DIR" -type d -exec chmod "$dir_mode" {} \;
    sudo_cmd find "$TARGET_DIR" -type f -exec chmod "$file_mode" {} \;
    sudo_cmd chmod "$exec_mode" "$TARGET_DIR/web-server.sh" "$TARGET_DIR/web-server-install.sh" 2>/dev/null || true
    sudo_cmd find "$TARGET_DIR/scripts" "$TARGET_DIR/nginx" -type f -name '*.sh' -exec chmod "$exec_mode" {} \; 2>/dev/null || true

    if [ "$setgid_dirs" = "true" ]; then
        log_info "Aplicando setgid em diretórios para herdar grupo ${group}"
        sudo_cmd find "$TARGET_DIR" -type d -exec chmod g+s {} \;
    fi

    if [ "$default_acl" = "true" ]; then
        if command -v setfacl >/dev/null 2>&1; then
            log_info "Aplicando ACL padrão para novos arquivos herdarem acesso de ${owner}:${group}"
            sudo_cmd setfacl -R -m "u:${owner}:rwx,g:${group}:rwx" "$TARGET_DIR"
            sudo_cmd setfacl -R -m "d:u:${owner}:rwx,d:g:${group}:rwx,d:m:rwx" "$TARGET_DIR"
        else
            log_warn "setfacl não encontrado. Instale o pacote 'acl' para herança completa de permissões."
        fi
    fi

    case "$tls_dir" in
        /*) tls_path="$tls_dir" ;;
        *) tls_path="$TARGET_DIR/$tls_dir" ;;
    esac

    log_info "Preparando pasta de certificados TLS: $tls_path"
    sudo_cmd mkdir -p "$tls_path"
    sudo_cmd chown -R "${owner}:${group}" "$tls_path"
    sudo_cmd chmod "$tls_mode" "$tls_path"
    if [ "$setgid_dirs" = "true" ]; then
        sudo_cmd find "$tls_path" -type d -exec chmod g+s {} \;
    fi
    if [ "$default_acl" = "true" ] && command -v setfacl >/dev/null 2>&1; then
        sudo_cmd setfacl -R -m "u:${owner}:rwx,g:${group}:rwx" "$tls_path"
        sudo_cmd setfacl -R -m "d:u:${owner}:rwx,d:g:${group}:rwx,d:m:rwx" "$tls_path"
    fi
}

configure_git_safe_directory() {
    if [ "${INSTALL_GIT_SAFE_DIRECTORY:-true}" != "true" ]; then
        log_warn "INSTALL_GIT_SAFE_DIRECTORY=false; safe.directory do Git não foi configurado."
        return
    fi

    log_info "Configurando Git safe.directory para $TARGET_DIR"
    git config --global --add safe.directory "$TARGET_DIR" || true
    if [ "$(id -u)" -eq 0 ]; then
        return
    fi
    if command -v sudo >/dev/null 2>&1; then
        sudo git config --global --add safe.directory "$TARGET_DIR" || true
    fi
}

configure_logrotate() {
    if [ "${INSTALL_LOGROTATE:-true}" != "true" ]; then
        log_warn "INSTALL_LOGROTATE=false; logrotate não foi instalado."
        return
    fi

    if [ ! -x "$TARGET_DIR/logrotate/install-logrotate.sh" ]; then
        log_warn "Script de logrotate não encontrado ou sem execução: $TARGET_DIR/logrotate/install-logrotate.sh"
        return
    fi

    log_info "Instalando configuração de logrotate para logs do Nginx"
    "$TARGET_DIR/logrotate/install-logrotate.sh"
}

show_help() {
    echo
    echo "USO:"
    echo "  ./web-server-install.sh <pasta-destino> [branch]"
    echo
    echo "EXEMPLOS:"
    echo "  ./web-server-install.sh /srv/my_servers/fl-portal-files"
    echo "  ./web-server-install.sh /srv/my_servers/fl-portal-files main"
    echo
}

if [ -z "$TARGET_DIR_INPUT" ] || [ "$TARGET_DIR_INPUT" = "-h" ] || [ "$TARGET_DIR_INPUT" = "--help" ]; then
    show_help
    exit 1
fi

command -v git >/dev/null 2>&1 || log_error "git não encontrado."
command -v node >/dev/null 2>&1 || log_error "node não encontrado. Instale Node.js antes de continuar."
command -v npm >/dev/null 2>&1 || log_error "npm não encontrado."
git check-ref-format --branch "$BRANCH" >/dev/null || log_error "Branch inválida."
command -v docker >/dev/null 2>&1 || log_error "docker não encontrado."
docker compose version >/dev/null 2>&1 || log_error "docker compose não encontrado."

mkdir -p "$(dirname "$TARGET_DIR_INPUT")"

TARGET_PARENT="$(cd "$(dirname "$TARGET_DIR_INPUT")" && pwd)"
TARGET_BASENAME="$(basename "$TARGET_DIR_INPUT")"
TARGET_DIR="$TARGET_PARENT/$TARGET_BASENAME"

if [ -e "$TARGET_DIR" ] && [ -n "$(find "$TARGET_DIR" -mindepth 1 -maxdepth 1 2>/dev/null)" ]; then
    log_error "A pasta de destino já existe e não está vazia: $TARGET_DIR"
fi

mkdir -p "$(dirname "$TARGET_DIR")"

log_info "Clonando $REPOSITORY_URL branch $BRANCH em $TARGET_DIR"
git_clone_repository

cd "$TARGET_DIR"

if git ls-files --error-unmatch .env >/dev/null 2>&1; then
    log_error "O repositório contém .env versionado. Corrija a branch antes de instalar."
fi

if [ ! -f .env ] && [ -f .env.example ]; then
    cp .env.example .env
    log_info "Arquivo .env criado a partir de .env.example. Ajuste secrets e storages antes de subir em produção."
fi

chmod +x web-server.sh 2>/dev/null || true
chmod +x web-server-install.sh 2>/dev/null || true
find scripts nginx -type f -name '*.sh' -exec chmod +x {} \; 2>/dev/null || true

log_info "Validando docker compose HTTP"
docker compose -f docker-compose.yml -f docker-compose.http.yml config >/dev/null

log_info "Validando docker compose HTTPS"
docker compose -f docker-compose.yml -f docker-compose.https.yml config >/dev/null

if [ -x ./web-server.sh ]; then
    log_info "Validando sintaxe da aplicação"
    ./web-server.sh check
fi

# INSTALL_* options must be exported explicitly by the administrator.
# Runtime dotenv values are parsed by Node/Compose, never executed as shell code.

apply_install_permissions
configure_git_safe_directory
configure_logrotate

if [ "${INSTALL_SYSTEMD_SERVICE:-true}" = "true" ]; then
    write_systemd_unit
else
    log_warn "INSTALL_SYSTEMD_SERVICE=false; serviço systemd não foi criado."
fi

log_success "Instalação preparada em $TARGET_DIR"
echo
echo "Próximos passos:"
echo "  1. Edite $TARGET_DIR/.env"
echo "  2. Configure FILES_JWT_SECRET, FILES_INTERNAL_JWT_SECRET, FILES_IDEMPOTENCY_HMAC_KEY, FILES_ADMIN_TOKEN, banco e storages"
echo "  3. Construa e suba com: cd $TARGET_DIR && ./web-server.sh recreate"
echo "  4. Se alterou .env depois da instalação, reinicie com: systemctl restart ${INSTALL_SYSTEMD_SERVICE_NAME:-fl-portal-files}.service"
