# pipeline/ — Agent Guide

Offline data-rebuild DAG (`hakuba-pipeline`, spec: `docs/specs/SPEC-pipeline.md`).

## Hard rules

1. **Allowlisted sources only:** Network stages (`crawl`) may fetch only URLs declared in `pipeline/seeds/hakuba.toml`.
2. **Deterministic replay:** Every fetched artifact is content-addressed in `snapshots/<sha256>` (gitignored) and pinned in `pipeline/pipeline.lock.json`. Offline stages (`timetables`) must work with `--offline` using `NETWORK = False`.
3. **Cross-package import:** The `timetables` stage imports pure-logic modules from `ml/timetable_vlm/src/timetable_vlm/` (no `mlx` required for `--offline` cached replay or unit tests).
4. **No live network in tests:** Use `respx` for HTTP mocking in `pipeline/tests/`.
5. **Lockfiles:** Update dependencies only with `uvx --from 'uv==0.9.30' uv lock`.
