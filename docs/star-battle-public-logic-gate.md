# Star Battle public-logic publication gate

The prospective gate in `engine/tools/star_public_gate.py` is inactive:
`GATE_ACTIVE = False` and `GATE_ACTIVATION_DAY = None`. Existing daily
generation, archived seeds, and the historical answer-dependent hint check
(`tools.star_hints` / `verify-star-hints.mjs`) stay unchanged. A future release
must choose an explicit cutover beyond the published archive horizon, in the
same commit that sets `GATE_ACTIVE = True`.

## What the gate checks

A candidate Star Battle board is accepted only when:

1. **Public-only hint walk from empty.** The app's solution-free `publicHint`
   (via `publicMarksHintFor`) walks the board from zero entries to a completed
   grid. The walk uses only direct named deduction rules (singles, fill,
   intersection, subset, arrangement, joint-pair, triple-joint) and bounded
   what-if trial refutations that try both assumptions per candidate cell in
   deterministic board order. No answer-key-directed selection, no recursive
   completion branch search, no exact solver during the walk.
2. **Independent post-walk verification.** After the walk completes, the
   finished board is confirmed as a legal Star Battle solution (`isSolved`)
   and compared against the exact solver's certified unique solution
   (`solveMarks`). The exact solver runs only after the walk; it never
   directed any walk decision.

An honest stall (`publicHint` returns `none` while unsolved) rejects the
candidate and bumps the seed, exactly like the existing Train Tracks / Star
Battle hint gates. Checker errors and timeouts fail closed — they abort
publication rather than accepting an uncertified candidate.

## Relationship to the historical hint check

The existing `verify-star-hints.mjs` uses `marksHintFor` → `checkedHint`, which
consults the verified solution to detect wrong entries before delegating to
`publicHint`. That answer-dependent path is the historical generation/replay
contract and is preserved untouched. The new `verify-star-public-hints.mjs`
uses only `publicMarksHintFor` → `publicHint` — strictly solution-free — and
adds the independent post-walk exact-solution comparison. The two scripts are
separate; neither modifies the other.

## Reproduce the archive audit

From `app/`:

```sh
node scripts/verify-star-public-hints.mjs --archive           # pass/fail summary
node scripts/verify-star-public-hints.mjs --archive --stats   # JSON per-board stats
```

From `engine/` (requires `npm ci` in `app/` first):

```sh
uv run python -m tools.star_public_gate_benchmark --seeds 100
```

## Benchmark format

The benchmark reports, for both the committed archive and fresh generated
seeds:

- **Direct deductions** — hints from named rules (singles, fill, intersection,
  subset, arrangement, joint-pair, triple-joint).
- **Refutations** — hints from bounded trial proofs (`rule: 'trial'`), where
  one assumption per candidate cell is refuted by the named rules alone.
- **Walk / verify runtime** — median, p95, max per board.
- **Rejection rate** — stalled + mismatched + errored boards over total.

Work is capped by the seed count, a per-subprocess timeout, the hint engine's
internal trial budget (1000 rule applications), and the walk's move cap
(`cellCount * 2 + 8`).

## Benchmark results (Dec 28, 2026)

| Sample | Boards | Solved | Rejection | Direct (med/p95/max) | Refutations (med/p95/max) | Walk ms (med/p95/max) |
|--------|--------|--------|-----------|---------------------|--------------------------|----------------------|
| Committed archive (mixed 8x8/9x9) | 96 | 96 | 0% | 47 / 57 / 59 | 0 / 5 / 8 | 117 / 1367 / 7054 |
| Fresh 9x9 seeds 900001-900100 (current default) | 100 | 100 | 0% | 49 / 58 / 61 | 0 / 7 / 12 | 86 / 2829 / 7343 |
| Fresh 8x8 seeds 800001-800100 | 100 | 100 | 0% | 39 / 48 / 50 | 0 / 3 / 3 | 112 / 594 / 811 |

The gate accepted every board sampled — it is a safety guarantee, not a
filter. These measurements do not prove that stalled boards require guesses,
and archived boards must not be replaced. Check the current archive, latency,
and seed-bump reliability before setting a cutover.
