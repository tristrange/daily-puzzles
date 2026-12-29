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

The initial study completed 85 of 96 archive boards and accepted 93 of 100
prospective candidates. After integrating the reviewed hint engine on Dec 28,
2026, the checker completed all 97 archived boards and all 40 prospective
candidates (seeds 0–39 for 2027-01-15). The former stall on 2026-10-25 now
completes. This finite benchmark does not prove that every possible board
completes; rejection and failure paths remain independently tested with
controlled fixtures. Check the current archive, latency and seed-bump
reliability before setting a cutover. Archived boards must not be replaced.
