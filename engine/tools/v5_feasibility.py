"""Run v5 feasibility benchmark across seeds and configurations."""

import json
from collections.abc import Mapping
from pathlib import Path
from time import monotonic

from queens_engine.enclosure_gen import EnclosureGenerationError
from queens_engine.enclosure_gen_v5 import generate_v5_with_report

SEEDS = [3147769262, 2469274202, 1388818775, 445718731, 777777777]
CONFIGS = [
    ("dual_bee", False, False),
    ("dual_bee", True, True),
    ("cherry_bee", False, False),
    ("cherry_bee", True, True),
    ("dual_cherry", False, False),
]

results: list[Mapping[str, object]] = []
for tile_set, winding, portal in CONFIGS:
    label = f"{tile_set}_w{int(winding)}_p{int(portal)}"
    for seed in SEEDS:
        start = monotonic()
        try:
            r = generate_v5_with_report(seed, tile_set=tile_set, winding=winding, portal=portal)
            record = {
                "config": label,
                "seed": seed,
                "ok": True,
                "seconds": round(monotonic() - start, 1),
                "attempts": r.attempts,
                "score": r.result.score,
                "regrets": list(r.tile_regrets),
                "portal_gain": r.portal_gain,
                "changed": r.changed_cells,
                "size": r.grid.size,
            }
        except EnclosureGenerationError as e:
            record = {
                "config": label,
                "seed": seed,
                "ok": False,
                "seconds": round(monotonic() - start, 1),
                "rejections": dict(sorted(e.rejections.items(), key=lambda x: -x[1])),
            }
        except Exception as e:
            record = {
                "config": label,
                "seed": seed,
                "ok": False,
                "seconds": round(monotonic() - start, 1),
                "error": f"{type(e).__name__}: {e}",
            }
        results.append(record)
        status = "OK" if record["ok"] else "FAIL"
        print(f"{status} {label} seed={seed} {record['seconds']}s", flush=True)
        with Path("/tmp/v5-feasibility.json").open("w") as f:
            json.dump(results, f, indent=2)

print("DONE", flush=True)
