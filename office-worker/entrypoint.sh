#!/bin/sh
set -eu

# Inicializar somente os diretórios, sem percorrer arquivos de conversões.
: "${HOME:=/var/lib/libreoffice}"
: "${XDG_CONFIG_HOME:=$HOME/.config}"
: "${XDG_CACHE_HOME:=$HOME/.cache}"
export HOME XDG_CONFIG_HOME XDG_CACHE_HOME
mkdir -p /exchange "$HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME"
chown 1000:1000 /exchange "$HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME"

# Após o chown, somente o proprietário aplica os modos; não requer CAP_FOWNER.
exec gosu 1000:1000 env HOME="$HOME" XDG_CONFIG_HOME="$XDG_CONFIG_HOME" XDG_CACHE_HOME="$XDG_CACHE_HOME" sh -eu -c '
    umask 077
    chmod 0700 /exchange "$HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME"
    exec python3 /opt/office-worker/server.py
'
