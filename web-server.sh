#!/bin/bash

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

if [ -f .env ] && [ "${FILES_ENV_LOADED:-}" != "1" ]; then
    exec node app/scripts/env-exec.js "$0" "$@"
fi

CONTAINER_NAME=${COMPOSE_PROJECT_NAME:-fl-portal-files}
SERVICE_NAME="files"
PROXY_CONTAINER_NAME="${CONTAINER_NAME}-proxy"
CODE_UPDATE_REPOSITORY_URL=${CODE_UPDATE_REPOSITORY_URL:-https://github.com/Fundacao-Logosofica-BR/fl-portal-files.git}
CODE_UPDATE_DEFAULT_BRANCH=${CODE_UPDATE_DEFAULT_BRANCH:-main}
CODE_UPDATE_ALLOW_DIRTY=${CODE_UPDATE_ALLOW_DIRTY:-false}
CODE_UPDATE_GITHUB_TOKEN=${CODE_UPDATE_GITHUB_TOKEN:-}
COMMAND=$1
shift || true

compose() {
    docker compose -f docker-compose.yml -f docker-compose.http.yml "$@"
}

compose_https() {
    docker compose -f docker-compose.yml -f docker-compose.https.yml "$@"
}

compose_all() {
    docker compose -f docker-compose.yml -f docker-compose.http.yml -f docker-compose.https.yml "$@"
}

log_info()    { echo -e "${BLUE}[fl-portal-files]${NC} $1"; }
log_success() { echo -e "${GREEN}[fl-portal-files]${NC} $1"; }
log_warn()    { echo -e "${YELLOW}[fl-portal-files]${NC} $1"; }
log_error()   { echo -e "${RED}[fl-portal-files]${NC} $1"; exit 1; }

check_container() {
    if ! docker ps --format '{{.Names}}' | grep -qx "$CONTAINER_NAME"; then
        log_error "Container '$CONTAINER_NAME' não está em execução. Use: ./web-server.sh start"
    fi
}

ensure_git_repository() {
    if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
        log_error "Esta pasta não é um repositório Git."
    fi
    [ "$(git rev-parse --show-toplevel)" = "$SCRIPT_DIR" ] || log_error "A raiz Git deve ser a pasta do portal-files."
}

ensure_clean_worktree() {
    if [ "$CODE_UPDATE_ALLOW_DIRTY" = "true" ]; then
        log_warn "CODE_UPDATE_ALLOW_DIRTY=true; atualização seguirá mesmo com mudanças locais."
        return
    fi

    if [ -n "$(git status --porcelain)" ]; then
        git status --short
        log_error "Há mudanças locais. Faça commit/stash ou defina CODE_UPDATE_ALLOW_DIRTY=true."
    fi
}

git_with_auth() {
    if [ -n "$CODE_UPDATE_GITHUB_TOKEN" ] && [[ "$CODE_UPDATE_REPOSITORY_URL" == https://github.com/* ]]; then
        local authorization
        authorization="$(printf '%s' "x-access-token:$CODE_UPDATE_GITHUB_TOKEN" | base64 | tr -d '\n')"
        GIT_CONFIG_COUNT=1 \
        GIT_CONFIG_KEY_0=http.https://github.com/.extraHeader \
        GIT_CONFIG_VALUE_0="Authorization: Basic $authorization" \
        GIT_TERMINAL_PROMPT=0 git "$@"
    else
        GIT_TERMINAL_PROMPT=0 git "$@"
    fi
}

git_fetch() {
    git_with_auth fetch --prune origin "$1"
}

git_pull() {
    git_with_auth pull --ff-only origin "$1"
}

code_update() {
    local branch="${1:-$CODE_UPDATE_DEFAULT_BRANCH}"
    [ -n "$branch" ] || branch="main"

    [ -n "$CODE_UPDATE_REPOSITORY_URL" ] || log_error "Configure CODE_UPDATE_REPOSITORY_URL do projeto files."
    git check-ref-format --branch "$branch" >/dev/null || log_error "Branch inválida."
    ensure_git_repository
    if git ls-files --error-unmatch .env >/dev/null 2>&1; then
        log_error "O .env está versionado. Retire-o do índice preservando o arquivo local antes de atualizar."
    fi
    ensure_clean_worktree
    local env_checksum=""
    if [ -f .env ]; then
        env_checksum="$(sha256sum .env | cut -d ' ' -f 1)"
    fi

    log_info "Atualizando código de $CODE_UPDATE_REPOSITORY_URL branch $branch"

    if git remote get-url origin >/dev/null 2>&1; then
        git remote set-url origin "$CODE_UPDATE_REPOSITORY_URL"
    else
        git remote add origin "$CODE_UPDATE_REPOSITORY_URL"
    fi

    git_fetch "$branch"
    local branch_paths private_paths
    branch_paths="$(git ls-tree -r --name-only "origin/$branch")"
    private_paths="$(printf '%s\n' "$branch_paths" | grep -E '^(\.env($|\.)|certs/|secrets/|\.ssh/)' | grep -Fxv '.env.example' || true)"
    [ -z "$private_paths" ] || log_error "A branch contém arquivos privados (.env/certificados/segredos). Atualização interrompida."
    if git show-ref --verify --quiet "refs/heads/$branch"; then
        git checkout "$branch"
    else
        git checkout -b "$branch" "origin/$branch"
    fi
    git_pull "$branch"
    if [ -n "$env_checksum" ]; then
        [ -f .env ] && [ "$env_checksum" = "$(sha256sum .env | cut -d ' ' -f 1)" ] || log_error "A configuração .env foi alterada durante a atualização. Confira o backup antes de continuar."
    fi

    chmod +x web-server.sh 2>/dev/null || true
    chmod +x web-server-install.sh 2>/dev/null || true
    find scripts nginx -type f -name '*.sh' -exec chmod +x {} \; 2>/dev/null || true

    if [ "${CODE_UPDATE_RUN_CHECK:-true}" = "true" ]; then
        ./web-server.sh check
    fi
    log_success "Código atualizado. Para aplicar nas imagens, execute: ./web-server.sh recreate"
}

show_help() {
    echo
    echo "USO:"
    echo "  ./web-server.sh <comando> [argumentos]"
    echo
    echo "COMANDOS:"
    echo "  build          Faz build da imagem"
    echo "  build-no-cache Faz build sem cache"
    echo "  start          Sobe a aplicação com proxy HTTPS na porta FILES_HTTPS_PORT"
    echo "  up             Sobe a aplicação com proxy HTTP na porta FILES_HTTP_PORT"
    echo "  up-https       Sobe a aplicação com proxy HTTPS na porta FILES_HTTPS_PORT"
    echo "  down, stop     Para e remove o container"
    echo "  restart        Reinicia o container"
    echo "  recreate       Recria o container com build"
    echo "  logs           Mostra logs em tempo real"
    echo "  ps             Mostra status do compose"
    echo "  health         Chama /health dentro do container"
    echo "  ready          Chama /ready dentro do container"
    echo "  office-health  Verifica o worker LibreOffice isolado"
    echo "  office-logs    Mostra logs do worker LibreOffice"
    echo "  office-restart Reinicia somente o worker LibreOffice"
    echo "  metrics        Mostra métricas Prometheus dentro do container"
    echo "  active-streams Lista transferências /files em andamento"
    echo "  check          Valida sintaxe da aplicação no host"
    echo "  token-dev      Gera JWT de desenvolvimento no host"
    echo "                 Ex.: ./web-server.sh token-dev --example nextcloud-video --print-payload"
    echo "  code-update [branch]"
    echo "                 Atualiza o código pelo GitHub. Branch padrão: CODE_UPDATE_DEFAULT_BRANCH ou main"
    echo "  exec <cmd>     Executa comando no container"
    echo "  bash           Abre shell no container"
    echo "  help           Exibe esta ajuda"
    echo
}

if [ -z "$COMMAND" ]; then
    show_help
    exit 1
fi

case "$COMMAND" in
    help|-h|--help)
        show_help
        ;;
    build)
        log_info "docker compose build"
        compose build
        ;;
    build-no-cache)
        log_info "docker compose build --no-cache"
        compose build --no-cache
        ;;
    up)
        log_warn "Modo HTTP: para o APISIX com upstream HTTPS/443, utilize start ou up-https."
        log_info "docker compose up -d"
        compose up -d
        ;;
    start)
        log_info "docker compose -f docker-compose.yml -f docker-compose.https.yml up -d"
        compose_https up -d
        ;;
    up-https)
        log_info "docker compose -f docker-compose.yml -f docker-compose.https.yml up -d"
        compose_https up -d
        ;;
    down|stop)
        log_info "docker compose down --remove-orphans"
        compose_all down --remove-orphans
        ;;
    restart)
        log_info "docker compose restart"
        compose restart
        ;;
    recreate)
        log_info "docker compose -f docker-compose.yml -f docker-compose.https.yml up -d --build --force-recreate"
        compose_https up -d --build --force-recreate
        ;;
    logs)
        compose logs -f
        ;;
    ps)
        compose ps
        ;;
    office-health)
        compose exec -T --user 1000:1000 office-worker python3 /opt/office-worker/health.py
        ;;
    office-logs)
        compose logs --tail=100 office-worker
        ;;
    office-restart)
        compose restart office-worker
        ;;
    health)
        check_container
        docker exec "$CONTAINER_NAME" node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3010) + '/health').then(async r => { console.log(await r.text()); process.exit(r.ok ? 0 : 1); }).catch(e => { console.error(e.message); process.exit(1); })"
        ;;
    ready)
        check_container
        docker exec "$CONTAINER_NAME" node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3010) + '/ready').then(async r => { console.log(await r.text()); process.exit(r.ok ? 0 : 1); }).catch(e => { console.error(e.message); process.exit(1); })"
        ;;
    metrics)
        check_container
        docker exec "$CONTAINER_NAME" node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3010) + '/metrics', {headers:{'X-Files-Admin-Token':process.env.FILES_ADMIN_TOKEN||''}}).then(async r => { console.log(await r.text()); process.exit(r.ok ? 0 : 1); }).catch(e => { console.error(e.message); process.exit(1); })"
        ;;
    active-streams)
        check_container
        docker exec "$CONTAINER_NAME" node -e "const token = process.env.FILES_ADMIN_TOKEN || process.env.FILES_CACHE_ADMIN_TOKEN || ''; fetch('http://127.0.0.1:' + (process.env.PORT || 3010) + '/active-streams', { headers: { 'X-Files-Admin-Token': token } }).then(async r => { console.log(await r.text()); process.exit(r.ok ? 0 : 1); }).catch(e => { console.error(e.message); process.exit(1); })"
        ;;
    check)
        log_info "Validando sintaxe no host"
        ./scripts/host-check.sh
        ;;
    token-dev)
        log_info "Gerando JWT de desenvolvimento no host"
        ./scripts/host-token-dev.sh "$@"
        ;;
    code-update)
        code_update "${1:-}"
        ;;
    exec)
        check_container
        [ $# -gt 0 ] || log_error "Informe o comando para executar."
        compose exec "$SERVICE_NAME" "$@"
        ;;
    bash)
        check_container
        compose exec "$SERVICE_NAME" sh
        ;;
    *)
        log_error "Comando desconhecido: $COMMAND"
        ;;
esac

log_success "Concluído."
