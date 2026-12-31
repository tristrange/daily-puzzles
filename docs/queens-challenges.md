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
