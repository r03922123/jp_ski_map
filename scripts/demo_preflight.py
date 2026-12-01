#!/usr/bin/env python3
"""Pre-demo readiness check for live technical interviews (zero external dependencies).

Usage: python3 scripts/demo_preflight.py [--api-url http://127.0.0.1:8010] [--web-url http://127.0.0.1:3000]
"""

import argparse
import json
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _probe(url: str, timeout: float = 2.0) -> tuple[int, str, float]:
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(url, timeout=timeout) as resp:
            body = resp.read().decode("utf-8", errors="replace")
            return resp.status, body, (time.perf_counter() - t0) * 1000
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", errors="replace"), (time.perf_counter() - t0) * 1000
    except Exception as e:
        return 0, str(e), (time.perf_counter() - t0) * 1000


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--api-url", default="http://127.0.0.1:8010")
    ap.add_argument("--web-url", default="http://127.0.0.1:3000")
    args = ap.parse_args()

    ok = True
    checks: list[tuple[str, str, str]] = []

    worker = ROOT / "apps" / "web" / "public" / "maplibre" / "maplibre-gl-worker.mjs"
    if worker.is_file():
        checks.append(("PASS", "MapLibre worker", str(worker.relative_to(ROOT))))
    else:
        ok = False
        checks.append(("FAIL", "MapLibre worker", "missing — run: pnpm --dir apps/web dev"))

    tiles = ROOT / "infra" / "valhalla" / "custom_files" / "hakuba" / "valhalla_tiles.tar"
    if tiles.is_file():
        checks.append(("PASS", "Valhalla tiles", f"{tiles.stat().st_size // (1024 * 1024)} MB"))
    else:
        checks.append(("WARN", "Valhalla tiles", "tar missing — run: infra/valhalla/build-hakuba.sh"))

    status, body, ms = _probe(f"{args.api_url.rstrip('/')}/api/readyz")
    if status == 200:
        data = json.loads(body)
        checks.append(
            (
                "PASS",
                "API /api/readyz",
                f"{ms:.0f} ms · entries={data.get('indexEntries')} · valhalla={data.get('valhalla')} · semantic={data.get('semantic')}",
            )
        )
    elif status == 503:
        ok = False
        checks.append(("FAIL", "API /api/readyz", f"503 degraded ({ms:.0f} ms) — start Valhalla"))
    else:
        ok = False
        checks.append(("FAIL", "API /api/readyz", f"unreachable ({body}) — start FastAPI on :8010"))

    w_status, w_body, w_ms = _probe(args.web_url)
    if w_status == 200:
        checks.append(("PASS", "Web UI", f"{w_ms:.0f} ms ({args.web_url})"))
    else:
        checks.append(("WARN", "Web UI", f"not running ({w_status or w_body})"))

    for badge, name, detail in checks:
        print(f"[{badge:4}] {name:18} {detail}")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
