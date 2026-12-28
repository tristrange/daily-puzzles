# Word Paths vNext: Multiset Lengths for Fully-Covered 6×6 Boards

**Status:** Isolated prototype, not activated. Not registered in the
rulebook, not in the schema, not published. Local commit only.

**Date:** 2026-12-28

## Summary

This document records a bounded feasibility study of fully-covered 6×6
Word Paths boards using **multiset word lengths** (duplicate lengths
allowed, e.g. `(5,5,5,5,5,5,6)` summing to 36). The prototype proves
feasibility and defines the prospective vNext schema contract.

This supersedes an earlier v4 prototype that used rarity-guided word
selection. Per reviewer feedback, rarity guidance was rejected as a
quality goal — it risks less familiar words and reduced deductive depth.
The multiset approach uses only the familiar frozen vocabulary.

## The Problem

The current schema constrains `wordLengths` to at most 5 **distinct**
values from {3,4,5,6,7}. Maximum letter count: 3+4+5+6+7 = 25. On a
6×6 = 36 cell board, this forces at least **11 blockers**.

The vNext experiment asks: can we allow **duplicate lengths** (a
multiset) to fully cover the board with 0 blockers, while maintaining
unique solutions with familiar vocabulary?

## Critical Insight: Cover Deduplication

The existing solver (`iter_solutions` in `word_paths.py`) groups
candidate paths by length into a dict. With duplicate lengths, this
collapses slots and the cover search treats same-length slots as
ordered — swapping two words between same-length slots is counted as a
different cover.

**Without deduplication**: every fully-covered board appears ambiguous
(3+ covers) because same-length slot permutations are overcounted.

**With deduplication**: a cover is a frozenset of (word, cell-mask)
pairs. Same-length slots are indistinguishable. Unique solutions are
common.

The new `count_unique_covers` in `word_paths_multiset.py` implements
this by picking k disjoint paths per length using combination ordering
(increasing candidate index), generating each set exactly once.

## Feasibility Results (bounded experiments)

20 seeds per multiset, frozen v3 answer pool (1,176 words) for
construction, full v3 acceptance (28,453 words) for uniqueness proof:

| Lengths              | Words | Success | Avg paths | Min | Max | Avg time | v1 familiar |
|----------------------|-------|---------|-----------|-----|-----|----------|-------------|
| (6,6,6,6,6,6)        | 6     | 20/20   | 12.6      | 7   | 27  | 0.004s   | 100%        |
| (5,5,5,5,5,5,6)      | 7     | 20/20   | 24.5      | 9   | 35  | 0.020s   | 100%        |
| (4,4,5,5,6,6,6)      | 7     | 20/20   | 46.9      | 30  | 74  | 0.605s   | 100%        |
| (4,4,4,4,4,4,4,4,4)  | 9     | 19/20   | 26.9      | 20  | 40  | 0.077s   | 100%        |
| (3,3,3,3,3,3,6,6,6)  | 9     | 15/20   | 38.7      | 27  | 60  | 2.144s   | 100%        |

**All solution words are from the v1 familiar vocabulary (748 words).**
No rare-letter forcing is used.

### Comparison with current v3

| Metric | v3 (current) | vNext (5,5,5,5,5,5,6) | vNext (6,6,6,6,6,6) |
|--------|-------------|----------------------|---------------------|
| Board | 6×6 | 6×6 | 6×6 |
| Blockers | 11 | **0** | **0** |
| Fill ratio | 0.69 | **1.00** | **1.00** |
| Avg paths | 29.8 | 24.5 | **12.6** |
| Words | 5 | 7 | 6 |
| Length variety | 5 distinct | 2 distinct | 1 distinct |

## Recommended Multiset

**`(5, 5, 5, 5, 5, 5, 6)`** — six 5-letter words and one 6-letter word:

