# Queens challenge screening protocol

Frozen before opening the candidate pool. The comparison is the app's public
Hint from empty, applying one move and restarting the rule order each time.
Use the published version for each archive board and V4 for the 26 development
boards. A stall is evidence about that strategy only.

## Acceptance

- Use fresh `queens_pressure.reshape` seeds 50000–52499 inclusive at each of
  sizes 10 and 11. If necessary extend through 54999 at each size. Keep the
  generated orientation. Require connected regions of at least four cells,
  exactly one solution by the independent Python counter and a unique result
  within the app's ordinary Check budget. Exclude symmetry copies of the
  archive, development set and other picks.
- V4 must stall. At that frontier require a **three-group exclusion**. A
  candidate outside three distinct groups of one kind leaves each group
  options, and each pair still has compatible choices, but there is no
  mutually compatible choice of three. Limit each remaining list to four.
  Test this only after all V4 moves run out. No recursive propagation, trial
  solve, answer or hidden clues. Explain the surviving options and why they
  cannot coexist.
- Require at least **two distinct multi-group exclusions** (different sets
  of source groups for pair or triple), **and** pressure (cover, pair or
  triple) at two or more different queen counts, **and** a subset on the
  complete path. A run of crosses from one premise counts once. Prefer
  varied shapes, timing and proof structures across the picks. No credit
  for size, number of marks, time, batch score or repeated applications.
- Finish by actual public Hint and Apply alone, from empty. Validate the
  proofs separately, test Check apart from the deduction walk and verify
  the production entry, saving and controls in both engines down to 320px.
  Release only a qualified set of three. Human difficulty awaits playtesting.

## Comparison at 6138460f

The app walked all 100 dated Queens boards through 2027-01-03, including
published-ahead dates, plus the 26 development boards. Each row below
counts one public move per Apply, stopping at solved or the first stall.

| Cohort | Solved | Moves including stalled prefixes | Move range |
| --- | ---: | ---: | ---: |
| V1 | 30/36 | 751 | 5–63 |
| V3 | 55/55 | 1,723 | 11–63 |
| V4 | 9/9 | 496 | 40–68 |
| Development | 26/26 | 1,403 | 27–84 |

V1 stalled on September 27 through October 2, 2026. All nine V4 boards
used single-group pressure and none reached a pair. V4 supports pairs
regardless. Six development boards used pairs. Count a pressure source set
only once per rule, even when later marks shrink its options. For subsets
count each distinct source and home list. Depth is queens already placed.

| Development board | Human report | Moves | Subsets | Covers | Pairs | Pressure depths |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| 15 | Close | 59 | 2 | 5 | 1 | 2 |
| 16 | Easy | 49 | 2 | 1 | 2 | 4 |
| 17 | Reached target | 84 | 2 | 7 | 0 | 3, 4 |
| 19 | Reached target | 50 | 2 | 3 | 2 | 0, 2 |

16 and 19 illustrate why counting pair deductions alone can mislead.
The premise behind the new screen is that a joint constraint invisible to
every pair, combined with having to return to pressure after placing more
queens, gives players a different reasoning problem. This is a hypothesis.
No player has yet rated this set.

## Held-out search

