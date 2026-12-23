# M4.3B handoff for Mistral 5 Flash

Continue from the weighted rules PR after review, or branch from its head
and declare the dependency. Read [the contract](enclosure.md#experimental-weighted-rules-m43b)
and [the terrain experiment](enclosure-v2-recommendation.md). The goal is to
give the owner a varied, certified development preview for playtesting.
Keep daily publication off. Leave Galaxies, inventory and other power-ups out.

## Starting point

The Python and browser grids accept optional mechanics. Python uses
`Mechanics(2, ((8, -5), (18, 5)), (7, 17))`. The browser accepts the JSON
equivalent after `optimalScore`. Both evaluators return sorted reachable
cells, escape and signed score. Reuse `solve_optimal` and preserve its proof
conditions. See `engine/tests/test_enclosure_weighted.py` and
`conformance/enclosure-cases/weighted.json`. No weighted preview assets or
generator changes ship with the foundation.

## 1. Generate and measure

- Build a separately versioned experimental recipe on the procedural terrain
  in `engine/src/queens_engine/enclosure_gen_v2.py`. Preserve v1 and existing
  seed replay. Generate original layouts from seeds. Skip reference templates.
  Sweep 12, 14, 15 and 16 square boards, varied budgets, fragmented water,
  irregular obstacles and competing bottlenecks. Include classic controls.
- Start with plausible competing enclosures. Try prizes in optional branches,
  costs in cheap expansions, and portals that open a remote opportunity or
  expose another exit. Evaluate placements before accepting. Keep protected
  endpoints when comparing portal edges in isolation, or disclose that
  removing the pair also releases two wall locations.
- Extend `engine/tools/enclosure_benchmark_v2.py`. The classic greedy frontier
  in `enclosure_gen.py` uses orthogonal neighbors and assumes every frontier
  cell is wallable. Expand through forced endpoints before pricing a frontier,
  detect boundary escape, and score feasible layouts with `evaluate`. Report
  missing greedy solutions separately from zero. Keep area fraction separate
  from weighted score divided by land count.
- For each mechanic compare optima with and without it. Replay each witness
  under the other rules. A score offset or different tied witnesses alone
  cannot establish a changed decision. Look for actual regret or escape.
  Reject decorative placements and trivial capture of all benefits. Sample
  alternate strategies and report near-optimal gaps, distinct reachable
  regions and score distributions. Label samples and difficulty proxies.
- Record seeds, recipe, commands, solver limits, attempted and accepted counts,
  rejection reasons, terrain and placement diversity, certification times and
  deterministic work. Only accept proved optima with replayed witnesses.
  Count inconclusive attempts separately. Abort on the safety watchdog.
  Test deterministic regeneration, including failure paths.

## 2. Ship the development preview

Produce 20–24 original certified boards and matching witnesses in the
experimental preview JSON files. Include challenging classic, bonus only,
penalty only, both signs, portal only and all three. Recommend a first pass
of six board IDs, one per group, with seeds and a short reason for each.

Pass mechanics through `EnclosureExperimentalPage.tsx`. Match the browser
fingerprint exactly, including property order (version, tiles, portal).
Use `parseEnclosureSolution` and test mismatched boards and escaping witnesses.
Keep attempts out of daily storage, statistics and rankings.

Reuse EnclosureStage, EnclosureBoard and GameplayToolbar. Use original artwork,
signed labels, matching portal symbols, protected-cell descriptions and visible
focus. Show current and certified scores, remaining walls and escape. Try a
compact area plus adjustments breakdown. Fix the reveal announcement that
currently calls score “cells”. Exercise first submission at zero and below,
improvement, ties, Undo, Redo, confirmed Reset, and returning from read-only
reveal. Test keyboard and touch, Light and Dark, desktop and narrow iPhone
WebKit including 16×16. Capture screenshots and report real-device limitations.

## 3. Stop for owner playtesting

Run the README app and engine checks, add preview regressions and attach
benchmark results, reproduction commands and screenshots to a focused PR.
Ask which sizes remain legible, where players changed plans, and which
mechanics felt optional or forced. Leave the mix undecided and do not merge.

Recommend a future opt-in daily schema and pinned generator version, retaining
classic IDs, fingerprints, saves, replay and cached witnesses. Before activation,
verify signed first-score storage, ordering and backend validation independently
of classic area limits. Version cache identity, check offline resume and reveal,
and require publication replay of recipe, exact bound and matching legal witness.
Document old-client behavior and rollout order before publishing any new board.
