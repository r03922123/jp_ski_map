"""The reranker as one thing: tokenizer, normalisation, Cross-Encoder, Platt numbers and threshold.

    uv run python -m hakuba_search.artefact build --version v2 --fitting eval_dev.json
    uv run python -m hakuba_search.artefact parity models/reranker-v2 --cases eval_test_v3.json

`build` puts the weights with their tokenizer in one folder with a manifest.json that hashes every
file. `load` refuses a folder that is not exactly what was built. The offline eval and the server
both call `load`, and `parity` asks the same cases of each: any difference, in any score, fails.
"""

import argparse
import hashlib
import json
import sys
import unicodedata
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from hakuba_api.places.index import Entry

from hakuba_search import blindsets
from hakuba_search.blindsets import ROOT
from hakuba_search.embed import BASE_MODEL, Embedder, Hit, entry_text
from hakuba_search.reranker import (
    DEFAULT_CROSS_MODEL,
    BiEncoder,
    CrossEncoderWrapper,
    CrossScorer,
    HybridSearcher,
    PlattCalibrator,
    fit_platt,
)
from hakuba_search.textsim import near_copies

MANIFEST = "manifest.json"
MODELS = ROOT / "ml" / "search" / "models"
EVALS = ROOT / "ml" / "search" / "evals"
# Strings whose normal form and place text pin the code that the weights were fitted with
PROBES = ("ＨＡＫＵＢＡ  Ｇｏｒｙｕ", "ﾎﾃﾙ 白馬", "  Café\tLion ", "栂池高原")


class BadArtefact(Exception):
    """The folder is not what was built, or the code around it has changed."""


def normalise(query: str) -> str:
    """Width and spaces only: the Cross-Encoder tells case and kana apart itself."""
    return " ".join(unicodedata.normalize("NFKC", query).split())


def code_fingerprint() -> str:
    """Changes when the text the model is shown would change."""
    probe = Entry("id", "lodging", "Name", "名", ["Alias", "Name"], None, "Hotel")  # type: ignore[arg-type]
    shown = [*map(normalise, PROBES), entry_text(probe)]
    return hashlib.sha256("\n".join(shown).encode()).hexdigest()


def file_hashes(folder: Path) -> dict[str, str]:
    return {
        str(f.relative_to(folder)): hashlib.sha256(f.read_bytes()).hexdigest()
        for f in sorted(folder.rglob("*"))
        if f.is_file() and f.name != MANIFEST
    }


def write_manifest(
    folder: Path,
    version: str,
    platt: PlattCalibrator,
    threshold: float,
    fitting: dict[str, Any],
    recall_model: str,
    recall_k: int = 15,
) -> dict[str, Any]:
    manifest = {
        "version": version,
        "files": file_hashes(folder),  # the weights and the tokenizer
        "code": code_fingerprint(),
        "platt": {"a": platt.a, "b": platt.b},
        "threshold": threshold,
        "recallModel": recall_model,  # its candidates are what Platt was fitted on
        "recallK": recall_k,
        "fittingSet": fitting,
    }
    (folder / MANIFEST).write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest


def digest(folder: Path) -> str:
    """What the registry holds: the manifest names every other file by hash."""
    return hashlib.sha256((folder / MANIFEST).read_bytes()).hexdigest()


@dataclass
class Reranker:
    """What both paths use. It takes no setting from its caller."""

    version: str
    threshold: float
    entries: int
    searcher: HybridSearcher

    def search(self, query: str, k: int) -> list[Hit]:
        return self.searcher.search(normalise(query), k, self.threshold)


def load(
    folder: Path,
    entries: list[Entry],
    recall: Callable[[list[Entry], str], BiEncoder] = Embedder,
    cross: Callable[[str], CrossScorer] = CrossEncoderWrapper,
    raised_threshold: float = 0.0,
) -> Reranker:
    """`raised_threshold` is calibration's (calibrate_platt.review); it can only make the
    reranker more careful than it was built."""
    try:
        m = json.loads((folder / MANIFEST).read_text(encoding="utf-8"))
    except FileNotFoundError as e:
        raise BadArtefact(f"{folder} has no {MANIFEST}") from e
    if file_hashes(folder) != m["files"]:
        raise BadArtefact(f"{folder}: a file is not the one that was built")
    if code_fingerprint() != m["code"]:
        raise BadArtefact(f"{folder}: normalisation or place text changed since it was built")
    searcher = HybridSearcher(
        entries,
        recall(entries, m["recallModel"]),
        cross(str(folder)),
        PlattCalibrator(**m["platt"]),
        m["recallK"],
    )
    threshold = max(m["threshold"], raised_threshold)
    return Reranker(m["version"], threshold, len(entries), searcher)


