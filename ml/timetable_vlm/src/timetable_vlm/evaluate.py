"""Run the VLM on the test crops and score each against its printed label.

Run: uv run python -m timetable_vlm.evaluate --tag baseline [--adapter adapters/run1] [--limit N]
Writes out/pred-<tag>/<route>.txt (raw model text) and out/results-<tag>.json.
"""

import argparse
import json
import time

from mlx_vlm import apply_chat_template, generate, load

from timetable_vlm.metric import score
from timetable_vlm.paths import MANIFEST, MODEL, OUT, PRINTED
from timetable_vlm.target import from_printed, prompt_for


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--tag", required=True)
    ap.add_argument("--model", default=MODEL)
    ap.add_argument("--adapter")
    ap.add_argument("--limit", type=int)
    ap.add_argument("--only", help="comma-separated route ids, e.g. e1,n1,r2,t1")
    ap.add_argument("--max-tokens", type=int, default=1500)
    args = ap.parse_args()

    model, processor = load(args.model, adapter_path=args.adapter)
    routes = [
        r["route"] for r in json.loads(MANIFEST.read_text())["routes"] if r["split"] == "test"
    ]
    routes = routes[: args.limit]
    if args.only:
        routes = [r for r in routes if r in args.only.split(",")]
    pred_dir = OUT / f"pred-{args.tag}"
    pred_dir.mkdir(parents=True, exist_ok=True)
    rows = []
    for route in routes:
        gold = from_printed(json.loads((PRINTED / f"{route}.json").read_text())["tables"])
        image = str(PRINTED / f"{route}.png")
        prompt = apply_chat_template(processor, model.config, prompt_for(route), num_images=1)
        t0 = time.time()
        try:
            r = generate(
                model, processor, prompt, image=[image], max_tokens=args.max_tokens, temperature=0.0
            )
            text, err = r.text, None
        except Exception as e:  # an OOM or library error is a result too; keep going
            text, err = "", repr(e)
        secs = round(time.time() - t0, 1)
        (pred_dir / f"{route}.txt").write_text(text)
        s = score(text, gold) | {"route": route, "secs": secs, "error": err}
        rows.append(s)
        print(json.dumps(s), flush=True)

    n = len(rows)
    summary = {
        "tag": args.tag,
        "adapter": args.adapter,
        "n": n,
        "parsed": sum(r["parsed"] for r in rows),
        "cell_acc_mean": round(sum(r["cell_acc"] for r in rows) / n, 3) if n else 0,
        "stop_acc_mean": round(sum(r["stop_acc"] for r in rows) / n, 3) if n else 0,
    }
    print("SUMMARY", json.dumps(summary))
    (OUT / f"results-{args.tag}.json").write_text(
        json.dumps({"summary": summary, "rows": rows}, indent=1)
    )


if __name__ == "__main__":
    main()
