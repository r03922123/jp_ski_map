.PHONY: help docs check test check-api check-mcp check-pipeline check-ml check-web \
	test-api test-mcp test-pipeline test-ml test-web validate-data dev-api dev-web gen-api

help: ## Show available targets
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

docs: ## Validate links, named paths, spec status and agent rules
	python3 scripts/check_docs.py
	python3 scripts/test_check_docs.py

validate-data: ## Validate all JSON datasets in data/
	uv run --directory services/api --frozen python -m hakuba_api.validate

check-api: ## Lint, format-check, and type-check services/api
	uv run --directory services/api --frozen ruff check
	uv run --directory services/api --frozen ruff format --check
	uv run --directory services/api --frozen pyright

check-mcp: ## Lint, format-check, and type-check services/mcp
	uv run --directory services/mcp --frozen ruff check
	uv run --directory services/mcp --frozen ruff format --check
	uv run --directory services/mcp --frozen pyright

check-pipeline: ## Lint, format-check, and type-check pipeline/
	uv run --directory pipeline --frozen ruff check
	uv run --directory pipeline --frozen ruff format --check
	uv run --directory pipeline --frozen pyright

check-ml: ## Lint, format-check, and type-check ml/search and ml/timetable_vlm
	uv run --directory ml/search --frozen ruff check
	uv run --directory ml/search --frozen ruff format --check
	uv run --directory ml/timetable_vlm --frozen ruff check
	uv run --directory ml/timetable_vlm --frozen ruff format --check
	uv run --directory ml/timetable_vlm --frozen pyright

check-web: ## Lint and type-check apps/web
	pnpm --dir apps/web exec biome ci
	pnpm --dir apps/web typecheck

check: docs check-api check-mcp check-pipeline check-ml check-web ## Run all lint, type, and doc checks

test-api: validate-data ## Run services/api unit/contract tests and data validation
	uv run --directory services/api --frozen pytest -q

test-mcp: ## Run services/mcp unit/contract tests
	uv run --directory services/mcp --frozen pytest -q

test-pipeline: ## Run pipeline unit tests
	uv run --directory pipeline --frozen pytest -q

test-ml: ## Run pure-logic unit tests in ml/search and ml/timetable_vlm
	uv run --directory ml/search --frozen pytest -q
	uv run --directory ml/timetable_vlm --frozen pytest -q

test-web: ## Run apps/web unit/component tests
	pnpm --dir apps/web test

test: test-api test-mcp test-pipeline test-ml test-web ## Run all unit and contract tests across the repo

dev-api: ## Start FastAPI dev server on :8010
	uv run --project services/api fastapi dev services/api/src/hakuba_api/main.py --port 8010

dev-web: ## Start Next.js dev server on :3000
	pnpm --dir apps/web dev

gen-api: ## Regenerate TypeScript API types from local FastAPI OpenAPI schema
	pnpm --dir apps/web gen:api

# Use the same locked project environments as CI. No package installs during replay.
.PHONY: pipelines pipeline-data pipeline-search pipeline-agent pipeline-timetable \
	search-gate agent-gate train-search infer-timetable replay-timetable agent-trials live-tests
pipelines: pipeline-data pipeline-search pipeline-agent pipeline-timetable ## Run all four offline pipelines

pipeline-data:
	cd services/api && .venv/bin/python -m hakuba_api.validate && .venv/bin/python -m pytest -q -m 'not live'
	cd pipeline && .venv/bin/python -m pytest -q

pipeline-search:
	cd ml/search && .venv/bin/python -m pytest -q
	$(MAKE) search-gate

search-gate:
	cd ml/search && .venv/bin/python -m hakuba_search.evaluate --offline-gate

pipeline-agent:
	cd services/mcp && .venv/bin/python -m pytest -q
	$(MAKE) agent-gate

agent-gate:
	cd services/mcp && .venv/bin/python evals/route_eval.py --gate
	cd services/mcp && test -s evals/baselines/main.json && \
		HAKUBA_ASK_ROUTING=0 MLFLOW_TRACKING_URI="sqlite:///$$PWD/mlflow.db" \
		.venv/bin/python evals/run_eval.py --grade-only evals/fixtures/ci_trajectories.jsonl \
		--expected-cases 3 --mlflow-scorers --baseline evals/baselines/main.json

pipeline-timetable:
	cd ml/timetable_vlm && .venv/bin/python -m pytest -q -rs

# Heavy experiments are separate from the offline default. One model runs at a time.
train-search:
	cd ml/search && export HAKUBA_MEILI_URL= HAKUBA_SEMANTIC_URL= && \
		.venv/bin/python -m hakuba_search.finetune --scratch --out out/e5-candidate && \
		.venv/bin/python -m hakuba_search.calibrate --model out/e5-candidate --score-out out/dev-score && \
		.venv/bin/python -m hakuba_search.evaluate --model out/e5-candidate \
			--min-score "$$(cat out/dev-score)" --cases eval_test_v5.json

infer-timetable replay-timetable:
	@test -f "$$TIMETABLE_PDF" || { echo "Set TIMETABLE_PDF to the local season PDF"; exit 1; }
	cd ml/timetable_vlm && .venv/bin/python -m timetable_vlm.cli "$$TIMETABLE_PDF" \
		$(if $(filter replay-timetable,$@),--offline)

live-tests:
	@test "$$LIVE" = 1 || { echo "Requires explicit LIVE=1"; exit 1; }
	cd services/api && .venv/bin/python -m pytest -q -m live

agent-trials:
	@test "$$LIVE" = 1 || { echo "Requires explicit LIVE=1"; exit 1; }
	cd services/mcp && set -e && export HAKUBA_ASK_ROUTING=0 && \
		dir=$$(mktemp -d) && questions=evals/blind/agent_35.json && \
		for i in 1 2 3; do \
			.venv/bin/python evals/run_eval.py --questions "$$questions" --expected-cases 35 \
				--runner claude --workers 1 --mlflow-scorers --save-trajectories "$$dir/$$i.jsonl"; \
		done && .venv/bin/python evals/trials.py --questions "$$questions" "$$dir"/*.jsonl
