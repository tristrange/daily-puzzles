import hashlib
import json

from tools import galaxy_quality as study

from test_galaxies_logic import require_node

# Freeze each public board independently of future generator or Hint changes.
# ID, held-out seed, one-based accepted attempt, draws, digest of ID and geometry.
PREVIEWS = [
    (
        "galaxies-preview-v1-01",
        3046119329,
        51,
        64,
        "7530ed72c7a046cc90ce1626b46dfde1f210702a5fce0fd1d714522d98391a3f",
    ),
    (
        "galaxies-preview-v1-02",
        2885178201,
        30,
        72,
        "e14760251642170ae6504ddf9d106db9b00bba92aabc01aee28658681e9064b0",
    ),
    (
        "galaxies-preview-v1-03",
        1653200713,
        102,
        74,
        "399514a6f0f799f40c2d6d234afab6964b00a40987811e2718fb6dfa6577194e",
    ),
]


def test_preview_catalog_reproduces_accepted_public_walks():
    require_node()
    catalog = json.loads((study.ROOT / "app/src/data/galaxies-previews.json").read_text())
    for board, (name, seed, attempt, draws, digest) in zip(catalog, PREVIEWS, strict=True):
        assert hashlib.sha256(json.dumps(board, sort_keys=True).encode()).hexdigest() == digest
        assert seed in study.seeds("held-out")
        # Runs bounded exact uniqueness, the app's single-action Hint walk,
        # independent proof replay and a final comparison to exact boundaries.
        result = study.experiment(seed, limit=attempt)
        assert result["status"] == "accepted" and result["attempts"] == attempt
        check = result["checks"][-1]
        assert check["status"] == "complete" and check["free"] == 0
        assert len(check["lengths"]) == draws
        assert board == {"id": name, "size": 9, "centres": list(map(list, check["centres"]))}
        first = study.walk(board["size"], board["centres"])
        assert len(first["walls"]) == draws
        assert first == study.walk(board["size"], board["centres"])
