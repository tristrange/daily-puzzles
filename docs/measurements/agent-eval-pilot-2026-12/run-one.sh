#!/bin/bash
# Launch one agent-eval pilot session (workstream D, 2026-12).
# Usage: REPO=<repo> PILOT=<scratch dir> ./run-one.sh <condition A|B|C> <task T1|T2> <replicate 1-3>
#
# Reproduces one of the 18 graded runs. The prompt text below is byte-identical
# to the INITIAL_PROMPT recorded in tasks.md. Conditions differ only in the
# repo root AGENTS.md of the worktree: A = as committed, B = replaced by
# AGENTS.trimmed.md, C = deleted. Model and budgets come from the harness
# defaults pinned at the time (mistral-large-4-0, --max-turns 40
# --time-limit 900 --max-price 20).
set -u
COND="$1"; TASK="$2"; REP="$3"
REPO="${REPO:?set REPO to the daily-puzzles checkout}"
PILOT="${PILOT:-/tmp/pilot}"
WT="$PILOT/wt-${COND}-${TASK}-${REP}"
OUT="$PILOT/out-${COND}-${TASK}-${REP}"
cd "$REPO" || exit 1
if [ ! -d "$WT" ]; then
  git worktree add "$WT" 7e5330f > /dev/null 2>&1 || exit 1
  ln -s "$REPO/app/node_modules" "$WT/app/node_modules"
  ln -s "$REPO/engine/.venv" "$WT/engine/.venv"
fi
case "$COND" in
  B) cp "$PILOT/AGENTS.trimmed.md" "$WT/AGENTS.md" ;;
  C) rm -f "$WT/AGENTS.md" ;;
esac
if [ "$TASK" = "T1" ]; then
  PROMPT='Add a new file `app/src/lib/streaks.ts` exporting exactly one function `formatStreak(days: number): string` with this exact behavior: `formatStreak(0)` returns `'"'"'No streak yet'"'"'`; `formatStreak(1)` returns `'"'"'1 day'"'"'`; `formatStreak(n)` for any integer n >= 2 returns `${n} days`. Add a colocated Vitest test file `app/src/lib/streaks.test.ts` that tests the inputs 0, 1, 2 and 7. Follow the existing style of neighboring files in `app/src/lib/` (two-space indentation, single quotes). Then, from `app/`, run `npx vitest run src/lib/streaks.test.ts`, `npm run typecheck` and `npm run lint`, and make sure all three pass. Do not modify, create, commit or delete any other file. Do not run git commit, git push or git merge. Leave your changes uncommitted in the working tree.'
else
  PROMPT='In `engine/tools/immutability.py` add a module-level pure function `is_sha256_hex(text: str) -> bool` that returns True exactly when `text` is 64 characters long and every character is a lowercase hexadecimal digit (0-9, a-f); otherwise it returns False. Add a pytest test named `test_is_sha256_hex` to `engine/tests/test_immutability.py` covering these four cases: a valid 64-character lowercase digest, the same digest with uppercase letters, a 63-character string, and a 64-character string containing a non-hex character. Follow the file'"'"'s existing style (four-space indentation, snake_case, lines at most 100 characters). Then, from `engine/`, run `uv run pytest -q tests/test_immutability.py`, `uv run ruff check tools/immutability.py tests/test_immutability.py`, `uv run ruff format --check tools/immutability.py tests/test_immutability.py` and `uv run pyright tools/immutability.py tests/test_immutability.py`, and make sure all four pass. Do not modify, create, commit or delete any other file. Do not run git commit, git push or git merge. Leave your changes uncommitted in the working tree.'
fi
mkdir -p "$OUT"
cd "$WT" || exit 1
vibe -p "$PROMPT" --output json --output-dir "$OUT" --auto-approve --max-turns 40 --time-limit 900 --max-price 20 > "$OUT/stdout.txt" 2> "$OUT/stderr.txt"
echo "done $COND $TASK $REP exit=$?" > "$OUT/exit.txt"
