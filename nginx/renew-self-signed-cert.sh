#!/bin/sh
set -eu

CERT_FILE="${FILES_TLS_CERT_FILE_CONTAINER:-/etc/nginx/tls/fullchain.pem}"
KEY_FILE="${FILES_TLS_KEY_FILE_CONTAINER:-/etc/nginx/tls/privkey.pem}"
COMMON_NAME="${FILES_TLS_COMMON_NAME:-fl-portal-files.local}"
DNS_NAMES="${FILES_TLS_DNS_NAMES:-$COMMON_NAME}"
IP_ADDRESSES="${FILES_TLS_IP_ADDRESSES:-}"
DAYS="${FILES_TLS_DAYS:-397}"
RENEW_BEFORE_DAYS="${FILES_TLS_RENEW_BEFORE_DAYS:-30}"

RENEW_BEFORE_SECONDS=$((RENEW_BEFORE_DAYS * 86400))
CERT_DIR="$(dirname "$CERT_FILE")"
KEY_DIR="$(dirname "$KEY_FILE")"

mkdir -p "$CERT_DIR" "$KEY_DIR"

if [ -s "$CERT_FILE" ] && [ -s "$KEY_FILE" ]; then
    if openssl x509 -checkend "$RENEW_BEFORE_SECONDS" -noout -in "$CERT_FILE" >/dev/null 2>&1; then
        echo "[fl-portal-files-proxy] certificado TLS ainda valido; renovacao dispensada"
        exit 0
    fi
fi

TMP_DIR="$(mktemp -d)"
OPENSSL_CNF="$TMP_DIR/openssl.cnf"
TMP_CERT="$TMP_DIR/fullchain.pem"
TMP_KEY="$TMP_DIR/privkey.pem"

cleanup() {
    rm -rf "$TMP_DIR"
}
trap cleanup EXIT

cat > "$OPENSSL_CNF" <<EOF
[req]
default_bits = 2048
prompt = no
default_md = sha256
distinguished_name = dn
x509_extensions = v3_req

[dn]
CN = $COMMON_NAME

[v3_req]
basicConstraints = CA:FALSE
keyUsage = digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = @alt_names

[alt_names]
EOF

DNS_INDEX=1
for NAME in $(echo "$DNS_NAMES" | tr ',' ' '); do
    [ -n "$NAME" ] || continue
    echo "DNS.$DNS_INDEX = $NAME" >> "$OPENSSL_CNF"
    DNS_INDEX=$((DNS_INDEX + 1))
done

IP_INDEX=1
for IP in $(echo "$IP_ADDRESSES" | tr ',' ' '); do
    [ -n "$IP" ] || continue
    echo "IP.$IP_INDEX = $IP" >> "$OPENSSL_CNF"
    IP_INDEX=$((IP_INDEX + 1))
done

openssl req \
    -x509 \
    -nodes \
    -newkey rsa:2048 \
    -days "$DAYS" \
    -keyout "$TMP_KEY" \
    -out "$TMP_CERT" \
    -config "$OPENSSL_CNF" >/dev/null 2>&1

chmod 600 "$TMP_KEY"
chmod 644 "$TMP_CERT"
mv "$TMP_KEY" "$KEY_FILE"
mv "$TMP_CERT" "$CERT_FILE"

echo "[fl-portal-files-proxy] certificado TLS autoassinado gerado/renovado: $CERT_FILE"
