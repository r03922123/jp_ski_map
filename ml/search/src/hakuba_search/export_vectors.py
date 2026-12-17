"""Write the BGE-M3 vectors that services/search-worker ships. Run again when the index changes.

Run: `uv run python -m hakuba_search.export_vectors`
"""

import json
from pathlib import Path

import numpy as np
from hakuba_api.places.suggest import load_index

from hakuba_search.embed import Embedder

OUT = Path(__file__).parents[4] / "services/search-worker/vectors"


def to_int8(matrix: np.ndarray) -> np.ndarray:
    """Scale each row to the full int8 range; cosine ignores a row's length."""
    return np.round(matrix / np.abs(matrix).max(axis=1, keepdims=True) * 127).astype(np.int8)


if __name__ == "__main__":
    emb = Embedder(load_index(), "BAAI/bge-m3")
    OUT.mkdir(exist_ok=True)
    (OUT / "ids.json").write_text(json.dumps(emb.ids, ensure_ascii=False))
    (OUT / "vectors.bin").write_bytes(to_int8(emb.matrix).tobytes())
    print(f"wrote {len(emb.ids)} vectors to {OUT}")