- 20/20 success rate, avg 0.020s generation
- Avg 24.5 paths (lower than v3's 29.8)
- 0 blockers (fully covered board)
- Two distinct lengths provide some variety
- All words from the familiar v1 pool

**`(6, 6, 6, 6, 6, 6)`** — six 6-letter words:

- 20/20 success rate, avg 0.004s generation (fastest)
- Avg 12.6 paths (lowest — cleanest puzzles)
- But all words same length (less variety)

## Word Repetition

Across 20 seeds, some words repeat (expected with a 748-word familiar
pool). For `(5,5,5,5,5,5,6)`: 112 unique words across 140 slots, with
most repeats appearing 2× and a few 3-4× (e.g. CHIME 4×, SCALE 3×).
This is comparable to the current v3 generator's repetition rate.

## Prospective vNext Schema Contract

The current schema (`schema/puzzle.schema.json`) constrains word-paths
`wordLengths` to `uniqueItems: true, maxItems: 5`. A vNext version
(generatorVersion 4) would need a **conditional schema branch** that
relaxes these constraints **only for the new version**:

```json
{
  "if": {
    "properties": {
      "type": { "const": "word-paths" },
      "generatorVersion": { "const": 4 }
    },
    "required": ["type", "generatorVersion"]
  },
  "then": {
    "properties": {
      "generatorVersion": { "enum": [1, 2, 3, 4] },
      "board": {
        "properties": {
          "wordLengths": {
            "type": "array",
            "minItems": 1,
            "maxItems": 12,
            "uniqueItems": false,
            "items": { "type": "integer", "minimum": 3, "maximum": 7 }
          }
        }
      }
    }
  },
  "else": {
    "properties": {
      "generatorVersion": { "enum": [1, 2, 3] },
      "board": {
        "properties": {
          "wordLengths": {
            "type": "array",
            "minItems": 1,
            "maxItems": 5,
            "uniqueItems": true,
            "items": { "type": "integer", "minimum": 3, "maximum": 7 }
          }
        }
      }
    }
  }
}
```

**Compatibility guarantee**: the `else` branch preserves the exact
current constraints for generatorVersions 1-3. All 96 published files
continue to validate unchanged.

### Required code changes for activation

1. **Schema**: Add the conditional branch above
2. **Python `WordGrid`**: Version-gated relaxation of the
   distinct-lengths constraint (currently `len(set(...)) != len(...)`
   raises)
3. **Python solver**: Integrate `count_unique_covers` deduplication
   into `iter_solutions` for multiset-aware versions
4. **TypeScript `WordGrid`**: Same version-gated relaxation
5. **TypeScript teaching hints**: `findWordTeachHint` filters remaining
   slots by length identity — needs update for duplicate lengths
6. **Rulebook**: Register `generate_word_grid_v4`

## What's Implemented (Isolated)

| File | Purpose |
|------|---------|
| `engine/src/queens_engine/word_paths_multiset.py` | Multiset-aware grid, path enumeration, deduplicated cover counting |
| `engine/src/queens_engine/word_paths_gen_v4.py` | Generator using snake + dihedral Hamiltonian paths |
| `engine/tests/test_word_paths_multiset.py` | 48 tests covering validation, deduplication, generation |

**No existing files are modified.** The prototype is fully isolated.

## Known Gaps and Honest Tradeoffs

1. **Teaching hints not yet compatible**: The TypeScript
   `findWordTeachHint` assumes distinct lengths. Public proof walk
   verification requires updating the hints system first. This is the
   largest remaining gap.

2. **Length variety tradeoff**: Lower path counts correlate with less
   length variety. `(6,6,6,6,6,6)` has the fewest paths (12.6) but only
   one distinct length. `(4,4,5,5,6,6,6)` has three distinct lengths but
   more paths (46.9) and slower generation (0.605s).

3. **Word repetition**: With a 748-word familiar pool, some repetition
   across boards is unavoidable. This matches the current v3 rate.

4. **Route diversity**: The snake + dihedral approach produces 16
   distinct Hamiltonian paths (8 transforms × 2 directions). More route
   variety would require DFS-based Hamiltonian path search, which is
   significantly slower for 36-cell coverage.

5. **Solver performance**: The deduplicated cover search is more
   expensive than the existing solver for boards with many same-length
   slots. The `(3,3,3,3,3,3,6,6,6)` multiset (six 3-letter slots) shows
   budget exhaustion on some seeds.

## Recommendation

Feasibility is **proven**. The `(5,5,5,5,5,5,6)` multiset offers the
best balance: fully-covered board, lower path count than v3, fast
generation, familiar words, and some length variety.

Before activation, the teaching hints system must be updated to handle
duplicate lengths, and the public proof walk must be verified on
representative boards. The schema extension is additive and preserves
all existing file compatibility.
