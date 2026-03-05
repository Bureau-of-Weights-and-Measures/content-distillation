#!/usr/bin/env bash
set -e
# CD to package root (2 levels up from examples/basic-page/)
cd "$(dirname "$0")/../.."

echo "Bureau of Weights and Measures — content-distillation v0.2.0"
echo "-> https://localhost:8443/examples/basic-page/"
echo "Reload once after first load to activate the Service Worker."
echo "Verify in console: window.crossOriginIsolated === true"
echo ""
echo "Note: on first run, accept the TLS certificate warning in the browser."
echo "Or run 'caddy trust' once to add Caddy's local CA to system trust."
echo ""

caddy run --adapter caddyfile --config - <<'CADDYFILE'
{
  admin off
}

https://localhost:8443 {
  tls internal
  root * .
  file_server
  header {
    Cross-Origin-Opener-Policy same-origin
    Cross-Origin-Embedder-Policy require-corp
  }
}
CADDYFILE