type Ask = Callable[[str, int], list[tuple[str, float]]]


def parity(offline: Ask, online: Ask, queries: Sequence[str], k: int = 5) -> list[str]:
    """The questions the two paths answer differently: other places, order or scores. No tolerance:
    they are the same numbers from the same files or something is wrong."""
    return [q for q in queries if offline(q, k) != online(q, k)]


def over_http(app: Any) -> Ask:
    from fastapi.testclient import TestClient

    client = TestClient(app)

    def ask(q: str, k: int) -> list[tuple[str, float]]:
        r = client.get("/search", params={"q": q, "k": k})
        r.raise_for_status()
        return [(h["id"], h["score"]) for h in r.json()]

    return ask


def fit(
    entries: list[Entry], embedder: BiEncoder, cross: CrossScorer, name: str
) -> tuple[PlattCalibrator, dict[str, Any]]:
    """Platt numbers from a validation set, without its cases that training or an opened set
    also has, and the record of what they were fitted on."""
    from hakuba_search.calibrate_platt import check_fitting_set
    from hakuba_search.cases import matches
    from hakuba_search.synth import make_pairs

    blindsets.refuse_sealed(EVALS / name)
    cases = json.loads((EVALS / name).read_text(encoding="utf-8"))["cases"]
    queries = [c["q"] for c in cases]
    sets = [
        s
        for s in blindsets.load().values()
        if s["kind"] == "place-search" and s["state"] == "opened"
    ]
    blind = [
        c["q"]
        for s in sets
        for c in json.loads((ROOT / s["path"]).read_text(encoding="utf-8"))["cases"]
    ]
    training = [p.query for p in make_pairs(entries)["train"]]
    shared = {q for q, _, _ in near_copies(queries, [*training, *blind])}
    cases = [c for c in cases if c["q"] not in shared]
    assert not check_fitting_set([c["q"] for c in cases], training, blind)
    index, texts = {e.id: e for e in entries}, {e.id: entry_text(e) for e in entries}
    logits: list[float] = []
    labels: list[bool] = []
    for c in cases:
        q = normalise(c["q"])
        found = [h.id for h in embedder.search(q, 15)]
        logits += cross.predict([(q, texts[i]) for i in found])
        labels += [not c.get("absent") and matches(c, index[i]) for i in found]
    fitted = {
        "file": name,
        "sha256": blindsets.digest(EVALS / name),
        "cases": len(cases),
        "dropped": sorted(shared),
        "pairs": len(labels),
    }
    return fit_platt(logits, labels), fitted


def main() -> None:
    blindsets.protect()
    from hakuba_api.places.suggest import load_index

    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    b = commands.add_parser("build")
    b.add_argument("--version", required=True)
    b.add_argument("--base", default=DEFAULT_CROSS_MODEL, help="Cross-Encoder to pack")
    b.add_argument("--recall", default=BASE_MODEL, help="the bi-encoder that finds candidates")
    b.add_argument("--fitting", required=True, help="a validation set in evals/")
    b.add_argument("--threshold", type=float, default=0.3)
    p = commands.add_parser("parity")
    p.add_argument("folder", type=Path)
    p.add_argument("--cases", default="eval_test_v3.json", help="an opened set in evals/")
    args = parser.parse_args()
    entries = load_index()
    if args.command == "build":
        from sentence_transformers import CrossEncoder

        folder = MODELS / f"reranker-{args.version}"
        if folder.exists():
            parser.error(f"{folder} exists: a version is built once")
        CrossEncoder(args.base).save_pretrained(str(folder))
        embedder, cross = Embedder(entries, args.recall), CrossEncoderWrapper(str(folder))
        platt, fitted = fit(entries, embedder, cross, args.fitting)
        write_manifest(folder, args.version, platt, args.threshold, fitted, args.recall)
        print(f"{folder}\nsha256 {digest(folder)} (for ml/registry/models.json)")
        return
    from hakuba_search import server

    blindsets.refuse_sealed(EVALS / args.cases)
    queries = [c["q"] for c in json.loads((EVALS / args.cases).read_text())["cases"]]
    ranker = load(args.folder, entries)
    server.use(load(args.folder, entries))
    differ = parity(
        lambda q, k: [(h.id, h.score) for h in ranker.search(q, k)], over_http(server.app), queries
    )
    print(f"{len(differ)} of {len(queries)} questions differ between the eval and the server")
    print("\n".join(differ))
    sys.exit(bool(differ))


if __name__ == "__main__":
    main()
