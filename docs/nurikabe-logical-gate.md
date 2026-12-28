# Nurikabe logical publication certification

The prospective gate in `engine/tools/nurikabe_gate.py` is inactive:
`GATE_ACTIVE = False` and `GATE_ACTIVATION_DAY = None`. Existing daily
generation and archived seeds stay unchanged. A future release must choose
an explicit cutover beyond the published archive horizon.

The publisher's normal seed-bump loop will reject a candidate if the app's
public-only hint walk stalls. Completing the legal sea/land partition is
sufficient: land dots are optional. Only after completion does the checker
normalize blank land and compare with the separately certified unique solution.
A checker error or timeout aborts publication rather than accepting an
uncertified candidate.

Reproduce the archive audit from `app/`:

```sh
node scripts/verify-nurikabe-hints.mjs --archive
```

At the Dec 28, 2026 study checkpoint, 85 of 96 archived boards completed using
the current named rules; 11 honestly stalled. The 100-seed prospective benchmark
accepted 93, rejecting 7 with no checker errors. These measurements do not
prove that stalled boards require guesses, and archived boards must not be
replaced. Check the current archive, latency, and seed-bump reliability before
setting a cutover.
