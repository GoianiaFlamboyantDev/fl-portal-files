#!/bin/sh
set -eu

if [ "${FILES_TLS_AUTO_RENEW:-false}" = "true" ]; then
    /usr/local/bin/renew-self-signed-cert.sh
    (
        while true; do
            sleep "${FILES_TLS_RENEW_INTERVAL_SECONDS:-86400}"
            /usr/local/bin/renew-self-signed-cert.sh
            nginx -s reload >/dev/null 2>&1 || true
        done
    ) &
fi

exec "$@"