The [frozen protocol](#acceptance) predates the
search (commit `64298371`). The first 5,000 starts yielded 121 unique 10×10
and 39 unique 11×11 boards. The next 5,000 yielded 119 and 38. Of 317
unique boards, 316 finished under V4. The one stall (10×10, seed 52501)
came after 57 moves. The extended path finished in 74 moves with five
distinct pairs and two distinct triples, all pressure before the first
queen. It failed the depth requirement. **No unedited board passed.**

### Additional search, same proof bar

After the raw pool failed, I extended **generation** with a separate offline
boundary walk on each of the first 160 layouts. The base seed alone does
not reproduce a pick. This targeted search uses planted placements to
construct boards. No placement goes into the app data or the public walk.

To replay a layout, start with `reshape(size, seed)` and its original
planted cells (`_place_queens(size, Prng(seed))`, one column per row).
Initialize standard 32-bit MT19937 with `100 * seed + size` (single integer
seed as in C++ `std::mt19937`). For attempts 0 through the listed edit
**inclusive**, draw a row-major cell using the next raw word modulo
size squared. Skip planted cells without a second draw. Otherwise draw the
next word modulo four for right, left, down, up in that order. Skip edges
leaving the grid or staying in one region. Transfer the cell to the
neighbour's region only if its old region stays connected with at least
four cells and the layout still has exactly one solution. Retain every
accepted change. No rotation or relabelling.

Each walk ran 30,000 attempts. Of 683,694 accepted edits (including
revisits), a fast generation filter retained 6,817 possible stalls.
It pruned placements by row/column/region matching, single-group and
paired conflicts. This filter was for discovery only. On 6,599 distinct
remaining maps the real public V4 walk stalled on every board. Adding
the bounded rule completed 4,059. Of these 1,295 met the path screen,
237 exceeded the app's unchanged exact search budget and 1,058 passed
that check. These are correlated variants from 77 parent layouts among
the passes. They do not measure random yield or daily suitability.

## Frozen picks and proof evidence

Open `#/preview/queens/challenges?board=queens-challenge-v1-1` or change the
final digit to 2 or 3. No ratings or recommended order. Try the boards
before reading the examples. Look especially for time spent finding the
next idea after a queen, repeated manual crosses, hint clarity and mistaps.

| ID ending | Size | Seed / edit | V4 moves before stall | Full moves | Distinct subsets / covers / pairs / triples | Pressure depths | Triple depths |
| --- | --- | --- | ---: | ---: | --- | --- | --- |
| 1 | 10×10 | 51880 / 28269 | 40 | 66 | 3 / 4 / 3 / 7 | 0, 1 | 0, 1 |
| 2 | 10×10 | 50908 / 29933 | 61 | 86 | 4 / 7 / 1 / 6 | 0, 2, 3, 4 | 0, 2, 3 |
| 3 | 11×11 | 50840 / 23371 | 55 | 76 | 1 / 4 / 6 / 5 | 2, 3 | 2, 3 |

The maps differ even under reflection, rotation and region renaming,
including comparison with the archive and playtests. Each returns to a
**different triple** after another placement. The 22 triple moves
represent 18 distinct source sets across the three boards. The first
stall on each illustrates the difference.

1. **Three regions, move 41.** R3C10 would leave the region at R3C1
   only R4C1 and the region at R6C10 only R10C9. The region at R9C1
   has R9C1 or R10C1–C3. The first queen takes column 1 and the second
   takes row 10, exhausting all four options together.
2. **Rows 5, 6 and 7, move 62.** R4C1 leaves row 5 C8 or C9 and
   row 6 C4 or C8. Row 6 C8 blocks both choices above, so row 6 needs
   C4. That blocks C4 and C5 in row 7. Its remaining C8 and C9 share
   the region needed by row 5. Later, columns 1, 3 and 9 form a new
   obstruction after two queens.
3. **Two queens already placed, move 56.** R1C6 leaves R8C1 as the
   only option in row 8. This removes C1 from rows 2 and 3. Row 2
   must use C9, which blocks both remaining options in row 3, C3 by
   region and C9 by column. After a third placement a region triple
   takes over.

The [rule](../app/src/domain/queensChallenge.ts) checks at most 64
combinations per target and group triple. Every valid completion must
choose one surviving cell from each group. The groups are disjoint, so
no queen can count twice. The explanation enumerates compatible choices
for the two shortest lists and names a blocker for every third option.
The rule never mutates the board, propagates an assumption or calls Check.
A remaining stall is free.

## Verification

- From `app/`, `node scripts/queens-challenges.mjs` prints one JSON line
  per archive, development and challenge board including the full ordered
  public path. Pass a JSONL file of `{seed, size, regions, edit?}` to
  replace the challenge inputs. Check runs after the candidate walk.
- `npm test -- src/domain/queensChallenge.test.ts src/lib/marksProgress.test.ts`
  checks both auto-mark settings and compares every move with the shared
  [trace](../engine/tests/fixtures/queens-challenges.json). Entries are
  rule and zero-based cell, plus sources and surviving cells for triples.
  Only [public layouts](../app/src/data/queens-challenge-v1.json) ship.
- From `engine/`, `uv run pytest -q tests/test_queens_challenges.py`
  verifies layout fingerprints, exact uniqueness (one each with a cap
  of two), and all 228 moves independently. At each triple it verifies
  V4 stalled, rebuilds the exact lists, checks a compatible choice
  exists for each pair and rejects every three-way combination.
- From `app/`, `npx playwright test -c playwright.queens.config.ts` runs
  the production route in Chromium and WebKit at 1280×900, 320×568 and
  390×844. One fresh session per solve uses only Hint and Apply, with a
  reload at the first triple. A separate session exercises Check,
  correction, picker isolation, corner input, Undo, Redo and confirmed
  Reset. Solution and leaderboard requests fail the tests. Phone sizes
  use touch emulation. Physical-device comfort and human difficulty remain
  open.

All 36 production cases passed, including 18 complete walks with each
highlighted target checked against the trace. The smallest measured
cell dimension at 320px was 29.1px on 10×10 and 26.4px on 11×11,
rising to 35.2px and 31.8px at 390px. The picker measured at least
44px high. The proof appears [below the grid on phones](screenshots/queens/challenge-320.png)
and [alongside on desktop](screenshots/queens/challenge-desktop.png).
The target link returns focus to the relevant cell. Reading the whole
proof on a short screen requires vertical scrolling.
