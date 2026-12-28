# Word Paths v4 Generator: Feasibility Study and Isolated Implementation

**Status:** Experimental, isolated, not activated. Not registered in the
rulebook, not in the schema, not published. Local commit only.

**Date:** 2026-12-28

## Summary

This document records a bounded feasibility study of Word Paths generator
quality improvements after the #293 teaching-hints work, and the isolated
v4 generator module that implements the one improvement proven feasible.

## Current State (baseline)

| Version | Board | Lengths | Letters | Blockers | Fill | Vocab (answer / accept) |
|---------|-------|---------|---------|----------|------|------------------------|
| v1 | 5x5 | 3,4,5,6 | 18 | 7 | 0.72 | 748 / 748 |
| v2 | 5x5 | 3,4,5,6 | 18 | 7 | 0.72 | 748 / 16,781 |
| v3 | 6x6 | 3,4,5,6,7 | 25 | 11 | 0.69 | 1,176 / 28,453 |

Published archive: 96 boards (78 v3 at 6x6, 18 v2 at 5x5). All have exactly
one solution against their acceptance vocabulary. Average total legal paths:
29.1 (min 7, max 50). Average letter diversity: 0.587.

## Feasibility Finding 1: 6x6 with fewer than 11 blockers is impossible

The shared schema (`schema/puzzle.schema.json`) constrains `wordLengths` to
at most 5 distinct integers from {3,4,5,6,7}. The maximum possible letter
count is therefore 3+4+5+6+7 = 25. On a 6x6 = 36 cell board, this forces at
least 36 - 25 = **11 blockers**.

Reducing blockers below 11 on a 6x6 board requires one of:
- Allowing more than 5 word lengths (schema `maxItems` change)
- Allowing duplicate lengths (schema `uniqueItems` change)
- Allowing lengths outside 3-7 (schema `minimum`/`maximum` change)

Each of these alters the shared contract that the Python engine, TypeScript
app, and all 96 published files depend on. Per the task constraints ("don't
change existing schema compatibility or published files"), this is out of
scope.

## Feasibility Finding 2: 5x5 full board (0 blockers) is possible but noisy

A 5x5 board with lengths (3,4,5,6,7) = 25 letters fills all 25 cells with
zero blockers. This fits the existing schema without changes.

Bounded experiment (15 seeds, naive random word selection):

| Format | Selection | Avg paths | Min | Max | Success | Avg time |
|--------|-----------|-----------|-----|-----|---------|----------|
| 5x5 full | random | 40.9 | 32 | 50 | 15/15 | 0.398s |
| 6x6 (v3) | random | 29.8 | 15 | 45 | 15/15 | 0.069s |

The 5x5 full board produces **more** alternative paths than v3 6x6 because
zero blockers means more contiguous letter sequences form accidental
vocabulary words. Lowering the path cap to 25 dropped the success rate to
1/15. The 5x5 full format is feasible but does not improve puzzle quality
with naive selection.

## Feasibility Finding 3: Rarity-guided word selection improves both formats

Prefers answer words containing rare letters (Q, X, Z, J, K, V, W, Y, F, B,
P, G) which are less likely to participate in alternative vocabulary paths.
Words are pre-sorted by a rarity score within each length pool; selection
picks from the top-N rarest candidates. Multiple word assignments are tried
per route and the candidate with the fewest total paths is kept.

Bounded experiment (15 seeds each):

| Format | Selection | Avg paths | Min | Max | Success | Avg time |
|--------|-----------|-----------|-----|-----|---------|----------|
| 6x6 | random (v3) | 29.8 | 15 | 45 | 15/15 | 0.069s |
| 6x6 | rarity (v4) | **20.2** | **8** | **25** | 15/15 | 0.104s |
| 5x5 full | random | 40.9 | 32 | 50 | 15/15 | 0.398s |
| 5x5 full | rarity | **22.5** | **13** | **25** | 15/15 | 0.457s |

Rarity guidance reduces average path count by ~32% on 6x6 and ~45% on 5x5
full. The 6x6 format with rarity guidance achieves the lowest path counts
with no schema changes.

## What v4 Implements

`engine/src/queens_engine/word_paths_gen_v4.py` — isolated generator module:

- **Same 6x6 shape as v3** (lengths 3,4,5,6,7; 11 blockers; no schema change)
- **Same frozen v3 vocabularies** (answer pool 1,176; acceptance 28,453)
- **Rarity-guided word selection**: pre-sorts each length pool by rarity
  score, picks from top-20 rarest candidates
- **Best-of-N filtering**: tries 5 word assignments per route, keeps the
  candidate with fewest total legal paths
- **Early exit**: returns immediately when a candidate at or below 25 paths
  is found
- **Same safety guarantees as v3**: budget exhaustion raises
  `WordSearchLimitError` (never silently swallowed); uniqueness proven
  against the full acceptance vocabulary; path count capped at 50

## Verification

- 25 tests in `engine/tests/test_word_paths_gen_v4.py`, all passing
- Independent reference cover solver (`reference_covers`) confirms unique
  solutions on every tested seed
- Side-by-side benchmark (`tools/benchmark_word_paths_v4.py`): 20 seeds,
  v3 avg 30.1 paths vs v4 avg 20.8 paths (31% reduction), v4 max 25 vs v3
  max 48
- Ruff lint/format and pyright strict: clean

## What v4 Does NOT Do

- Not registered in `rulebook.py` (no `generate_word_grid_v4` import)
- Not in the schema `generatorVersion` enum (still [1, 2, 3])
- Not in the TypeScript app's vocabulary version union
- No conformance samples, no published files, no daily activation
- Does not change any existing file's behavior

## Activation Path (Future)

If v4 is to be activated, the following would be required:

1. Extend schema `generatorVersion` enum for word-paths to [1, 2, 3, 4]
2. Register `generate_word_grid_v4` in `WordPathRulebook._generate`
3. Add v4 samples to `conformance/word-paths/manifest.json`
4. Update TypeScript `WordGrid` vocabulary version handling if a new
   vocabulary version is introduced (v4 currently reuses v3 vocabulary)
5. Run the full archive walk with teaching hints against v4 boards
6. Editorial review of generated word pools

## Design Decisions

| Decision | Rationale |
|----------|-----------|
| Keep 6x6 shape | 11 blockers is a mathematical minimum; changing it requires schema changes |
| Reuse v3 vocabulary | No new frozen word list needed; vocabulary_version stays 3 |
| Rarity-guided selection | Proven to reduce path counts by ~32% in bounded experiments |
| Best-of-N per route | Amortizes route-finding cost across multiple word assignments |
| Early exit at 25 paths | Most candidates hit this threshold; avoids unnecessary search |
| Isolated module | No changes to rulebook, schema, app, or published files |
