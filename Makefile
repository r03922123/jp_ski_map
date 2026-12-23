.PHONY: help docs check test check-api check-mcp check-pipeline check-ml check-web \
	test-api test-mcp test-pipeline test-ml test-web validate-data dev-api dev-web gen-api

help: ## Show available targets
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

docs: ## Validate links, named paths, spec status and agent rules
	python3 scripts/check_docs.py
	python3 scripts/test_check_docs.py

validate-data: ## Validate all JSON datasets in data/
	uv run --directory services/api --frozen python -m hakuba_api.data.validate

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
