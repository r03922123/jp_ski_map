"""Build and store the corpus for the exact vs HNSW experiment (SPEC-place-search v1.10).

Run: `uv run --with duckdb python -m hakuba_search.ann_corpus`
Collect (Overture, public S3) → clean → de-duplicate → embed → store in out/ann/.
Embedding runs here and not in ann_bench, as a batch job: searching needs only the stored vectors.
"""

import hashlib
import json
import random
from pathlib import Path

import numpy as np
from hakuba_api.common import in_hakuba
from hakuba_api.places.index import build_index
from hakuba_api.places.lodging import Place
from hakuba_api.places.refresh_overture import (
    MIN_CONFIDENCE,
    SAME_PLACE_M,
    OvertureRow,
    _same_place,
    rows_to_places,
)
from hakuba_api.places.suggest import load_index

from hakuba_search.embed import BASE_MODEL, device, entry_text, prefixes
from hakuba_search.synth import EVALS, make_pairs

OUT = Path(__file__).parents[2] / "out" / "ann"
RELEASE = "2026-11-18.0"
TUNE_QUERIES = 500
CELL_DEG = 0.0012  # > SAME_PLACE_M in both directions, so a duplicate is in a neighbouring cell


def dedupe(places: list[Place]) -> list[Place]:
    """refresh_overture's rule, comparing only neighbouring grid cells: all pairs of 60,000
    places would be 1.8 billion comparisons."""
    cells: dict[tuple[int, int], list[Place]] = {}
    kept: list[Place] = []
    for p in places:
        y, x = int(p.coord.lat // CELL_DEG), int(p.coord.lng // CELL_DEG)
        near = (q for i in (-1, 0, 1) for j in (-1, 0, 1) for q in cells.get((y + i, x + j), []))
        if not any(_same_place(p, q) for q in near):
            kept.append(p)
            cells.setdefault((y, x), []).append(p)
    return kept


def fetch_japan() -> list[OvertureRow]:
    import duckdb

    con = duckdb.connect()
    con.execute("INSTALL httpfs; LOAD httpfs; SET s3_region='us-west-2';")
    rows = con.execute(
        f"""
        SELECT id, names."primary", taxonomy."primary", confidence,
               (bbox.ymin + bbox.ymax) / 2, (bbox.xmin + bbox.xmax) / 2, addresses[1].freeform
        FROM read_parquet(
          's3://overturemaps-us-west-2/release/{RELEASE}/theme=places/type=place/*',
          hive_partitioning=1)
        WHERE bbox.xmin BETWEEN 122 AND 146 AND bbox.ymin BETWEEN 24 AND 46
          AND addresses[1].country = 'JP'
          AND list_contains(taxonomy.hierarchy, 'lodging')
          AND NOT list_contains(taxonomy.hierarchy, 'ski_resort')
        ORDER BY id
        """
    ).fetchall()
    keys = ("id", "name", "tax", "conf", "lat", "lng", "addr")
    return [OvertureRow(**dict(zip(keys, r, strict=True))) for r in rows]


def main() -> None:
    from hakuba_search import blindsets

    blindsets.protect()
    import pyarrow as pa
    import pyarrow.parquet as pq
    from sentence_transformers import SentenceTransformer

    raw = fetch_japan()
    outside = [p for p in rows_to_places(raw) if not in_hakuba(p.coord)]
    japan = dedupe(outside)
    hakuba = load_index()
    distractors = build_index([], [], japan)
    random.Random(0).shuffle(distractors)  # so the first 10,000 are a random sample of Japan
    entries = hakuba + distractors
    texts = [entry_text(e) for e in entries]

    pairs = make_pairs(hakuba)
    tune = [p.query for p in random.Random(0).sample(pairs["train"], TUNE_QUERIES)]
    # two places can share a name, so the split by place alone lets a query into both sets
    report = [q for q in dict.fromkeys(p.query for p in pairs["dev"]) if q not in set(tune)]
    cases = json.loads((EVALS / "eval_dev.json").read_text())["cases"]
    # booking_eval's cases are judged by coordinates, not by `matches`, so they are left out
    keys = {"id_prefix", "detail_any", "kind", "name_any"}
    cases = [c for c in cases if not c.get("absent") and keys & c.keys()]

    model = SentenceTransformer(BASE_MODEL, device=device())
    q_prefix, p_prefix = prefixes(BASE_MODEL)

    def encode(prefix: str, xs: list[str]) -> np.ndarray:
        return model.encode(
            [prefix + x for x in xs], normalize_embeddings=True, batch_size=128,
            convert_to_numpy=True,
        ).astype(np.float32)  # fmt: skip

    OUT.mkdir(parents=True, exist_ok=True)
    np.save(OUT / "vectors.npy", encode(p_prefix, texts))
    sets = {"tune": tune, "report": report, "eval_dev": [c["q"] for c in cases]}
    for name, qs in sets.items():
        np.save(OUT / f"q_{name}.npy", encode(q_prefix, qs))
    (OUT / "cases.json").write_text(json.dumps(cases, ensure_ascii=False))
    cols = ("id", "kind", "name", "name_ja", "detail")
    table = {c: [getattr(e, c) for e in entries] for c in cols}
    table |= {"lat": [e.coord.lat for e in entries], "lng": [e.coord.lng for e in entries]}
    pq.write_table(pa.table(table | {"text": texts}), OUT / "places.parquet")
    manifest = {
        "release": RELEASE,
        "model": BASE_MODEL,
        "texts_sha256": hashlib.sha256("\n".join(texts).encode()).hexdigest(),
        "min_confidence": MIN_CONFIDENCE,
        "same_place_m": SAME_PLACE_M,
        "raw_japan": len(raw),
        "outside_hakuba": len(outside),
        "after_dedupe": len(japan),
        "hakuba": len(hakuba),
        "total": len(entries),
        "queries": {k: len(v) for k, v in sets.items()},
    }
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=1) + "\n")
    print(json.dumps(manifest, indent=1))


if __name__ == "__main__":
    main()
