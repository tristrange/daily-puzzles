#!/bin/bash
# Build enabled and real-disabled Galaxies e2e outputs at the Pages base path.
# Output: app/dist-galaxies-e2e/ and app/dist-galaxies-disabled-e2e/ (disposable).
# The real conformance/id-cases/manifest.json is never modified.
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
REPO_ROOT="$(cd "$APP_DIR/.." && pwd)"
export BASE_PATH=/daily-puzzles/

cd "$APP_DIR"
node -e "const fs = require('node:fs'); const manifest = JSON.parse(fs.readFileSync('$REPO_ROOT/conformance/id-cases/manifest.json', 'utf8')); if (manifest.galaxies.enabled !== false) throw new Error('Galaxies e2e requires the real manifest to remain disabled')"

echo "Building app with galaxies.enabled=true injected in memory..."
npx vite build --config vite.config.galaxies-e2e.ts --outDir dist-galaxies-e2e

echo "Building the normal app with the real galaxies.enabled=false manifest..."
npx vite build --outDir dist-galaxies-disabled-e2e

echo "Generating synthetic fixture puzzles and solution assets..."
cd "$REPO_ROOT/engine"
uv run python -c "
import sys
sys.path.insert(0, 'src')
sys.path.insert(0, '.')
from pathlib import Path
from datetime import timedelta
from tools.generate import seed_from_date
from tools.galaxy_assets import solution_asset
from queens_engine import PuzzleType, dumps_puzzle
from queens_engine.rulebook import rulebooks, GALAXIES_START

book = next(b for b in rulebooks() if b.puzzle_type is PuzzleType.GALAXIES)
book.published = True
out = Path('$APP_DIR/dist-galaxies-e2e/puzzles')
out.mkdir(parents=True, exist_ok=True)
for offset in range(3):
    day = GALAXIES_START + timedelta(days=offset)
    day_id = f'{day}-galaxies'
    puzzle = book.generate(seed=seed_from_date(day_id), puzzle_id=day_id)
    solution_asset(out, puzzle, write=True)
    (out / f'{day_id}.json').write_text(dumps_puzzle(puzzle), encoding='utf-8')
    print(f'  {day_id} seed={puzzle.seed}')
"

echo "Done. Playwright serves both outputs under $BASE_PATH."
