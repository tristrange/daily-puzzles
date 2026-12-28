# Word Paths Multiset: Teaching Hints Prototype and Integration Plan

**Status:** Isolated prototype, not activated. Local commit only.

**Date:** 2026-12-28

## Summary

This document records the multiset-aware teaching hints prototype and the
integration plan for bringing fully-covered 6×6 Word Paths boards (0
blockers, duplicate word lengths) into the app.

## Critical Bug Found: 32-Bit Bitmask Overflow

The existing `wordTeachHints.ts` uses `1 << bit` masks for cell tracking.
This works because distinct lengths 3–7 allow at most 25 letters (fits in
JavaScript's 32-bit bitwise operations). The code comment confirms:
"Distict lengths 3–7 allow at most 25 letters, even in a blocked 7×7 grid."

**Fully-covered 6×6 multiset boards have 36 letters, exceeding 32 bits.**
`1 << 35` in JavaScript equals `1 << 3` (the shift count wraps modulo 32).
Cells 32–35 alias to cells 0–3, corrupting occupancy tracking and causing
false dead-ends.

The multiset prototype (`wordTeachHintsMultiset.ts`) uses `Set<number>`
for all cell tracking, which is correct at any grid size. **Any future
integration must also fix the existing engine's bitmask approach** —
either by switching to Set-based tracking or by using BigInt masks.

## Prototype Results

### Teaching Hints Engine (`wordTeachHintsMultiset.ts`)

Models remaining slots as **counts per length** (`Map<number, number>`),
not as an ordered list. Same-length slots are interchangeable.

Deduction rules (conservative — never claim false forcing):

| Rule | Condition | Safe for multisets? |
|------|-----------|---------------------|
| dead-end | `candidates.length < count` for any length, or zero-coverage cell | Yes |
| forced-cell | cell covered by exactly one candidate path | Yes |
| forced-slot-group | `candidates.length === count` AND all pairwise disjoint | Yes (conservative) |
| stall | no rule fires | Honest — no guess |

**Deliberately not implemented**: disjoint-elimination propagation across
lengths. With multiplicities, eliminating candidate p from length A
requires checking p against all valid k-combinations from length B —
computationally complex. Can be added later if proof walk solve rates
are insufficient.

### Proof Walk Results (11 real generated fixtures)

| Metric | Result |
|--------|--------|
| Solved completely | 10/11 (91%) |
| Honest stall | 1/11 (9%) |
| False dead-ends | 0 |
| False forced-slot claims | 0 |

Fixtures cover three multisets: `(5,5,5,5,5,5,6)`, `(4,4,5,5,6,6,6)`,
and `(6,6,6,6,6,6)`. All solution words are from the v1 familiar
vocabulary.

### Public Display Format

`formatRemainingCounts` produces human-readable multiplicity display:
- `"6× 5-letter, 1× 6-letter"` instead of listing 7 individual slots
- `"1× 5-letter, 1× 6-letter"` for singular counts

## Integration Plan

### Phase 1: Fix bitmask overflow in existing engine (prerequisite)

**Files**: `app/src/domain/wordTeachHints.ts`, `app/src/domain/wordHints.ts`

Replace `1 << bit` masks with `Set<number>` or BigInt. The existing
engine works today only because boards have ≤25 letters. Any board with
>32 letters (including fully-covered 6×6) will produce incorrect results.

**Effort**: Small (1-2 files, mechanical change).
**Risk**: Low — Set-based tracking is semantically equivalent.

### Phase 2: Version-gated WordGrid relaxation

**Files**: `app/src/domain/wordPaths.ts`, `engine/src/queens_engine/word_paths.py`

Add a `allowDuplicateLengths` flag (or version check) to `WordGrid`:
- Versions 1-3: keep distinct-lengths constraint (current behavior)
- Version 4+: allow duplicate lengths up to `maxItems: 12`

**Schema change** (additive, preserves old compatibility):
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
      "board": {
        "properties": {
          "wordLengths": {
            "maxItems": 12,
            "uniqueItems": false
          }
        }
      }
    }
  }
}
```

**Effort**: Medium (schema + both language models).
**Risk**: Low — conditional branch preserves old constraints exactly.

### Phase 3: Multiset-aware game rules

**Files**: `app/src/domain/wordGame.ts`

Update `submitWord`, `removeWord`, `isWordSolved` to handle multiplicities:
- `submitWord`: allow up to `count` words of each length (not just 1)
- `removeWord`: remove by path index, not by length (ambiguous with duplicates)
- `isWordSolved`: check remaining counts, not just total word count

The prototype's `submitMultiWord` and `isMultiWordSolved` demonstrate
the correct logic.

**Effort**: Medium (1 file, subtle logic changes).
**Risk**: Medium — must not break existing v1/v2/v3 behavior.

### Phase 4: Multiset-aware teaching hints

**Files**: `app/src/domain/wordTeachHints.ts` (or replace with multiset version)

Port the deduction rules from `wordTeachHintsMultiset.ts`:
- Model remaining as `Map<number, number>` (counts per length)
- Conservative forced-slot-group (exactly k pairwise-disjoint candidates)
- Set-based cell tracking (fixes bitmask overflow)
- Public display: `formatRemainingCounts` for UI

Optionally add disjoint-elimination propagation (complex with
multiplicities — see prototype docs).

**Effort**: Large (core deduction engine rewrite).
**Risk**: High — must maintain all existing hint quality guarantees.

### Phase 5: UI updates

**Files**: Word Paths game component, slot display

- Show remaining counts as "6× 5-letter, 1× 6-letter" instead of
  individual slot indicators
- Update slot highlighting for same-length groups
- Update undo/remove UI for duplicate lengths

**Effort**: Medium (UI components).
**Risk**: Medium — UX changes need playtesting.

### Phase 6: Solver integration

**Files**: `engine/src/queens_engine/word_paths.py`

Integrate `count_unique_covers` deduplication into the shared solver for
version-gated multiset support. The existing `iter_solutions` groups by
length into a dict — needs the combination-ordering approach from
`word_paths_multiset.py`.

**Effort**: Medium (solver core changes).
**Risk**: High — must not change results for existing versions.

## Effort Summary

| Phase | Effort | Risk | Prerequisite |
|-------|--------|------|-------------|
| 1. Fix bitmask overflow | Small | Low | None |
| 2. Version-gated WordGrid | Medium | Low | Phase 1 |
| 3. Multiset game rules | Medium | Medium | Phase 2 |
| 4. Multiset teaching hints | Large | High | Phases 1-3 |
| 5. UI updates | Medium | Medium | Phases 3-4 |
| 6. Solver integration | Medium | High | Phase 2 |

**Recommended order**: 1 → 2 → 6 → 3 → 4 → 5. Phase 1 is a prerequisite
bug fix that should happen regardless of the multiset feature.

## Honest Limitations

1. **Proof walk solve rate**: 91% (10/11). The remaining 9% honestly
   stall. Adding disjoint-elimination propagation would improve this but
   is complex with multiplicities.

2. **Route variety**: The generator uses snake + dihedral transformations
   (16 distinct Hamiltonian paths). More variety requires DFS-based
   search, which is too slow for 36-cell coverage.

3. **Forced-slot-group conservatism**: The engine only claims forced-slot
   when candidates exactly equal count AND are pairwise disjoint. It may
   miss forced moves where candidates overlap but only one valid
   combination exists. This is intentional — false positives are worse
   than missed deductions.

4. **Word repetition**: With a 748-word familiar pool, some words repeat
   across boards. This matches the current v3 rate.
