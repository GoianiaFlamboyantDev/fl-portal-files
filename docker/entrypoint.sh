#!/bin/sh
set -eu
case "${TZ:-America/Sao_Paulo}" in *..*|/*) echo 'TZ invalido' >&2; exit 1;; esac
[ -f "/usr/share/zoneinfo/${TZ:-America/Sao_Paulo}" ] || exit 1
ln -snf "/usr/share/zoneinfo/${TZ:-America/Sao_Paulo}" /etc/localtime
printf '%s\n' "${TZ:-America/Sao_Paulo}" > /etc/timezone
mkdir -p /var/lib/portal-files
chown node:node /var/lib/portal-files
# Cron has a minimal environment. The file is private and used only by the cleanup wrapper.
node -e 'const fs=require("fs");const e={};for(const k of ["FILES_DATA_ROOT","FILES_STATE_DIR","FILES_WORK_DIR"]){if(process.env[k])e[k]=process.env[k];}fs.writeFileSync("/run/files-cleanup-env.json",JSON.stringify(e),{mode:0o600});'
cron
exec gosu node "$@"
