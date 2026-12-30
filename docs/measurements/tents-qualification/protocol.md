# Frozen Tents study plan

Base ea8d4e126bc31e9149de087fa653e9934ea90e05. Development uses the archive
(through 2027-01-01) and seeds 1–24. The 64 holdouts use the first four
SHA-256 bytes, big endian, of UTF-8 `tents-study-v1/{i}` for i = 0…63.
Check seed and geometry separation. Do not tune on holdout results.

For each seed follow the v1 stream up to 10,000 attempts or 12 v1 admissions.
Check admission 1 against actual generate(seed). No easier substitute on a miss.
Measure the first qualifying admission per arm, pairing comparisons to the
same seed's first admission. Report yield including misses and search cost in
raw attempts. Explore cost at 1, 4, 8 and 12 admissions.

- All arms retain v1 constraints and require the complete app Hint/Apply trace,
  independent step replay, Check agreement and independent placement uniqueness.
  Stop on disagreement. Count and skip inconclusive engine searches.
- Require at least two parallel line-agreement waves after exhausting basics,
  a stall when patterns use spacing alone, and at least three different lines
  with actual arrangement hints. This is the broad arm.
- Primary also requires all arrangement lists shown (at most four surviving
  patterns per hint). Deep adds a third wave to primary.
- Describe matching and tree-reach ablations, variety of those dependencies,
  line mix, routine actions, alternatives and actual traces. These are
  solver-specific descriptors. No human difficulty threshold or activation.
- Separately take the first exact-unique offline stall within each stream
  window, if present. At public stalls only, try adjacent-line capacity grass
  in row then column order, lowest cell first. Resume public Hint after each.
  Audit every step including unfinished prefixes. Report completions and
  remaining stalls separately. Never admit any of these in the arms.
