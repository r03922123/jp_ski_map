"""Only a model that won its blind test may serve (SPEC-model-registry), and the registry says what
the code really runs."""

import copy
import json
import re
from pathlib import Path
from typing import Any

import pytest

from hakuba_search import blindsets, leakage, registry
from hakuba_search.registry import ROOT, NotServable, llm_problems, model_problems, serving

DOC = registry.load()
DATASETS = json.loads(leakage.DATASETS.read_text())["datasets"]
MODELS = {m["id"]: m for m in DOC["models"]}
LLMS = {r["role"]: r for r in DOC["externalLlms"]}
CLEAN = {"d": {"id": "d", "state": "clean"}, "dirty": {"id": "dirty", "state": "invalid"}}


@pytest.fixture
def root(tmp_path: Path) -> Path:
    """A repo with one opened blind set, and a report on it: v2 beat v1 nine to nothing."""
    from hakuba_search import gate

    reg = tmp_path / "ml" / "registry"
    reg.mkdir(parents=True)
    ids = [f"q{i}" for i in range(10)]
    old = dict.fromkeys(ids, "wrong") | {"q9": "right"}
    old = {k: gate_bucket(v) for k, v in old.items()}
    new = dict.fromkeys(ids, gate_bucket("right"))
    opened = {"id": "s", "sha256": "h", "cases": 10, "openings": [{"candidate": "v2"}]}
    (reg / "blind_sets.json").write_text(json.dumps({"sets": [opened]}))
    win = gate.report("s", "h", ("v2", "v1"), (new, old), "2027-01-10")
    loss = gate.report("s", "h", ("v2", "v1"), (old, new), "2027-01-10")
    (tmp_path / "win.json").write_text(json.dumps(win))
    (tmp_path / "loss.json").write_text(json.dumps(loss))
    return tmp_path


def gate_bucket(kind: str) -> Any:
    from hakuba_search.gate import SCORE

    best, worst = max(SCORE, key=SCORE.__getitem__), min(SCORE, key=SCORE.__getitem__)
    return best if kind == "right" else worst


def new_model(**k: Any) -> dict[str, Any]:
    base = MODELS["e5-hakuba"] | {"version": "v2", "stage": "production", "since": "2027-01-11"}
    return base | {"trainingData": "d", "blindReport": "win.json"} | k


def test_the_committed_registry_keeps_every_rule() -> None:
    assert registry.problems(DOC, DATASETS) == []


@pytest.mark.parametrize(
    ("change", "why"),
    [
        ({}, None),
        ({"blindReport": None}, "no blind report"),
        ({"blindReport": "gone.json"}, "does not exist"),
        ({"blindReport": "loss.json"}, "says reject"),
        ({"version": "v3"}, "is for v2"),
        ({"trainingData": "dirty"}, "not clean"),
        ({"trainingData": "?"}, "unknown training data"),
        ({"stage": "live"}, "unknown stage"),
    ],
)
def test_promotion_needs_a_won_blind_test_and_clean_data(
    root: Path, change: dict[str, Any], why: str | None
) -> None:
    found = model_problems(new_model(**change), CLEAN, root)
    assert found == [] if why is None else any(why in p for p in found)


def test_two_models_can_not_do_one_job() -> None:
    doc = copy.deepcopy(DOC)
    doc["models"].append(MODELS["bge-m3"] | {"id": "other"})
    assert "two production models do the job place-embedder" in registry.problems(doc, DATASETS)


def test_only_production_serves() -> None:
    assert serving("bge-m3")["stage"] == "production"
    for id in ("e5-hakuba", "reranker", "nothing"):
        with pytest.raises(NotServable):
            serving(id)
    assert serving("reranker", candidate=True)["stage"] == "candidate"


def test_an_archived_model_never_runs(tmp_path: Path) -> None:
    path = tmp_path / "models.json"
    path.write_text(json.dumps({"models": [MODELS["bge-m3"] | {"stage": "archived"}]}))
    with pytest.raises(NotServable):
        serving("bge-m3", candidate=True, path=path)


def judge(**second: Any) -> dict[str, Any]:
    first = {"version": "v1", "activated": "2026-12-10", "gateReport": None, "revalidated": []}
    everything = sorted(registry.REVALIDATE)
    now = {"version": "v2", "activated": "2027-01-11", "gateReport": "win.json"}
    now |= {"revalidated": everything}
    baseline = {"version": "v1", "report": "baseline.json"}
    role = {"role": "judge", "needsBaseline": True, "baseline": baseline}
    return role | {"versions": [first, now | second]}


def test_a_new_llm_version_goes_through_the_gate_again(root: Path) -> None:
    assert llm_problems(judge(), root) == []
    for change, why in (
        ({"gateReport": None}, "no blind report"),
        ({"gateReport": "loss.json"}, "says reject"),  # a cheaper judge that ties or loses
        ({"revalidated": ["toolExamples"]}, "not looked at again"),
    ):
        assert any(why in p for p in llm_problems(judge(**change), root)), change


def test_a_cheaper_judge_is_measured_against_the_strongest(root: Path) -> None:
    role = judge()
    assert any("baseline" in p for p in llm_problems(role | {"baseline": None}, root))
    strongest = {"version": "best", "report": "baseline.json"}
    assert any("not best" in p for p in llm_problems(role | {"baseline": strongest}, root))


def _text(path: str) -> str:
    return (ROOT / path).read_text(encoding="utf-8")


def test_the_registry_says_what_the_code_runs() -> None:
    bge = MODELS["bge-m3"]["config"]
    assert f'"{bge["servedAs"]}"' in _text("services/search-worker/index.js")
    assert f'"MIN_SCORE": "{bge["minScore"]}"' in _text("services/search-worker/wrangler.jsonc")
    from hakuba_api.places import cascade
    from hakuba_api.snow.openmeteo import OPEN_METEO_URL

    assert (bge["pageMin"], bge["topTwoGap"]) == (cascade.BGE_MIN, cascade.BGE_GAP)
    snow = MODELS["open-meteo-snow"]
    assert snow["weights"]["id"] == OPEN_METEO_URL
    source = _text("services/api/src/hakuba_api/snow/openmeteo.py")
    assert f'"hourly": "{snow["config"]["hourly"]}"' in source and '"models"' not in source
    readers = _text("ml/timetable_vlm/src/timetable_vlm/extractors.py")
    for name in ("paddleocr-vl", "qwen3-vl"):
        w = MODELS[name]["weights"]
        assert f'"{w["id"]}"' in readers and f'"{w["revision"]}"' in readers


def test_an_llm_can_not_change_without_the_registry() -> None:
    def now(role: str) -> str:
        return LLMS[role]["versions"][-1]["version"]

    agent = re.search(r'^MODEL = "(.+)"', _text("services/mcp/src/hakuba_mcp/ask.py"), re.M)
    assert agent and agent[1] == now("agent")
    assert f'"{now("timetable-tiebreaker")}"' in _text(
        "ml/timetable_vlm/src/timetable_vlm/extractors.py"
    )
    # the judge has no pinned model yet; when graders.py names one, the registry must too
    pinned = "--model" in _text("services/mcp/evals/graders.py")
    assert pinned == LLMS["judge"]["pinned"]


def test_the_worker_vectors_come_from_the_registered_model() -> None:
    assert MODELS["bge-m3"]["weights"]["id"] in _text(
        "ml/search/src/hakuba_search/export_vectors.py"
    )
    assert blindsets.load()  # the registry folder is whole
