"""Score a model's raw text against a target (target.py): what the poster prints.

- parsed: the text holds one JSON object.
- cell_acc: time cells (direction x trip x stop, matched by position) equal to the target, over all
  target cells, so a missing trip counts as wrong. "8:05" counts as "08:05".
- stop_acc: stop names equal to the target (case and punctuation ignored), by position.
Malformed output scores 0 and is still counted.
"""

import json
import re
import unicodedata


def parse_output(text: str) -> dict | None:
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end <= start:
        return None
    try:
        obj = json.loads(text[start : end + 1])
    except json.JSONDecodeError:
        return None
    return obj if isinstance(obj, dict) else None


def norm_time(x: object) -> object:
    if isinstance(x, str) and re.fullmatch(r"\s*\d{1,2}:\d{2}(\s*/\s*\d{1,2}:\d{2})*\s*", x):
        return "/".join(f"{int(h):02d}:{m}" for h, m in re.findall(r"(\d{1,2}):(\d{2})", x))
    return x


def stop_key(name: object) -> object:
    if not isinstance(name, str):
        return name
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKC", name).casefold())


def _at(seq: object, i: int) -> object:
    return seq[i] if isinstance(seq, list) and i < len(seq) else None


def score(text: str, gold: dict) -> dict:
    out = {"parsed": False, "cell_acc": 0.0, "stop_acc": 0.0}
    pred = parse_output(text)
    if pred is None:
        return out
    out["parsed"] = True
    pdirs = pred.get("directions")
    cells = cell_ok = stops_n = stop_ok = 0
    for di, gd in enumerate(gold["directions"]):
        pd = _at(pdirs, di)
        pd = pd if isinstance(pd, dict) else {}
        for si, name in enumerate(gd["stops"]):
            stops_n += 1
            stop_ok += stop_key(_at(pd.get("stops"), si)) == stop_key(name)
        for ti, gt in enumerate(gd["trips"]):
            ptrip = _at(pd.get("trips"), ti)
            ptimes = ptrip.get("times") if isinstance(ptrip, dict) else None
            for si, g in enumerate(gt["times"]):
                cells += 1
                # a cell the model never wrote is wrong, even where the target is empty (null)
                written = isinstance(ptimes, list) and si < len(ptimes)
                cell_ok += written and norm_time(ptimes[si]) == norm_time(g)
    out["cell_acc"] = cell_ok / cells if cells else 0.0
    out["stop_acc"] = stop_ok / stops_n if stops_n else 0.0
    return out
