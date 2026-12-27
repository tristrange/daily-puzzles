# Maintenance backlog — Phase 3 closure review (2026-12-10)

Focused proposals for the three persistence items left open by Phase 3
(roadmap C11: "wordProgress migration, cache cap, save throttle — investigated
but unchanged"). Each proposal states the mechanism found in code, the
compatibility argument, the player benefit, and why it is **not implemented in
this closure**: none of the three has a measured, clearly established benefit
yet, and per AGENTS.md the published puzzles, saved progress and offline
behavior must be preserved. Deferred deliberately: speculative memoization,
large shared-session refactors, and production backend changes.

## 1. Redundant progress-save writes (save throttle)

**Mechanism.** `usePlayClock` (`app/src/lib/usePlayClock.ts`) flushes every
500 ms while the page is active, and each flush calls the stage's `onSave`,
which writes the whole progress snapshot through `writeMergedProgress`
(`app/src/lib/progressMerge.ts`) — an unconditional `localStorage.setItem`
stamped with a fresh `savedAt`. Event-driven flushes (`focus`, `pageshow`,
`visibilitychange`, `blur`) can stack several of these in the same tick, and
edit handlers (`save()` in the stages) can write the same board state the
clock flush just wrote. While actively playing, `elapsedMs` changes each
flush so those writes carry new data; the redundant ones are the stacked
event flushes and edit/clock collisions where only `savedAt` differs.

**Proposal.** Two safe, additive changes, in order of benefit:

1. Skip the write when nothing but `savedAt` changed: `writeMergedProgress`
   already tracks the last payload per key (`tracked` map), so compare the
   outgoing payload against it (excluding `savedAt`) and skip `setItem` when
   equal. The cross-tab merge semantics are untouched — the `storage` event
   handler already no-ops when the incoming raw equals what was stored.
2. Coalesce event-driven flushes: route the `focus`/`pageshow`/
   `visibilitychange`/`blur` handlers through one scheduled flush per tick
   (e.g. a microtask/`requestAnimationFrame` guard) instead of three.

**Compatibility.** Read path unchanged; older snapshots remain readable; the
merge rules in `progressMerge.ts` are not modified, only the write frequency.
Worst case of a skipped write: a crash loses at most one already-settled
flush, which the pagehide settle already covers.

**Player benefit.** Fewer localStorage writes and `storage` events (IO and
battery on iPhone Safari), fewer cross-tab merge round-trips.

**Why not now.** No measurement shows the write rate is player-visible; the
500 ms flush is the documented design that makes elapsed time survive
crashes. Implement only after counting writes in a real session (e.g. a
dev-only counter) shows the redundancy is material.

## 2. Word Paths historical progress-key migration

**Mechanism.** Progress keys are versioned
(`daily-puzzles.word-progress.[preview.]<id>[.v2|.v3]`, `app/src/lib/wordProgress.ts`),
and `readWordProgress` reads only the key for the grid's current
`vocabularyVersion`, validating the board fingerprint and replaying the saved
words through `submitWord`. The archive is append-only and puzzle ids are
immutable, so a daily's `generatorVersion` never changes after publishing
(2026-12 archive: 18 word boards at v2, 60 at v3) — **no daily key ever
orphans**. Versioned keys were introduced deliberately on 2026-10-15 because
v2 acceptance is broader and some v1 boards become ambiguous under it; v1 and
v2 records for the same preview id are both kept on purpose (see
`wordProgress.test.ts`: "preserves v1 attempts when the same board receives
v2 acceptance").

**Proposal.** Two parts, both no-ops until triggered:

1. **Lazy validated adoption (only if a same-id version bump ever happens):**
   when the current-version key is absent or fails validation, try the older
   version keys in descending order; adopt a legacy record under the current
   key only if it replays cleanly under the current grid (the existing
   fingerprint + `submitWord` validation), and remove the legacy key only
   after the new write succeeds. Records that fail validation are kept, never
   deleted.
2. **Solve-time cleanup:** `clearWordProgress` currently removes only the
   current-version key; on solve (or explicit reset) also remove the other
   version keys for the same id, since a solved board's progress is inert.
   This bounds storage to unsolved puzzles.

**Compatibility.** Purely additive read path; write path unchanged; no record
is ever deleted without a successful replacement or a solved board. Published
puzzle files and ids are untouched.

**Player benefit.** Part 2 reclaims a few hundred bytes per solved Word Paths
board; part 1 protects in-flight progress against any future vocabulary
bump. Neither is urgent given id immutability.

**Why not now.** With immutable archive ids there is no affected population
today; implementing migration logic against a hypothetical is speculative.
Revisit only if a re-versioning of existing ids is ever planned (which
AGENTS.md currently forbids).

## 3. Offline puzzle-cache growth

**Mechanism.** Two Cache API owners grow without a cap:
`daily-puzzles.puzzles:<base>:v1` (`app/src/lib/puzzles.ts`,
`DOWNLOAD_CACHE`) — every fetched puzzle JSON is `put` on play, forever — and
`daily-puzzles.enclosure-solutions:<base>:v1` (`app/src/lib/enclosureSolution.ts`)
for enclosure solution witnesses. Growth is one small JSON per played puzzle
(a few KB each, so roughly single-digit MB per year of daily play). There is
**no explicit "save for offline" action today**; `downloadedPuzzleIds()` lists
whatever the auto-download happened to cache, and the Rules page already
warns that browser cache eviction can remove downloads. The service worker
precache is bounded by the build and not affected.

**Proposal.** Before any cap, introduce the missing concept it must respect:

1. An explicit pin set (a small localStorage list of puzzle ids the player
   chose to keep offline) with a UI affordance ("Keep offline").
2. Only then, cap the *auto*-cached entries — e.g. keep the most recent 60
   unpinned puzzles by id date and evict the oldest — never evicting pinned
   ids or the puzzle currently open. Surface evictions through the existing
   offline status so nothing disappears silently.

**Compatibility.** `readDownloadedPuzzle`/`fetchPuzzle` fallback semantics are
preserved: an evicted puzzle simply re-downloads on next online play, and
offline play of an evicted puzzle already degrades to the documented
"not saved on this device" message. Pinned puzzles are never evicted, so no
explicitly downloaded puzzle is ever removed silently.

**Player benefit.** Bounded Cache API usage on long-lived installs; explicit
control over what stays available offline.

**Why not now.** Without a pin feature, any cap would evict auto-downloaded
puzzles the player may expect offline — exactly the silent eviction this
review rules out. Growth is slow and the Cache API is already subject to
browser-wide eviction. Implement the pin first (small, self-contained), then
the cap in a separate PR with tests around the pin exemption.

---

# Addendum — competitive audit follow-ups (2026-12-27)

Deferred optional items from the Tracks/Tents convenient-marking stage
(branch `feat/tracks-tents-marking`). Both were considered and deliberately
not implemented there; each entry states the specific rationale so the
deferral is a decision, not an omission.

## 4. Tents: deliberate "mark surrounding grass" inspect action

**Mechanism.** Tents already supports grassing a whole met line from its clue
(`grassEmptyInLine`, shipped 2026-12-27). The audit also floated an opt-in
auto-grass that would mark the unknown non-tree neighbours (including
diagonals) of a freshly placed tent in the same undo action.

**Why not now.** Automatic surrounding-grass fights the stroke model: a drag
that places a tent mid-stroke would have to decide *when* to grass neighbours,
backtracking would have to un-grass them, and undo/redo would need to replay
the side effects — each of those is a source of overwritten player marks or
false certainty (grass asserted around a tent the player later moves). A
toggle also means a new settings surface for a convenience the met-clue
grassing already covers deliberately.

**Proposal (separate item, when wanted).** A deliberate inspect action rather
than a toggle: with a placed tent selected (the existing Highlight selection),
offer "mark surrounding grass" as an explicit button that writes only unknown
non-tree neighbours — including diagonals — in one undoable move, never
erasing existing marks or tents. Reuses the selection affordance; no new mode.

## 5. Tents: player-selected tree/tent candidate highlight

**Mechanism.** The audit floated highlighting the orthogonal public candidates
of a selected tree or tent (the cells a pairing could use), adapted from the
existing inspection/highlight affordance.

**Why not now.** The existing Highlight brush already lets a player mark
candidate cells manually, and hint explanations name supporting cells. A
dedicated candidate mode would add a new interaction mode plus its keyboard
and touch semantics for a benefit that has not been measured; done carelessly
it also risks reading as an asserted pairing, which the conflict marker
deliberately never does.

**Proposal (separate item, when wanted).** When a tent or tree is selected via
the existing Highlight brush, tint its orthogonal non-tree neighbours (for a
tent) or orthogonal non-tent cells (for a tree) as *candidates* — public
information only, never a precise assignment — using the existing
`data-selected` styling family, with the count in the selection status line.
Keep it read-only: no marks written, no new brush.
