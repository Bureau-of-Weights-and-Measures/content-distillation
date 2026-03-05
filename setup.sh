#!/usr/bin/env bash
# setup.sh — @bureau/content-distillation
# Bureau of Weights and Measures
#
# Installs all prerequisites needed to compile and run this project.
# Run once before invoking the AI agent compile prompt.

set -e

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

ok()   { echo -e "${GREEN}✓${NC} $1"; }
warn() { echo -e "${YELLOW}!${NC} $1"; }
step() { echo -e "\n${YELLOW}→${NC} $1"; }

echo ""
echo "Bureau of Weights and Measures"
echo "@bureau/content-distillation — setup"
echo "────────────────────────────────────"

# ── Rust ──────────────────────────────────────────────────────────────────────
step "Rust toolchain"
if ! command -v cargo &>/dev/null; then
  warn "Rust not found — installing via rustup"
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --no-modify-path
  source "$HOME/.cargo/env"
fi
ok "$(rustc --version)"

if ! rustup target list --installed | grep -q wasm32-unknown-unknown; then
  step "Adding wasm32-unknown-unknown target"
  rustup target add wasm32-unknown-unknown
fi
ok "wasm32-unknown-unknown target present"

# ── wasm-pack ─────────────────────────────────────────────────────────────────
step "wasm-pack"
if ! command -v wasm-pack &>/dev/null; then
  warn "wasm-pack not found — installing"
  curl https://rustwasm.github.io/wasm-pack/installer/init.sh -sSf | sh
fi
ok "$(wasm-pack --version)"

# ── binaryen (wasm-opt) ───────────────────────────────────────────────────────
step "wasm-opt (binaryen)"
if ! command -v wasm-opt &>/dev/null; then
  if command -v brew &>/dev/null; then
    brew install binaryen
  elif command -v apt-get &>/dev/null; then
    sudo apt-get install -y binaryen
  elif command -v dnf &>/dev/null; then
    sudo dnf install -y binaryen
  else
    warn "Could not install wasm-opt automatically"
    warn "Install manually: https://github.com/WebAssembly/binaryen/releases"
  fi
fi
command -v wasm-opt &>/dev/null && ok "wasm-opt present" || warn "wasm-opt missing — builds work but WASM will not be size-optimised"

# ── Node.js ───────────────────────────────────────────────────────────────────
step "Node.js (for demo server)"
if command -v node &>/dev/null; then
  ok "Node.js $(node --version)"
else
  warn "Node.js not found — install from https://nodejs.org"
  warn "Required only for running examples/basic-page/serve.sh"
fi

# ── Caddy ─────────────────────────────────────────────────────────────────────
step "Caddy (local HTTPS — no cert management needed)"
if ! command -v caddy &>/dev/null; then
  if command -v brew &>/dev/null; then
    brew install caddy
  elif command -v apt-get &>/dev/null; then
    sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
      | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
      | sudo tee /etc/apt/sources.list.d/caddy-stable.list
    sudo apt-get update && sudo apt-get install -y caddy
  else
    warn "Install Caddy manually: https://caddyserver.com/docs/install"
  fi
fi
command -v caddy &>/dev/null && ok "Caddy $(caddy version)" || warn "Caddy missing — demo server will not start"

# ── Done ──────────────────────────────────────────────────────────────────────
echo ""
echo "────────────────────────────────────"
echo "Setup complete. Next steps:"
echo ""
echo "  1. Compile the spec:"
echo "     Open your AI agent → invoke .github/prompts/compile.prompt.md"
echo ""
echo "  2. Build WASM:"
echo "     bash wasm/build.sh"
echo ""
echo "  3. Run the demo:"
echo "     bash examples/basic-page/serve.sh  # uses Caddy, auto HTTPS"
echo "     → https://localhost:8443/examples/basic-page/"
echo ""
