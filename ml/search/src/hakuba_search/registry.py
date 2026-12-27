"""Which model may serve (ml/registry/models.json, SPEC-model-registry).

    uv run python -m hakuba_search.registry      # every rule below, on the committed registry

A model reaches `production` only with a gate report that says promote, was scored on a frozen set
and names this very version, and only if its training data is clean. What served before
GATE_SINCE has no report; it is the baseline that the first candidate must beat. The external LLMs
(the agent, its judge, the timetable tiebreaker) follow the same rule for every version after the
first.
"""

import json
import sys
from pathlib import Path
from typing import Any

from hakuba_search import blindsets, gate, leakage
from hakuba_search.blindsets import ROOT

MODELS = ROOT / "ml" / "registry" / "models.json"
GATE_SINCE = "2026-12-27"
STAGES = ("candidate", "production", "archived")
FIELDS = {"id", "kind", "version", "stage", "since", "weights", "trainingData", "codeCommit"}
FIELDS |= {"config", "blindReport", "note"}
# What must be looked at again when a vendor changes the model under the harness
REVALIDATE = {"toolExamples", "contextStrategy", "judgeBehaviour"}


class NotServable(Exception):
    """The registry does not let this model serve."""


def load(path: Path = MODELS) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def serving(model_id: str, *, candidate: bool = False, path: Path = MODELS) -> dict[str, Any]:
    """The entry a server may load: production only. `candidate=True` is for the gate and offline
    evals, which must be able to run what they judge; an archived model never runs."""
    entry = next((m for m in load(path)["models"] if m["id"] == model_id), None)
    if entry is None:
        raise NotServable(f"{model_id} is not in the registry")
    allowed = ("production", "candidate") if candidate else ("production",)
    if entry["stage"] not in allowed:
        raise NotServable(f"{model_id} is {entry['stage']}, not {' or '.join(allowed)}")
    return entry


def _report_problems(report: str | None, version: str, root: Path) -> list[str]:
    if not report:
        return ["no blind report"]
    file = root / report
    if not file.is_file():
        return [f"{report} does not exist"]
    rep = json.loads(file.read_text(encoding="utf-8"))
    out = gate.problems(rep, blindsets.load(root / "ml" / "registry" / "blind_sets.json"))
    if rep["decision"] != "promote":
        out.append("its blind report says reject")
    if rep["candidateVersion"] != version:
        out.append(f"its blind report is for {rep['candidateVersion']}")
    return out


def model_problems(m: dict[str, Any], datasets: dict[str, Any], root: Path = ROOT) -> list[str]:
    if missing := FIELDS - m.keys():
        return [f"{m.get('id')}: missing {sorted(missing)}"]
    out: list[str] = []
    if m["stage"] not in STAGES:
        out.append(f"unknown stage {m['stage']}")
    data = m["trainingData"]
    if data is not None and data not in datasets:
        out.append(f"unknown training data {data}")
    if m["stage"] == "production" and m["since"] >= GATE_SINCE:
        out += _report_problems(m["blindReport"], m["version"], root)
        if data is not None and datasets.get(data, {}).get("state") != "clean":
            out.append(f"its training data {data} is not clean")
    return [f"{m['id']}: {p}" for p in out]


def llm_problems(role: dict[str, Any], root: Path = ROOT) -> list[str]:
    """Each version after the first needs a report against the one it must beat: the strongest
    model's baseline for a judge or tiebreaker (a cheaper one is a downgrade, and a tie rejects),
    the version before it for the agent."""
    out: list[str] = []
    versions = role["versions"]
    for before, now in zip(versions, versions[1:], strict=False):
        found = _report_problems(now["gateReport"], now["version"], root)
        if not found:
            rep = json.loads((root / now["gateReport"]).read_text(encoding="utf-8"))
            beat = (role["baseline"] or {}).get("version") or before["version"]
            if rep["productionVersion"] != beat:
                found.append(f"scored against {rep['productionVersion']}, not {beat}")
        if missing := REVALIDATE - set(now["revalidated"]):
            found.append(f"not looked at again: {sorted(missing)}")
        if role["needsBaseline"] and not role["baseline"]:
            found.append("no blind baseline from the strongest model yet")
        out += [f"{role['role']} {now['version']}: {p}" for p in found]
    if versions[0]["activated"] >= GATE_SINCE and not versions[0]["gateReport"]:
        out.append(f"{role['role']}: its first version is newer than the gate")
    return out


def problems(doc: dict[str, Any], datasets: list[dict[str, Any]], root: Path = ROOT) -> list[str]:
    by_id = {d["id"]: d for d in datasets}
    out = [p for m in doc["models"] for p in model_problems(m, by_id, root)]
    ids = [m["id"] for m in doc["models"]]
    out += [f"{i}: listed twice" for i in sorted({i for i in ids if ids.count(i) > 1})]
    serving_kinds = [m["kind"] for m in doc["models"] if m["stage"] == "production"]
    out += [
        f"two production models do the job {k}"
        for k in sorted({k for k in serving_kinds if serving_kinds.count(k) > 1})
    ]
    return out + [p for r in doc["externalLlms"] for p in llm_problems(r, root)]


if __name__ == "__main__":
    data = json.loads(leakage.DATASETS.read_text(encoding="utf-8"))["datasets"]
    if bad := problems(load(), data) + leakage.registry_problems(data):
        sys.exit("\n".join(bad))
