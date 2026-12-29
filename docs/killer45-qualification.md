# Prospective Killer hard study

## Protocol locked before sampling

Study base `542606d4`. No daily changes. Use 128 fixed layouts (10000–10127)
and 256 untouched holdout layouts (50000–50255), in increasing seed order,
outside the [prototype](killer45-prototype-results.md) range. Finish the fixed
run first. Do not tune on holdout, replenish failures or stop at a good seed.
Repeat both runs from fresh processes and compare deterministic records.

Pair both arms on the prototype's cage layout and clue permutation
(SplitMix64, seed + 7919). Control takes the first four cells. The proposed
recipe starts empty. Whenever the app runs out of placements, give the
first still-empty cell in that permutation its construction digit and restart
from just the givens. Stop at the first completion or after trying eight
givens. No retries for weak completions. A clue added during construction
is never a step in the final proof.

Use the actual app Hint and Apply on public boards with blank notes, at
most 81 placements per walk. Report 45 notes, ordinary notes and no move as
distinct stalls. No note propagation, Check or answer access. On each final
board separately search for two solutions (100,000 nodes, reject exhaustion)
and require exactly one valid answer matching construction. Check every
completed walk against independent Python public deductions and the exact
answer. A contradiction, wrong step, proof disagreement or replay mismatch
invalidates the study. Record all terminal outcomes, intermediate stalls,
strategy counts, node limits and costs. Abort and disclose incomplete runs
on infrastructure failure or a 10-minute wall limit per cohort run.

Primary quality requires direct logic to stall and the complete direct-first
walk to make 45 placements in at least **two distinct units** (kind and index).
Count only placements that shrink a multi-digit cage mask to one. Report
one-unit solves separately, and measure multi-open-cell and two-cage
geometry, clue counts and singles. These are technique proxies, with no
claim about human difficulty or the necessity of a particular proof order.

For a supply screen, partition each cohort into consecutive, disjoint
32-attempt batches. Look for at least one primary pass per batch and at
most 10 seconds per batch to first pass, counting unsuccessful attempts
and certification, with a warm app worker. Report startup separately.
This is a local feasibility target, not a publication guarantee. Report
the control even if the proposal misses. No fallback or activation.
