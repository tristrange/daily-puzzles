"""Reproduce the opt-in V4 previews. Only public clues go into the app."""

import argparse
import hashlib
import json
from collections import Counter

from tools.benchmark_word_paths_v4 import BUDGET, audit, shape, trace

from queens_engine.puzzle import CONFORMANCE_DIR
from queens_engine.rulebook import WordPathRulebook
from queens_engine.word_paths import SearchBudget, iter_solutions, v3_vocabulary, vocabulary_paths
from queens_engine.word_paths_gen_v4 import construct_unique_grid

DIGEST = "2336e29b1501bb91ad3759b476be6ad10d59ca5392734eda3cc6730621195c13"
OUTPUT = CONFORMANCE_DIR / "word-paths/v4/previews.json"
# IDs belong to these exact boards forever. Never substitute another seed on failure.
BOARDS = {
    "v4-sixes": (2000, (6,) * 6),
    "v4-pairs": (2001, (5, 5, 6, 6, 7, 7)),
    "v4-shorts": (2004, (4, 4, 4, 4, 5, 5, 5, 5)),
    "v4-mix": (1014, (4, 4, 5, 5, 6, 6, 6)),
}


def generate() -> str:
    records: list[str] = []
    vocabulary = v3_vocabulary()
    for identifier, (seed, lengths) in BOARDS.items():
        grid = construct_unique_grid(seed=seed, lengths=lengths, budget=SearchBudget(BUDGET))
        # Unpack to exhaustion. A second solution or a budget exception rejects the set.
        (cover,) = iter_solutions(grid, vocabulary, budget=SearchBudget(BUDGET))
        paths = vocabulary_paths(grid, vocabulary, budget=SearchBudget(BUDGET))
        proof = trace(grid)
        if proof["kind"] != "solved":
            raise ValueError(f"{identifier}: incomplete public proof ({proof['kind']})")
        audit(grid, proof, paths, cover)
        rules = Counter(step["rule"] for step in proof["steps"])
        print(identifier, len(paths), "paths,", len(set(map(shape, cover))), "shapes,", dict(rules))
        board = WordPathRulebook().board_to_dict(grid)
        records.append(json.dumps({"id": identifier, **board}))
    data = "[\n  " + ",\n  ".join(records) + "\n]\n"
    if hashlib.sha256(data.encode()).hexdigest() != DIGEST:
        raise ValueError("Frozen V4 boards changed. New boards need new IDs.")
    return data


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="restore the frozen fixture")
    args = parser.parse_args()
    data = generate()
    if args.write:
        OUTPUT.write_text(data)
    elif data != OUTPUT.read_text():
        raise SystemExit("V4 preview fixture mismatch")
