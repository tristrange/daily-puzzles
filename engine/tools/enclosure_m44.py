"""Benchmark consecutive publication seeds and retain reproducible playtest data."""

import json
from concurrent.futures import ProcessPoolExecutor
from dataclasses import asdict
from datetime import date, timedelta
from time import monotonic
from typing import Any

from tools.generate import seed_from_date

from queens_engine.enclosure_gen import EnclosureGenerationError
from queens_engine.enclosure_gen_v4 import generate_with_report
from queens_engine.enclosure_solution import make_solution


def sample(index: int) -> dict[str, Any]:
    day = (date(2027, 1, 1) + timedelta(days=index)).isoformat() + "-enclosure"
    seed = seed_from_date(day)
    start = monotonic()
    try:
        report = generate_with_report(seed)
    except EnclosureGenerationError as error:
        return {
            "id": day,
            "seed": seed,
            "seconds": round(monotonic() - start, 3),
            "failed": error.rejections,
        }
    solution = make_solution(day, report.grid)
    return dict(
        id=day,
        seed=seed,
        seconds=round(monotonic() - start, 3),
        **asdict(report),
        solution=solution,
    )


if __name__ == "__main__":
    with ProcessPoolExecutor(5) as pool:
        for record in pool.map(sample, range(100)):
            print(json.dumps(record, separators=(",", ":")), flush=True)
