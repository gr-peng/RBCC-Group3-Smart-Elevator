#!/bin/bash
# One-time local HTTPS certificate generator for Smartphone VR (iOS Safari & Android Chrome).
# Adapted from VR_Video_Streamer_Mac/setup.sh so phone gyroscope & WebXR work over campus Wi-Fi
# with zero internet dependency.
set -e
cd "$(dirname "$0")/.."

IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null \
  || hostname -I 2>/dev/null | awk '{print $1}' || echo "127.0.0.1")
IP=${IP:-127.0.0.1}
HOSTLOCAL="$(scutil --get LocalHostName 2>/dev/null || hostname -s 2>/dev/null || echo spacematters).local"
SAN="DNS:$HOSTLOCAL,DNS:localhost,IP:$IP,IP:127.0.0.1"

mkdir -p certs
if [ -f certs/cert.pem ] && [ "$1" != "--force" ]; then
  echo "-- Certificate already exists in web/certs/ (pass --force to regenerate if your LAN IP changed)."
else
  echo "-- Generating self-signed TLS certificate (IP: $IP, host: $HOSTLOCAL)"
  openssl req -x509 -newkey rsa:2048 -sha256 -days 820 -nodes \
    -keyout certs/key.pem -out certs/cert.pem \
    -subj "/CN=Space Matters VR/O=RBCCGroup3" \
    -addext "basicConstraints=critical,CA:TRUE" \
    -addext "keyUsage=critical,digitalSignature,keyCertSign,keyEncipherment" \
    -addext "extendedKeyUsage=serverAuth" \
    -addext "subjectAltName=$SAN" \
    2>/dev/null
  echo "-- Created web/certs/cert.pem and web/certs/key.pem"
fi

echo ""
echo "HTTPS Ready! Next steps for Smartphone VR gyroscope on local Wi-Fi:"
echo ""
echo "  1. (Optional on Mac) Trust locally so Chrome/Safari show zero warning:"
echo "       sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain web/certs/cert.pem"
echo ""
echo "  2. Start Vite (auto-detects web/certs/ and enables HTTPS + HTTP cert helper on :5174):"
echo "       cd web && npm run dev"
echo ""
echo "  3. On your iPhone / Android (same Wi-Fi):"
echo "       • First-time cert install page:  http://$IP:5174"
echo "       • Then open Phone VR directly:   https://$IP:5173/vr"
echo "       • (Alternative hostname URL:     https://$HOSTLOCAL:5173/vr)"
echo ""
echo "  Note: Run 'HTTP_ONLY=1 npm run dev' anytime to force plain HTTP for PC testing."
