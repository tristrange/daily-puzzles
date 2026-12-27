#!/bin/bash
# Build the Galaxies e2e output at the Pages base path.
# Output: app/dist-galaxies-e2e/ (disposable).
# Galaxies is enabled in the real manifest; the build uses the committed
# published puzzles and solution assets directly.
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
export BASE_PATH=/daily-puzzles/

cd "$APP_DIR"

echo "Building app with the real galaxies.enabled=true manifest..."
npx vite build --outDir dist-galaxies-e2e

echo "Done. Playwright serves the output under $BASE_PATH."
