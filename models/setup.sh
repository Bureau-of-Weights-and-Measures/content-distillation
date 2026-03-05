#!/usr/bin/env bash
# @bureau/content-distillation v0.2.0 — models/setup.sh
# Installs Python deps into a local venv and generates intent.onnx.
# Run once per machine (or after deleting .venv).
#
# Usage:
#   bash v0.2.0/models/setup.sh
#
# Output:
#   v0.2.0/models/intent.onnx  (gitignored — regenerate with this script)
#   v0.2.0/models/.venv/       (gitignored)

set -e
cd "$(dirname "$0")"

VENV=".venv"

echo ""
echo "Bureau of Weights and Measures — content-distillation v0.2.0"
echo "→ Generating models/intent.onnx"
echo ""

# Python 3.8+ required
if ! command -v python3 &>/dev/null; then
  echo "Error: python3 not found. Install Python 3.8+." >&2
  exit 1
fi
echo "Python: $(python3 --version)"

# Create venv if absent
if [ ! -d "$VENV" ]; then
  echo "→ Creating .venv"
  python3 -m venv "$VENV"
fi

# Activate and install
source "$VENV/bin/activate"
pip install -q --upgrade pip
pip install -q -r requirements.txt

echo "→ Running generate.py"
python3 generate.py

echo ""
echo "Done. intent.onnx is ready."
echo "Serve the demo and the ONNX dot will turn green on first inference."
echo ""
