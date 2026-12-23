# ml/ — Agent Guide

Offline ML research, fine-tuning, and evaluation packages:
- `ml/search/` (`hakuba-search`): Semantic place search (`multilingual-e5-small` bi-encoder + CrossEncoder Stage-2 reranker, synthetic pair generation, calibration, MLflow evals).
- `ml/timetable_vlm/` (`timetable-vlm`): Local 2-VLM shuttle timetable compiler (`PaddleOCR-VL-4bit` + `Qwen3-VL-4B-Instruct-4bit`, tri-state IR, consensus validator).

## Hard rules

1. **One model trains/runs at a time:** The owner's Mac has 16 GB unified memory. Never run parallel training or concurrent VLM inference jobs.
2. **Offline-only:** Neither `ml/search` fine-tuning nor `ml/timetable_vlm` runs in Vercel production. `ml/timetable_vlm` outputs drafts for human/consensus validation, never `reviewed: true` directly.
3. **Mac-only dependencies stay optional:** Keep `mlx-vlm` in `[project.optional-dependencies].mlx` in `ml/timetable_vlm/pyproject.toml` so `uv sync --locked` and pure-logic CI tests pass on Linux (`ubuntu-latest`).
4. **Eval discipline:** Commit held-out test sets before tuning, report paired differences with standard errors (`mean_se`, `paired_diff`), and never carry a cosine/logit threshold across different models without recalibration.
5. **Lockfiles:** Update dependencies only with `uvx --from 'uv==0.9.30' uv lock`.
6. **Setup:** each package is its own uv project (`uvx --from 'uv==0.9.30' uv sync` inside it). The embedding server runs on :8032; eval runs go to the local MLflow store.
