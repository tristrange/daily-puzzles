# Verification inventory — 2026-12-22

Coverage inspected at main `c483c84`. Proposed work is unimplemented.
Examples describe scope, without implying exhaustive coverage.

| Area | Existing evidence | Proposed next check |
| --- | --- | --- |
| Properties | [Hypothesis tests](../engine/tests) cover region boards, solver, deductions, generator, ramp, PRNG and Word Paths. | Generate legal and near-invalid states for more families and shrink failures, especially pairing and connectivity cases. |
| Independent correctness | [Region oracle](../engine/tests/test_solver.py), [tiny Nurikabe boards](../engine/tests/test_nurikabe.py), [Enclosure exhaustive comparison](../engine/tests/test_enclosure_solver.py) and [Word Paths independent covers](../engine/tests/test_word_paths_contract.py). Shared fixtures alone establish agreement. | Compare more tiny instances against independently enumerated answers, including ambiguity, unsatisfiable inputs and exhausted budgets. |
| Generator replay | [Archive checks](pipeline.md#ci-gates), fixed seeds, historical versions and separate Word Paths sweep. | Exercise uncommitted seeds, retry boundaries and budget failures per recipe. Replay can reproduce a shared bug. |
| Touch | Component tests simulate [Sudoku taps and cancellation](../app/src/components/SudokuStage.test.tsx) and [Nurikabe interrupted strokes](../app/src/components/NurikabeStage.test.tsx). | Exercise actual touch drag, scroll arbitration, cancellation, multi-touch and undo across tools. |
| Gameplay layouts | [Daily and preview matrix](../app/e2e/gameplay-layout.spec.ts) checks available actions, alignment, target sizes and overflow at 320, 375, 390, 430 and 1280 px in Light and Dark, plus narrow Queens reset status. Active-state tests cover enabled Undo/Redo, a visible Notes pressed state, an open hint panel, a visible Check result, both clocks after Reset and an open Killer combinations panel; a `@smoke` guard pins the Trio lesson Notes pressed state in PR CI. | Extend state coverage to long messages, solved and offline warnings, enlarged text and landscape. |
| Browser regression | [Playwright](../app/e2e/README.md) covers routing, onboarding, gameplay, backup, offline and base path. PR smoke is a subset. Offline tests run in Chromium. | Exercise update handoff with multiple versions and tabs, interrupted restore and denied storage across supported browsers. |
| Physical iPhone and PWA | Desktop WebKit and Chromium iPhone emulation do not establish device behavior. The [closure checklist](phase3-closure.md#6-physical-iphone-testing-checklist) remains open. | Record device, OS, build and results separately for Safari and Home Screen, including clock transitions, gestures, offline relaunch, update, backup transfer and VoiceOver. |
