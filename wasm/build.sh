#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

wasm-pack build --target web --release --out-dir ../dist/wasm

if command -v wasm-opt &>/dev/null; then
  wasm-opt -Oz ../dist/wasm/distill_core_bg.wasm \
           -o  ../dist/wasm/distill_core_bg.wasm
  echo "wasm-opt applied"
else
  echo "wasm-opt not found -- skipping optimisation"
fi

GZIP_SIZE=$(gzip -c ../dist/wasm/distill_core_bg.wasm | wc -c)
echo "@bureau-of-weights-and-measures/content-distillation WASM gzipped: ${GZIP_SIZE} bytes (limit: 2097152)"
if [ "$GZIP_SIZE" -gt 2097152 ]; then
  echo "ERROR: WASM binary exceeds 2 MB gzipped limit" >&2
  exit 1
fi
echo "Build complete -> dist/wasm/"
